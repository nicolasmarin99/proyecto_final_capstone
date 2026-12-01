import { prisma } from "../../db.js";
import { Prisma } from "../../generated/prisma/client.js";

/** El cliente normal o el de una transacción: las consultas del límite corren dentro de la del servicio. */
type Cliente = typeof prisma | Prisma.TransactionClient;

export const CODIGO_PLAN_GRATUITO = "GRATUITO";
export const CODIGO_PLAN_PREMIUM = "PREMIUM";

/**
 * Condición SQL «el prestador tiene hoy un plan con destacados», para
 * incrustar en una consulta $queryRaw con perfiles_prestador como `p`.
 * Dan premium la ACTIVA y la EN_GRACIA (un cobro de renovación falló, pero
 * se mantiene unos días); la PENDIENTE nunca. Una con el término ya pasado
 * NO cuenta, aunque todavía
 * no se haya cerrado como VENCIDA: así la franja pública no necesita
 * escribir nada para estar al día. Texto fijo, sin valores del usuario.
 */
export const condicionPrestadorConDestacados = Prisma.sql`EXISTS (
  SELECT 1
    FROM suscripciones dest_su
    JOIN planes dest_pl ON dest_pl.id = dest_su.plan_id
   WHERE dest_su.usuario_id = p.usuario_id
     AND dest_su.estado IN ('ACTIVA', 'EN_GRACIA')
     AND dest_su.termino > now()
     AND dest_pl.con_destacados
)`;

/**
 * Cierra como VENCIDA cada suscripción ACTIVA o EN_GRACIA cuyo término ya pasó, y deja
 * en la bitácora un evento VENCIMIENTO sin autor (lo hizo el sistema). Se
 * llama AL CONSULTAR (el plan de un prestador, el panel), no con un
 * proceso programado. Una sola sentencia: no hay cierre sin su evento.
 */
export async function cerrarVencidas(alcance: { usuarioId: string } | "todas", cliente: Cliente = prisma): Promise<number> {
  const filtro = alcance === "todas" ? Prisma.sql`TRUE` : Prisma.sql`usuario_id = ${alcance.usuarioId}`;
  return cliente.$executeRaw`
    WITH vencidas AS (
      UPDATE suscripciones
         SET estado = 'VENCIDA', actualizado_en = now()
       WHERE estado IN ('ACTIVA', 'EN_GRACIA') AND termino <= now() AND ${filtro}
      RETURNING id
    )
    INSERT INTO eventos_suscripcion (id, suscripcion_id, tipo, autor_id, motivo, creado_en)
    SELECT gen_random_uuid()::text, id, 'VENCIMIENTO', NULL, 'Llegó la fecha de término.', now()
      FROM vencidas`;
}

const seleccionPlan = { id: true, codigo: true, nombre: true, precioMensual: true, limiteServicios: true, conDestacados: true } as const;
export type FilaPlan = Prisma.PlanGetPayload<{ select: typeof seleccionPlan }>;

export async function planPorCodigo(codigo: string, cliente: Cliente = prisma) {
  return cliente.plan.findUnique({ where: { codigo }, select: seleccionPlan });
}

export async function planesVigentes() {
  return prisma.plan.findMany({ where: { vigente: true }, orderBy: { precioMensual: "asc" }, select: seleccionPlan });
}

/** Los estados que dan el plan (con el término por delante). */
export const ESTADOS_CON_PLAN = ["ACTIVA", "EN_GRACIA"] as const;

/** La suscripción que rige hoy: ACTIVA o EN_GRACIA, con el término por delante. */
export async function suscripcionVigente(usuarioId: string, cliente: Cliente = prisma) {
  return cliente.suscripcion.findFirst({
    where: { usuarioId, estado: { in: [...ESTADOS_CON_PLAN] }, termino: { gt: new Date() } },
    select: {
      id: true,
      inicio: true,
      termino: true,
      origen: true,
      estado: true,
      pagadoHasta: true,
      renovacionCanceladaEn: true,
      plan: { select: seleccionPlan },
    },
  });
}

/** ¿Tiene una contratación por la pasarela esperando el pago (y todavía no caducada)? */
export async function tieneContratacionPendiente(usuarioId: string): Promise<boolean> {
  return (await prisma.suscripcion.count({ where: { usuarioId, estado: "PENDIENTE", caducaEn: { gt: new Date() } } })) > 0;
}

