import { DURACION_SUPUESTA_CHOQUE } from "@localcl/shared";
import { prisma } from "../../db.js";
import { Prisma, type EstadoCita, type ParteCita } from "../../generated/prisma/client.js";

/** Todo lo que el servicio necesita de una cita: las dos partes, el servicio y sus correos. */
const seleccionCita = {
  id: true,
  clienteId: true,
  prestadorId: true,
  servicioId: true,
  inicio: true,
  duracionMinutos: true,
  estado: true,
  propuestaPor: true,
  nota: true,
  respondidaEn: true,
  motivoRechazo: true,
  canceladaPor: true,
  canceladaEn: true,
  motivoCancelacion: true,
  creadoEn: true,
  cliente: { select: { id: true, nombre: true, correo: true, activo: true } },
  prestador: { select: { id: true, usuarioId: true, usuario: { select: { nombre: true, correo: true, activo: true } } } },
  servicio: { select: { id: true, titulo: true } },
} as const;

export type FilaCita = Prisma.CitaGetPayload<{ select: typeof seleccionCita }>;

/**
 * REALIZADA y VENCIDA se resuelven AL CONSULTAR, sin proceso programado:
 * antes de leer o cambiar citas, se cierran las que ya pasaron.
 * - CONFIRMADA cuya hora de término (inicio + duración) ya pasó → REALIZADA.
 * - PROPUESTA cuya hora de inicio llegó sin respuesta → VENCIDA.
 * Es idempotente y acotado a las citas de quien consulta (o a una cita).
 */
export async function cerrarVencidas(alcance: { usuarioId: string } | { citaId: string } | "todas"): Promise<number> {
  const filtro =
    alcance === "todas"
      ? Prisma.sql`TRUE`
      : "citaId" in alcance
        ? Prisma.sql`id = ${alcance.citaId}`
        : Prisma.sql`(cliente_id = ${alcance.usuarioId} OR prestador_id IN (SELECT id FROM perfiles_prestador WHERE usuario_id = ${alcance.usuarioId}))`;
  return prisma.$executeRaw`
    UPDATE citas
       SET estado = CASE WHEN estado = 'CONFIRMADA' THEN 'REALIZADA'::estado_cita ELSE 'VENCIDA'::estado_cita END,
           actualizado_en = now()
     WHERE ((estado = 'CONFIRMADA' AND inicio + make_interval(mins => COALESCE(duracion_minutos, 0)) <= now())
         OR (estado = 'PROPUESTA' AND inicio <= now()))
       AND ${filtro}`;
}

/** El servicio, su prestador y su dueño: para saber quién propone y a quién avisar. */
export async function buscarServicio(servicioId: string) {
  return prisma.servicio.findUnique({
    where: { id: servicioId },
    select: { id: true, titulo: true, prestadorId: true, prestador: { select: { usuarioId: true } } },
  });
}

export async function buscarUsuario(id: string) {
  return prisma.usuario.findUnique({ where: { id }, select: { id: true, activo: true } });
}

/** ¿Ese cliente contactó alguna vez a ese prestador desde LocalCL? */
export async function tieneContacto(clienteId: string, prestadorId: string): Promise<boolean> {
  return (await prisma.contacto.count({ where: { clienteId, prestadorId } })) > 0;
}

export type ResultadoCrear = { resultado: "creada"; cita: FilaCita } | { resultado: "propuesta_abierta" };

/** Crea la propuesta. El índice único parcial impide una segunda propuesta abierta con la misma persona. */
export async function crearCita(datos: {
  clienteId: string;
  prestadorId: string;
  servicioId: string;
  inicio: Date;
  duracionMinutos: number | null;
  nota: string | null;
  propuestaPor: ParteCita;
}): Promise<ResultadoCrear> {
  try {
    const cita = await prisma.cita.create({ data: { ...datos, estado: "PROPUESTA" }, select: seleccionCita });
    return { resultado: "creada", cita };
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return { resultado: "propuesta_abierta" };
    throw error;
  }
}

export async function buscarCita(id: string) {
  return prisma.cita.findUnique({ where: { id }, select: seleccionCita });
}

