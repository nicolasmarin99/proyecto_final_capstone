import { prisma } from "../../db.js";
import { Prisma, type EstadoSuscripcion, type TipoIncidentePago } from "../../generated/prisma/client.js";

type Tx = Prisma.TransactionClient;

/** Lo que el servicio necesita de una suscripción de la pasarela. */
const seleccionSuscripcion = {
  id: true,
  usuarioId: true,
  estado: true,
  origen: true,
  proveedor: true,
  idClienteExterno: true,
  idSuscripcionExterna: true,
  tokenRegistroExterno: true,
  inicio: true,
  termino: true,
  caducaEn: true,
  pagadoHasta: true,
  renovacionCanceladaEn: true,
  plan: { select: { id: true, nombre: true, precioMensual: true } },
  usuario: { select: { nombre: true, correo: true } },
} as const;

export type SuscripcionPasarela = Prisma.SuscripcionGetPayload<{ select: typeof seleccionSuscripcion }>;

export async function suscripcionPorId(id: string, cliente: typeof prisma | Tx = prisma): Promise<SuscripcionPasarela | null> {
  return cliente.suscripcion.findUnique({ where: { id }, select: seleccionSuscripcion });
}

/** Bloquea la fila hasta el fin de la transacción: dos avisos simultáneos del mismo cobro se ordenan aquí. */
export async function bloquearSuscripcion(tx: Tx, id: string): Promise<SuscripcionPasarela | null> {
  await tx.$queryRaw`SELECT id FROM suscripciones WHERE id = ${id} FOR UPDATE`;
  return suscripcionPorId(id, tx);
}

/** La suscripción abierta (pendiente, activa o en gracia) del usuario, si tiene. */
export async function suscripcionAbierta(usuarioId: string): Promise<SuscripcionPasarela | null> {
  return prisma.suscripcion.findFirst({
    where: { usuarioId, estado: { in: ["PENDIENTE", "ACTIVA", "EN_GRACIA"] } },
    select: seleccionSuscripcion,
  });
}

/** Días hacia atrás en que una suscripción VENCIDA de la pasarela todavía puede recibir un cobro atrasado. */
export const DIAS_COBRO_ATRASADO = 30;
const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Las suscripciones de este proveedor que pueden cambiar por un aviso: las
 * abiertas, y las vencidas hace poco con la renovación vigente (un cobro de
 * renovación que llegó tarde, con la API dormida, las reabre).
 */
function filtroSincronizables(proveedor: string, ahora: Date): Prisma.SuscripcionWhereInput {
  return {
    proveedor,
    origen: "PASARELA",
    OR: [
      { estado: { in: ["PENDIENTE", "ACTIVA", "EN_GRACIA"] } },
      { estado: "VENCIDA", renovacionCanceladaEn: null, termino: { gt: new Date(ahora.getTime() - DIAS_COBRO_ATRASADO * DIA_MS) } },
    ],
  };
}

/** Candidatas para un aviso: las sincronizables de quien figura como pagador. */
export async function candidatasDelPagador(proveedor: string, correo: string, ahora: Date): Promise<SuscripcionPasarela[]> {
  return prisma.suscripcion.findMany({
    where: { ...filtroSincronizables(proveedor, ahora), usuario: { correo: { equals: correo, mode: "insensitive" } } },
    orderBy: { creadoEn: "desc" },
    take: 5,
    select: seleccionSuscripcion,
  });
}

/** Un lote de sincronizables, en orden de id, después de `desdeId` (paginación por cursor). */
export async function loteSincronizable(proveedor: string, ahora: Date, desdeId: string | null, tamano: number): Promise<SuscripcionPasarela[]> {
  return prisma.suscripcion.findMany({
    where: { ...filtroSincronizables(proveedor, ahora), ...(desdeId ? { id: { gt: desdeId } } : {}) },
    orderBy: { id: "asc" },
    take: tamano,
    select: seleccionSuscripcion,
  });
}