/**
 * Los servicios que ocupan un cupo del plan: publicados y pausados. Los
 * pausados cuentan porque reactivarlos nunca se bloquea; si no contaran,
 * bastaría pausar uno para crear otro y después reactivar los dos. Los
 * ocultos por moderación no cuentan: el prestador no los decide.
 */
export async function contarServiciosQueOcupanCupo(prestadorId: string, cliente: Cliente = prisma): Promise<number> {
  return cliente.servicio.count({ where: { prestadorId, estado: { in: ["PUBLICADO", "PAUSADO"] } } });
}

/** Bloquea la fila del perfil hasta el fin de la transacción: dos altas simultáneas no se saltan el límite. */
export async function bloquearPerfil(tx: Prisma.TransactionClient, perfilId: string): Promise<void> {
  await tx.$queryRaw`SELECT id FROM perfiles_prestador WHERE id = ${perfilId} FOR UPDATE`;
}

export async function perfilDe(usuarioId: string) {
  return prisma.perfilPrestador.findUnique({ where: { usuarioId }, select: { id: true } });
}

export async function prestadorPorCorreo(correo: string) {
  return prisma.usuario.findUnique({ where: { correo }, select: { id: true, rol: true, activo: true, nombre: true } });
}

export type ResultadoActivar = { resultado: "activada"; id: string; termino: Date } | { resultado: "ya_activa" };

/**
 * Activa un plan por `meses` meses: la suscripción y su evento ACTIVACION,
 * en una transacción. Los meses los suma PostgreSQL (un mes después del 31
 * de enero es el 28 o 29 de febrero, no el 3 de marzo). Si el usuario ya
 * tiene una abierta (activa, en gracia o una contratación pendiente de
 * pago), el índice único parcial la rechaza: «ya_activa».
 */
export async function activarSuscripcion(datos: { usuarioId: string; planId: string; meses: number; autorId: string; motivo: string }): Promise<ResultadoActivar> {
  try {
    return await prisma.$transaction(async (tx) => {
      await cerrarVencidas({ usuarioId: datos.usuarioId }, tx);
      const [fechas] = await tx.$queryRaw<{ inicio: Date; termino: Date }[]>`
        SELECT now() AS inicio, now() + make_interval(months => ${datos.meses}::int) AS termino`;
      if (!fechas) throw new Error("No se pudo calcular el período de la suscripción.");
      const suscripcion = await tx.suscripcion.create({
        data: { usuarioId: datos.usuarioId, planId: datos.planId, estado: "ACTIVA", origen: "MANUAL", inicio: fechas.inicio, termino: fechas.termino },
        select: { id: true, termino: true },
      });
      await tx.eventoSuscripcion.create({
        data: { suscripcionId: suscripcion.id, tipo: "ACTIVACION", autorId: datos.autorId, motivo: datos.motivo },
      });
      return { resultado: "activada" as const, id: suscripcion.id, termino: suscripcion.termino };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { resultado: "ya_activa" };
    throw error;
  }
}

/** Cancela una vigente (activa o en gracia) y deja el evento. false: ya no estaba vigente. */
export async function cancelarSuscripcion(datos: { id: string; autorId: string; motivo: string }): Promise<boolean> {
  return prisma.$transaction(async (tx) => {
    const ahora = new Date();
    const { count } = await tx.suscripcion.updateMany({
      where: { id: datos.id, estado: { in: [...ESTADOS_CON_PLAN] }, termino: { gt: ahora } },
      data: { estado: "CANCELADA", renovacionCanceladaEn: ahora },
    });
    if (count === 0) return false;
    await tx.eventoSuscripcion.create({ data: { suscripcionId: datos.id, tipo: "CANCELACION", autorId: datos.autorId, motivo: datos.motivo } });
    return true;
  });
}

export async function buscarSuscripcion(id: string) {
  return prisma.suscripcion.findUnique({
    where: { id },
    select: { id: true, usuarioId: true, estado: true, origen: true, proveedor: true, idSuscripcionExterna: true },
  });
}

/** Las vigentes (activas o en gracia), las que vencen primero arriba, con su titular. */
export async function suscripcionesVigentes() {
  return prisma.suscripcion.findMany({
    where: { estado: { in: [...ESTADOS_CON_PLAN] }, termino: { gt: new Date() } },
    orderBy: [{ termino: "asc" }, { id: "asc" }],
    take: 500,
    select: {
      id: true,
      inicio: true,
      termino: true,
      origen: true,
      estado: true,
      renovacionCanceladaEn: true,
      plan: { select: { codigo: true, nombre: true } },
      usuario: { select: { id: true, nombre: true, correo: true } },
    },
  });
}
