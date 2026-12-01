import type { Prisma } from "../../generated/prisma/client.js";
import { ErrorHttp } from "../../shared/errores.js";
import { obtenerProveedorPagos } from "../pagos/index.js";
import {
  CODIGO_PLAN_GRATUITO,
  CODIGO_PLAN_PREMIUM,
  activarSuscripcion,
  bloquearPerfil,
  buscarSuscripcion,
  cancelarSuscripcion,
  cerrarVencidas,
  contarServiciosQueOcupanCupo,
  perfilDe,
  planPorCodigo,
  planesVigentes,
  prestadorPorCorreo,
  suscripcionVigente,
  suscripcionesVigentes,
  tieneContratacionPendiente,
  type FilaPlan,
} from "./planes.repository.js";
import type { DatosActivar } from "./planes.schema.js";

/*
  PLANES. Dos, con sus datos en la tabla planes (precio y límite NO están en
  el código):
  - GRATUITO: el de quien no tiene una suscripción vigente. No hay filas de
    suscripción gratuita.
  - PREMIUM: servicios ilimitados y presencia en destacados.

  Reglas que NO cambian con el plan:
  - El orden del buscador. Los destacados son una franja aparte
    (servicios.destacados.repository.ts); la consulta del buscador no sabe
    que los planes existen.
  - Los servicios existentes. El límite se evalúa solo al crear uno nuevo
    («¿puede tener uno más?»). Nada se oculta ni se borra por exceder el
    límite: ni a quien ya tenía más antes de este cambio, ni a quien se le
    venció el premium.
*/

const DIA_MS = 24 * 60 * 60 * 1000;
const DIAS_AVISO_VENCIMIENTO = 7;

function planesNoDisponibles(): ErrorHttp {
  return new ErrorHttp(503, "PLANES_NO_DISPONIBLES", "Los planes no están configurados. Intenta más tarde.");
}

type Cliente = Parameters<typeof suscripcionVigente>[1];

/** El plan que rige hoy para ese usuario: el de su suscripción vigente, o el gratuito. */
async function planVigente(usuarioId: string, cliente?: Cliente) {
  const suscripcion = await suscripcionVigente(usuarioId, cliente);
  if (suscripcion) return { plan: suscripcion.plan, suscripcion };
  const gratuito = await planPorCodigo(CODIGO_PLAN_GRATUITO, cliente);
  if (!gratuito) throw planesNoDisponibles();
  return { plan: gratuito, suscripcion: null };
}

function vistaPlan(plan: FilaPlan) {
  return {
    codigo: plan.codigo,
    nombre: plan.nombre,
    precioMensual: plan.precioMensual,
    /** null: ilimitado. */
    limiteServicios: plan.limiteServicios,
    conDestacados: plan.conDestacados,
  };
}

/**
 * EL LÍMITE DE SERVICIOS. Único lugar del código donde se evalúa: lo llama
 * servicios.service (crear) DENTRO de la transacción en que se crea el
 * servicio, después de bloquear el perfil, así que dos altas simultáneas no
 * pueden pasar las dos con un solo cupo libre.
 *
 * La pregunta es «¿puede tener UNO MÁS?»: cuenta los que ocupan cupo
 * (publicados y pausados) y los compara con el límite del plan vigente.
 * Editar, pausar o reactivar un servicio existente nunca pasa por aquí.
 */
export async function exigirCupoParaServicioNuevo(tx: Prisma.TransactionClient, usuarioId: string, perfilId: string): Promise<void> {
  await bloquearPerfil(tx, perfilId);
  const { plan } = await planVigente(usuarioId, tx);
  if (plan.limiteServicios === null) return;

  const ocupados = await contarServiciosQueOcupanCupo(perfilId, tx);
  if (ocupados < plan.limiteServicios) return;

  const premium = await planPorCodigo(CODIGO_PLAN_PREMIUM, tx);
  const oferta =
    premium && premium.limiteServicios === null
      ? ` Con el plan ${premium.nombre} puedes tener servicios ilimitados.`
      : "";
  throw new ErrorHttp(
    409,
    "LIMITE_DE_PLAN",
    `Tu plan ${plan.nombre} permite ${plan.limiteServicios} ${plan.limiteServicios === 1 ? "servicio" : "servicios"} y ya tienes ${ocupados} (publicados o pausados). Tus servicios actuales siguen igual; para agregar otro, elimina uno o cambia de plan.${oferta}`,
  );
}