export async function clientePasarela(usuarioId: string, proveedor: string): Promise<string | null> {
  const fila = await prisma.clientePasarela.findUnique({ where: { usuarioId_proveedor: { usuarioId, proveedor } }, select: { idClienteExterno: true } });
  return fila?.idClienteExterno ?? null;
}

/**
 * Guarda el cliente del proveedor APENAS se crea, antes de los pasos que
 * siguen: si uno de ellos falla, el reintento lo reutiliza en vez de pedir
 * otro (Flow no deja dos clientes con el mismo externalId).
 */
export async function guardarClientePasarela(usuarioId: string, proveedor: string, idClienteExterno: string): Promise<void> {
  await prisma.clientePasarela.upsert({
    where: { usuarioId_proveedor: { usuarioId, proveedor } },
    create: { usuarioId, proveedor, idClienteExterno },
    update: {},
  });
}

export async function versionTerminosSuscripcionVigente() {
  return prisma.versionTerminosSuscripcion.findFirst({
    where: { vigenteDesde: { lte: new Date() } },
    orderBy: { vigenteDesde: "desc" },
    select: { id: true, version: true, vigenteDesde: true, contenido: true },
  });
}

export async function datosContratante(usuarioId: string) {
  return prisma.usuario.findUnique({ where: { id: usuarioId }, select: { nombre: true, correo: true, rol: true, activo: true } });
}

export type ResultadoCrearPendiente = "creada" | "ya_abierta";

/**
 * La suscripción PENDIENTE, su aceptación de términos y su evento, en UNA
 * transacción: no hay contratación sin aceptación registrada. Si el usuario
 * ya tiene una abierta, el índice único parcial la rechaza.
 */
export async function crearPendiente(datos: {
  id: string;
  usuarioId: string;
  planId: string;
  proveedor: string;
  idClienteExterno: string;
  tokenRegistro: string;
  caducaEn: Date;
  versionTerminosId: string;
  versionTerminos: string;
}): Promise<ResultadoCrearPendiente> {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.clientePasarela.upsert({
        where: { usuarioId_proveedor: { usuarioId: datos.usuarioId, proveedor: datos.proveedor } },
        create: { usuarioId: datos.usuarioId, proveedor: datos.proveedor, idClienteExterno: datos.idClienteExterno },
        update: {},
      });
      const ahora = new Date();
      await tx.suscripcion.create({
        data: {
          id: datos.id,
          usuarioId: datos.usuarioId,
          planId: datos.planId,
          estado: "PENDIENTE",
          origen: "PASARELA",
          proveedor: datos.proveedor,
          idClienteExterno: datos.idClienteExterno,
          tokenRegistroExterno: datos.tokenRegistro,
          // Una pendiente no da nada: inicio = término.
          inicio: ahora,
          termino: ahora,
          caducaEn: datos.caducaEn,
        },
      });
      await tx.aceptacionTerminosSuscripcion.create({ data: { suscripcionId: datos.id, usuarioId: datos.usuarioId, versionId: datos.versionTerminosId } });
      await tx.eventoSuscripcion.create({
        data: {
          suscripcionId: datos.id,
          tipo: "CONTRATACION",
          autorId: datos.usuarioId,
          motivo: `Contratación iniciada en la pasarela. Aceptó los términos de la suscripción, versión ${datos.versionTerminos}.`,
        },
      });
    });
    return "creada";
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "ya_abierta";
    throw error;
  }
}

/** Guarda el id que el proveedor le dio a la suscripción (una sola vez). */
export async function guardarSuscripcionExterna(id: string, idSuscripcionExterna: string): Promise<void> {
  await prisma.suscripcion.updateMany({ where: { id, idSuscripcionExterna: null }, data: { idSuscripcionExterna } });
}