/** Las citas en que participa el usuario, como cliente o como prestador. */
export async function citasDeUsuario(usuarioId: string) {
  return prisma.cita.findMany({
    where: { OR: [{ clienteId: usuarioId }, { prestador: { usuarioId } }] },
    orderBy: [{ inicio: "asc" }, { id: "asc" }],
    // Una agenda personal no llega a esto; es un tope contra respuestas gigantes.
    take: 500,
    select: seleccionCita,
  });
}

/** La propuesta abierta entre ese cliente y ese prestador, si la hay. */
export async function propuestaAbierta(clienteId: string, prestadorId: string) {
  return prisma.cita.findFirst({ where: { clienteId, prestadorId, estado: "PROPUESTA" }, select: seleccionCita });
}

/**
 * Cambia la cita solo si sigue en el estado esperado: dos respuestas
 * simultáneas no pueden confirmar y rechazar la misma propuesta. false: ya
 * no estaba en ese estado.
 */
export async function cambiarSiEstado(
  id: string,
  estadoEsperado: EstadoCita,
  datos: Prisma.CitaUpdateManyMutationInput,
  opciones: { soloSiNoEmpezo?: boolean } = {},
): Promise<boolean> {
  const { count } = await prisma.cita.updateMany({
    // soloSiNoEmpezo: en la misma escritura, para que una respuesta que llega justo a la hora no confirme una cita que ya empezó.
    where: { id, estado: estadoEsperado, ...(opciones.soloSiNoEmpezo ? { inicio: { gt: new Date() } } : {}) },
    data: datos,
  });
  return count > 0;
}

/**
 * Citas CONFIRMADAS de ese usuario (como cliente o como prestador) que se
 * superponen con [inicio, fin). Sin duración, se supone una hora.
 */
export async function choquesDe(usuarioId: string, excluirId: string, inicio: Date, fin: Date) {
  const filas = await prisma.$queryRaw<{ id: string }[]>`
    SELECT c.id
      FROM citas c
     WHERE c.estado = 'CONFIRMADA'
       AND c.id <> ${excluirId}
       AND (c.cliente_id = ${usuarioId} OR c.prestador_id IN (SELECT id FROM perfiles_prestador WHERE usuario_id = ${usuarioId}))
       AND c.inicio < ${fin}
       AND c.inicio + make_interval(mins => COALESCE(c.duracion_minutos, ${DURACION_SUPUESTA_CHOQUE})) > ${inicio}
     ORDER BY c.inicio`;
  if (filas.length === 0) return [];
  return prisma.cita.findMany({ where: { id: { in: filas.map((fila) => fila.id) } }, orderBy: { inicio: "asc" }, select: seleccionCita });
}

/** Quienes contactaron a ese prestador, cada uno con su contacto más reciente. */
export async function contactosDelPrestador(prestadorId: string) {
  return prisma.contacto.findMany({
    where: { prestadorId },
    orderBy: [{ creadoEn: "desc" }, { id: "desc" }],
    take: 300,
    select: {
      creadoEn: true,
      cliente: { select: { id: true, nombre: true, activo: true } },
      servicio: { select: { id: true, titulo: true } },
    },
  });
}

export async function perfilDe(usuarioId: string) {
  return prisma.perfilPrestador.findUnique({ where: { usuarioId }, select: { id: true } });
}

/** CONFIRMADAS que empiezan en [desde, hasta) y no tienen recordatorio enviado. */
export async function paraRecordar(desde: Date, hasta: Date) {
  return prisma.cita.findMany({
    where: { estado: "CONFIRMADA", recordatorioEnviadoEn: null, inicio: { gte: desde, lt: hasta } },
    orderBy: { inicio: "asc" },
    select: seleccionCita,
  });
}

/** Marca el recordatorio solo si nadie lo marcó antes: dos corridas a la vez no envían dos veces. */
export async function reservarRecordatorio(id: string): Promise<boolean> {
  const { count } = await prisma.cita.updateMany({ where: { id, recordatorioEnviadoEn: null, estado: "CONFIRMADA" }, data: { recordatorioEnviadoEn: new Date() } });
  return count > 0;
}