/** «Mi plan», para el prestador: su plan, hasta cuándo, cuántos servicios usa y la comparación. */
export async function miPlan(usuarioId: string) {
  await cerrarVencidas({ usuarioId });
  const { plan, suscripcion } = await planVigente(usuarioId);
  const perfil = await perfilDe(usuarioId);
  const ocupados = perfil ? await contarServiciosQueOcupanCupo(perfil.id) : 0;
  return {
    plan: vistaPlan(plan),
    suscripcion: suscripcion
      ? {
          termino: suscripcion.termino.toISOString(),
          origen: suscripcion.origen,
          estado: suscripcion.estado,
          /** Fin del último período pagado (solo pasarela). */
          pagadoHasta: suscripcion.pagadoHasta?.toISOString() ?? null,
          /** true: no se renovará (la canceló, o es manual). */
          seRenueva: suscripcion.origen === "PASARELA" && suscripcion.renovacionCanceladaEn === null,
        }
      : null,
    serviciosQueOcupanCupo: ocupados,
    puedeAgregarOtro: plan.limiteServicios === null || ocupados < plan.limiteServicios,
    planes: (await planesVigentes()).map(vistaPlan),
    /** Si se puede contratar en línea (hay pasarela configurada). */
    pagoEnLinea: obtenerProveedorPagos() !== null,
    /** Una contratación esperando la confirmación del pago. */
    contratacionPendiente: suscripcion ? false : await tieneContratacionPendiente(usuarioId),
  };
}

/** Un administrador activa el premium a un prestador por `meses` meses, con un motivo. */
export async function activarPremium(adminId: string, datos: DatosActivar) {
  const prestador = await prestadorPorCorreo(datos.correo);
  if (!prestador || !prestador.activo || prestador.rol !== "PRESTADOR") {
    throw new ErrorHttp(404, "PRESTADOR_NO_ENCONTRADO", "No hay una cuenta de prestador activa con ese correo.", [
      { campo: "correo", mensaje: "No hay una cuenta de prestador activa con ese correo." },
    ]);
  }
  const premium = await planPorCodigo(CODIGO_PLAN_PREMIUM);
  if (!premium) throw planesNoDisponibles();

  const resultado = await activarSuscripcion({ usuarioId: prestador.id, planId: premium.id, meses: datos.meses, autorId: adminId, motivo: datos.motivo });
  if (resultado.resultado === "ya_activa") {
    throw new ErrorHttp(
      409,
      "SUSCRIPCION_ACTIVA",
      "Ese prestador ya tiene una suscripción activa o una contratación en curso por la pasarela. Cancélala primero si quieres reemplazarla.",
    );
  }
  return { suscripcion: { id: resultado.id, prestador: prestador.nombre, plan: premium.nombre, termino: resultado.termino.toISOString() } };
}

/** Un administrador cancela una suscripción vigente, con motivo. */
export async function cancelar(adminId: string, suscripcionId: string, motivo: string) {
  const suscripcion = await buscarSuscripcion(suscripcionId);
  if (!suscripcion) throw new ErrorHttp(404, "SUSCRIPCION_NO_ENCONTRADA", "Esa suscripción no existe.");
  await cerrarVencidas({ usuarioId: suscripcion.usuarioId });
  // Una de la pasarela se cancela PRIMERO en el proveedor, de inmediato: si
  // no, Flow le seguiría cobrando a una persona sin plan. Si Flow no
  // responde, no se cancela nada (se puede reintentar).
  if (suscripcion.origen === "PASARELA" && suscripcion.idSuscripcionExterna && (suscripcion.estado === "ACTIVA" || suscripcion.estado === "EN_GRACIA")) {
    const proveedor = obtenerProveedorPagos();
    if (!proveedor || proveedor.nombre !== suscripcion.proveedor) {
      throw new ErrorHttp(503, "PAGO_NO_DISPONIBLE", "La pasarela de esta suscripción no está configurada: cancélala desde el panel de Flow.");
    }
    try {
      await proveedor.cancelarSuscripcion(suscripcion.idSuscripcionExterna, "ahora");
    } catch (error) {
      console.error("[planes] No se pudo cancelar en el proveedor:", error instanceof Error ? error.message : error);
      throw new ErrorHttp(502, "PASARELA_NO_DISPONIBLE", "No se pudo cancelar en Flow. No se cambió nada; intenta de nuevo.");
    }
  }
  if (!(await cancelarSuscripcion({ id: suscripcionId, autorId: adminId, motivo }))) {
    throw new ErrorHttp(409, "SUSCRIPCION_NO_ACTIVA", "Esa suscripción ya no está activa.");
  }
  return { mensaje: "Suscripción cancelada." };
}

/** Para el panel: las vigentes, con las que vencen en los próximos 7 días marcadas. */
export async function vigentes(ahora: Date = new Date()) {
  await cerrarVencidas("todas");
  const limiteAviso = ahora.getTime() + DIAS_AVISO_VENCIMIENTO * DIA_MS;
  return {
    suscripciones: (await suscripcionesVigentes()).map((suscripcion) => ({
      id: suscripcion.id,
      plan: suscripcion.plan.nombre,
      origen: suscripcion.origen,
      estado: suscripcion.estado,
      seRenueva: suscripcion.origen === "PASARELA" && suscripcion.renovacionCanceladaEn === null,
      inicio: suscripcion.inicio.toISOString(),
      termino: suscripcion.termino.toISOString(),
      venceProntamente: suscripcion.termino.getTime() <= limiteAviso,
      prestador: { id: suscripcion.usuario.id, nombre: suscripcion.usuario.nombre, correo: suscripcion.usuario.correo },
    })),
  };
}