/** Registra un pago. false: ese cobro ya estaba registrado (aviso repetido). */
export async function registrarPago(
  tx: Tx,
  datos: Omit<Prisma.PagoUncheckedCreateInput, "id" | "creadoEn">,
): Promise<boolean> {
  const { count } = await tx.pago.createMany({ data: [datos], skipDuplicates: true });
  return count === 1;
}

/** Registra un incidente. false: ese mismo incidente ya estaba (no se vuelve a avisar). */
export async function registrarIncidente(
  datos: { tipo: TipoIncidentePago; suscripcionId: string | null; referenciaExterna: string; detalle: string },
  cliente: typeof prisma | Tx = prisma,
): Promise<boolean> {
  const { count } = await cliente.incidentePago.createMany({ data: [{ ...datos, detalle: datos.detalle.slice(0, 500) }], skipDuplicates: true });
  return count === 1;
}

/**
 * Cambia el estado (y lo demás) solo si sigue en uno de los estados
 * esperados. false: otro proceso llegó antes.
 */
export async function actualizarSiEsta(
  tx: Tx,
  id: string,
  estados: EstadoSuscripcion[],
  datos: Prisma.SuscripcionUpdateManyMutationInput,
): Promise<boolean> {
  const { count } = await tx.suscripcion.updateMany({ where: { id, estado: { in: estados } }, data: datos });
  return count === 1;
}

export async function registrarEvento(
  tx: Tx | typeof prisma,
  datos: { suscripcionId: string; tipo: Prisma.EventoSuscripcionUncheckedCreateInput["tipo"]; autorId: string | null; motivo: string },
): Promise<void> {
  await tx.eventoSuscripcion.create({ data: datos });
}

/** Las que vencen pronto y NO se renuevan (manuales o con la renovación cancelada), sin aviso enviado. */
export async function porVencerSinRenovacion(hasta: Date) {
  return prisma.suscripcion.findMany({
    where: {
      estado: "ACTIVA",
      avisoVencimientoEnviadoEn: null,
      termino: { gt: new Date(), lte: hasta },
      OR: [{ origen: "MANUAL" }, { renovacionCanceladaEn: { not: null } }],
    },
    take: 500,
    select: { id: true, termino: true, plan: { select: { nombre: true } }, usuario: { select: { nombre: true, correo: true } } },
  });
}

/** Marca el aviso de vencimiento ANTES de enviarlo: dos corridas a la vez no envían dos. */
export async function marcarAvisoVencimiento(id: string): Promise<boolean> {
  const { count } = await prisma.suscripcion.updateMany({ where: { id, avisoVencimientoEnviadoEn: null }, data: { avisoVencimientoEnviadoEn: new Date() } });
  return count === 1;
}

export async function correosAdministradores(): Promise<string[]> {
  const filas = await prisma.usuario.findMany({ where: { rol: "ADMINISTRADOR", activo: true }, select: { correo: true }, take: 20 });
  return filas.map((fila) => fila.correo);
}

/** Para el panel: los pagos y los incidentes más recientes. */
export async function pagosRecientes(limite: number) {
  return prisma.pago.findMany({
    orderBy: [{ creadoEn: "desc" }, { id: "asc" }],
    take: limite,
    select: {
      id: true,
      proveedor: true,
      idCobroExterno: true,
      ordenExterna: true,
      monto: true,
      moneda: true,
      estado: true,
      periodoInicio: true,
      periodoTermino: true,
      pagadoEn: true,
      creadoEn: true,
      suscripcion: { select: { id: true, estado: true, usuario: { select: { nombre: true, correo: true } } } },
    },
  });
}

export async function incidentesRecientes(limite: number) {
  return prisma.incidentePago.findMany({
    orderBy: [{ creadoEn: "desc" }, { id: "asc" }],
    take: limite,
    select: { id: true, tipo: true, referenciaExterna: true, detalle: true, creadoEn: true, suscripcionId: true },
  });
}
