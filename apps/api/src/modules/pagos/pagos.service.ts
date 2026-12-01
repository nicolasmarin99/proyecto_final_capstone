import { randomUUID } from "node:crypto";
import { prisma } from "../../db.js";
import type { EstadoSuscripcion } from "../../generated/prisma/client.js";
import { ErrorHttp } from "../../shared/errores.js";
import { enviarSinInterrumpir } from "../correo/index.js";
import {
  correoCancelacionSuscripcion,
  correoCobroFallido,
  correoPagoConfirmado,
  correoVencimientoProximo,
} from "../correo/correo.plantillas.js";
import { CODIGO_PLAN_PREMIUM, cerrarVencidas, planPorCodigo } from "../planes/planes.repository.js";
import { obtenerProveedorPagos } from "./index.js";
import { alertarAdministradores, alertarIntentoSospechoso } from "./pagos.alertas.js";
import { urlRetorno } from "./pagos.firma.js";
import {
  actualizarSiEsta,
  bloquearSuscripcion,
  candidatasDelPagador,
  clientePasarela,
  crearPendiente,
  datosContratante,
  guardarClientePasarela,
  guardarSuscripcionExterna,
  incidentesRecientes,
  loteSincronizable,
  marcarAvisoVencimiento,
  pagosRecientes,
  porVencerSinRenovacion,
  registrarEvento,
  registrarIncidente,
  registrarPago,
  suscripcionAbierta,
  suscripcionPorId,
  versionTerminosSuscripcionVigente,
  type SuscripcionPasarela,
} from "./pagos.repository.js";
import { ErrorProveedorPagos, type CobroExterno, type ProveedorPagos, type SuscripcionExterna } from "./pagos.tipos.js";

/*
  PASARELA DE PAGO DEL PLAN PREMIUM.

  Ciclo de una suscripción de la pasarela:

    contratar ──► PENDIENTE ──(pago confirmado)──► ACTIVA ──(renovación pagada)──► ACTIVA
                     │                               │  └─(cobro fallido)──► EN_GRACIA ──(pago)──► ACTIVA
                     │                               │                          └─(fin de la gracia)──► VENCIDA
                     │                               └─(prestador cancela)──► ACTIVA sin renovación ──(término)──► VENCIDA
                     └─(no se paga a tiempo)──► CADUCADA

  Reglas que gobiernan todo:
  - El premium lo da SOLO un pago confirmado CONSULTANDO al proveedor. Nada
    de lo que llega en el cuerpo de un aviso se cree: el aviso trae un token
    y con él se pregunta a Flow por una llamada firmada con nuestras
    credenciales.
  - Cada cobro del proveedor se registra una sola vez (restricción única en
    pagos). Recibir el mismo aviso tres veces no extiende nada: el término
    sale de la fecha de fin del período pagado, no de «ahora + un mes».
  - El monto se contrasta con el precio del plan en NUESTRA base. Si no
    coincide, el pago queda registrado como tal, no activa nada y se avisa.
  - Un aviso que se pierde (la API dormida en Render) no se pierde el pago:
    reconciliar() consulta al proveedor cada 6 horas y aplica lo que falte,
    por el mismo camino (sincronizar), así que es igual de idempotente.
*/

const MINUTO_MS = 60 * 1000;
const DIA_MS = 24 * 60 * MINUTO_MS;

/** Cuánto vive una contratación sin pagar. Después caduca y no deja nada. */
export const MINUTOS_CADUCIDAD_PENDIENTE = 120;
/** Días que se mantiene el premium tras un cobro de renovación fallido. */
export const DIAS_GRACIA = 5;
/**
 * Margen después del fin del período pagado, mientras la renovación está
 * vigente: Flow cobra la renovación ese día, y el aviso puede tardar. Sin
 * él, el premium se cortaría unas horas cada mes. Al cancelar, se quita.
 */
const MARGEN_RENOVACION_MS = DIA_MS;
/** Con cuántos días de anticipación se avisa un vencimiento sin renovación. */
const DIAS_AVISO_VENCIMIENTO = 3;
const TAMANO_LOTE = 50;

function pagoNoDisponible(): ErrorHttp {
  return new ErrorHttp(503, "PAGO_NO_DISPONIBLE", "El pago en línea no está disponible por ahora. Intenta más tarde.");
}

function pasarelaCaida(): ErrorHttp {
  return new ErrorHttp(502, "PASARELA_NO_DISPONIBLE", "No pudimos comunicarnos con Flow. No se te cobró nada; intenta de nuevo en unos minutos.");
}

/**
 * Qué decirle a la persona cuando la contratación no pudo empezar. «No
 * pudimos comunicarnos» solo si Flow no respondió: si respondió y rechazó
 * un dato, decirlo así. El detalle técnico queda en el log, nunca aquí.
 */
function errorDeContratacion(error: unknown): ErrorHttp {
  if (!(error instanceof ErrorProveedorPagos) || error.transitorio) return pasarelaCaida();
  if (/email/i.test(error.detalleProveedor)) {
    return new ErrorHttp(422, "CORREO_NO_ACEPTADO", "Flow no acepta el correo de tu cuenta. Cámbialo en tu perfil por uno que uses y vuelve a intentarlo. No se te cobró nada.");
  }
  return new ErrorHttp(502, "PASARELA_RECHAZO", "Flow rechazó la solicitud. No se te cobró nada; si se repite, escríbenos a localclnacional@gmail.com.");
}

function sumarUnMes(fecha: Date): Date {
  const resultado = new Date(fecha);
  resultado.setUTCMonth(resultado.getUTCMonth() + 1);
  return resultado;
}

async function ejecutar(acciones: (() => Promise<void>)[]): Promise<void> {
  for (const accion of acciones) {
    try {
      await accion();
    } catch (error) {
      console.error("[pagos] Falló una acción posterior a la sincronización:", error instanceof Error ? error.message : error);
    }
  }
}

// ─── Sincronizar: el ÚNICO camino que activa, renueva o pone en gracia ───

/**
 * Aplica a la suscripción local lo que el proveedor dice de ella. Lo usan
 * el aviso de pago, el retorno del navegador y la reconciliación.
 *
 * Idempotente:
 * - cada cobro pagado se inserta en pagos con ON CONFLICT DO NOTHING sobre
 *   (proveedor, id del cobro): solo el PRIMER aviso de un cobro lo aplica;
 * - el término se calcula desde el fin del período pagado del cobro (dato
 *   del proveedor), y nunca retrocede;
 * - todo ocurre con la fila de la suscripción bloqueada (FOR UPDATE), así
 *   que dos avisos simultáneos se ordenan y el segundo ya ve el pago.
 *
 * Los correos y alertas se envían DESPUÉS de confirmar la transacción.
 */
async function sincronizar(local: SuscripcionPasarela, externa: SuscripcionExterna, proveedor: ProveedorPagos): Promise<EstadoSuscripcion> {
  const despues: (() => Promise<void>)[] = [];

  // ¿Es de verdad la suscripción de esta persona? Se compara con lo que
  // NOSOTROS guardamos al crearla, no con nada que venga de afuera.
  const ajena =
    externa.idSuscripcionExterna !== local.idSuscripcionExterna ||
    externa.idClienteExterno !== local.idClienteExterno ||
    (externa.referencia !== null && externa.referencia !== local.id);
  if (ajena) {
    const nuevo = await registrarIncidente({
      tipo: "SUSCRIPCION_AJENA",
      suscripcionId: local.id,
      referenciaExterna: `suscripcion:${proveedor.nombre}:${externa.idSuscripcionExterna}`,
      detalle: `La suscripción ${externa.idSuscripcionExterna} del proveedor no corresponde al cliente ni a la referencia guardados para la suscripción ${local.id}. No se aplicó nada.`,
    });
    if (nuevo) await alertarAdministradores("Suscripción del proveedor que no corresponde", `Revisa la suscripción ${local.id}: el proveedor devolvió datos de otro cliente.`);
    return local.estado;
  }

  const estadoFinal = await prisma.$transaction(async (tx) => {
    const actual = await bloquearSuscripcion(tx, local.id);
    if (!actual) return local.estado;
    const ahora = new Date();
    const precio = actual.plan.precioMensual;
    let estado = actual.estado;
    let pagadoHasta = actual.pagadoHasta;
    const aprobados: CobroExterno[] = [];

    const pagados = externa.cobros
      .filter((cobro) => cobro.estado === "PAGADO")
      .sort((a, b) => (a.periodoInicio?.getTime() ?? 0) - (b.periodoInicio?.getTime() ?? 0));

    for (const cobro of pagados) {
      const montoCorrecto = cobro.monto === precio && cobro.moneda === "CLP";
      const nuevo = await registrarPago(tx, {
        suscripcionId: actual.id,
        proveedor: proveedor.nombre,
        idCobroExterno: cobro.idCobroExterno,
        ordenExterna: cobro.ordenExterna,
        monto: Math.round(cobro.monto),
        moneda: cobro.moneda,
        estado: montoCorrecto ? "APROBADO" : "MONTO_NO_COINCIDE",
        periodoInicio: cobro.periodoInicio,
        periodoTermino: cobro.periodoTermino,
        pagadoEn: cobro.pagadoEn,
      });
      if (!nuevo) continue; // Ya aplicado: aviso repetido o reconciliación.

      if (!montoCorrecto) {
        const incidente = await registrarIncidente(
          {
            tipo: "MONTO_NO_COINCIDE",
            suscripcionId: actual.id,
            referenciaExterna: `cobro:${proveedor.nombre}:${cobro.idCobroExterno}`,
            detalle: `El cobro ${cobro.idCobroExterno} (orden ${cobro.ordenExterna ?? "sin orden"}) es por ${cobro.monto} ${cobro.moneda} y el plan ${actual.plan.nombre} cuesta ${precio} CLP. No se activó nada.`,
          },
          tx,
        );
        if (incidente) {
          despues.push(() =>
            alertarAdministradores(
              "Pago con un monto distinto del precio del plan",
              `Suscripción ${actual.id}: Flow cobró ${cobro.monto} ${cobro.moneda} y el plan cuesta ${precio} CLP. No se activó el plan. ` +
                "Revisa el monto del plan en Flow y, si corresponde, reembolsa o activa a mano.",
            ),
          );
        }
        continue;
      }

      aprobados.push(cobro);
      const fin = cobro.periodoTermino ?? sumarUnMes(cobro.pagadoEn ?? ahora);
      if (!pagadoHasta || fin > pagadoHasta) pagadoHasta = fin;
    }

    if (aprobados.length > 0 && pagadoHasta) {
      // Una VENCIDA se reabre con un cobro atrasado, salvo que la persona ya
      // tenga otra abierta (volvió a contratar): eso lo resuelve una persona.
      const otraAbierta =
        actual.estado === "VENCIDA" &&
        (await tx.suscripcion.count({ where: { usuarioId: actual.usuarioId, id: { not: actual.id }, estado: { in: ["PENDIENTE", "ACTIVA", "EN_GRACIA"] } } })) > 0;
      if (otraAbierta) {
        const incidente = await registrarIncidente(
          {
            tipo: "COBRO_EN_SUSCRIPCION_CERRADA",
            suscripcionId: actual.id,
            referenciaExterna: `cobro:${proveedor.nombre}:${aprobados[0]?.idCobroExterno ?? actual.id}`,
            detalle: `Llegó un cobro pagado para la suscripción vencida ${actual.id}, pero la persona ya tiene otra abierta. No se aplicó: revisa si corresponde reembolsar.`,
          },
          tx,
        );
        if (incidente) despues.push(() => alertarAdministradores("Cobro pagado en una suscripción ya cerrada", `Suscripción ${actual.id}: revisa el panel de pagos.`));
      } else {
        const termino = actual.renovacionCanceladaEn ? pagadoHasta : new Date(pagadoHasta.getTime() + MARGEN_RENOVACION_MS);
        const renovacion = actual.estado !== "PENDIENTE";
        const aplicado = await actualizarSiEsta(tx, actual.id, ["PENDIENTE", "ACTIVA", "EN_GRACIA", "VENCIDA"], {
          estado: "ACTIVA",
          pagadoHasta,
          termino,
          caducaEn: null,
          avisoVencimientoEnviadoEn: null,
          ...(renovacion ? {} : { inicio: ahora }),
        });
        if (aplicado) {
          estado = "ACTIVA";
          for (const cobro of aprobados) {
            await registrarEvento(tx, {
              suscripcionId: actual.id,
              tipo: renovacion || cobro !== aprobados[0] ? "RENOVACION" : "ACTIVACION",
              autorId: null,
              motivo: `Pago confirmado por ${proveedor.nombre}: cobro ${cobro.idCobroExterno}, ${cobro.monto} ${cobro.moneda}.`,
            });
            const esRenovacion = renovacion || cobro !== aprobados[0];
            despues.push(() =>
              enviarSinInterrumpir(
                correoPagoConfirmado(actual.usuario.correo, {
                  plan: actual.plan.nombre,
                  monto: cobro.monto,
                  periodoInicio: cobro.periodoInicio,
                  periodoTermino: cobro.periodoTermino,
                  orden: cobro.ordenExterna,
                  renovacion: esRenovacion,
                }),
              ),
            );
          }
        }
      }
    } else {
      // Sin pagos nuevos: ¿falló el cobro de la renovación? Se mira un
      // intento fallido en un cobro impago. Gracia desde el fin de lo pagado.
      const fallido = externa.cobros.some((cobro) => cobro.estado === "IMPAGO" && cobro.conError);
      const puedeEntrarEnGracia =
        fallido && (actual.estado === "ACTIVA" || actual.estado === "VENCIDA") && !actual.renovacionCanceladaEn && actual.pagadoHasta !== null;
      if (puedeEntrarEnGracia && actual.pagadoHasta) {
        const graciaHasta = new Date(actual.pagadoHasta.getTime() + DIAS_GRACIA * DIA_MS);
        const otraAbierta =
          actual.estado === "VENCIDA" &&
          (await tx.suscripcion.count({ where: { usuarioId: actual.usuarioId, id: { not: actual.id }, estado: { in: ["PENDIENTE", "ACTIVA", "EN_GRACIA"] } } })) > 0;
        if (graciaHasta > ahora && !otraAbierta) {
          const termino = graciaHasta > actual.termino ? graciaHasta : actual.termino;
          if (await actualizarSiEsta(tx, actual.id, ["ACTIVA", "VENCIDA"], { estado: "EN_GRACIA", termino })) {
            estado = "EN_GRACIA";
            await registrarEvento(tx, {
              suscripcionId: actual.id,
              tipo: "COBRO_FALLIDO",
              autorId: null,
              motivo: `Falló el cobro de la renovación. Se mantiene el plan en gracia hasta ${termino.toISOString()}.`,
            });
            despues.push(() => enviarSinInterrumpir(correoCobroFallido(actual.usuario.correo, { plan: actual.plan.nombre, graciaHasta: termino })));
          }
        }
      }
    }

    // El proveedor canceló la suscripción (agotó los reintentos, o alguien
    // la canceló desde el panel de Flow): ya no se renueva. Lo pagado se
    // respeta; la gracia en curso, también.
    if (externa.estado === "CANCELADA" && !actual.renovacionCanceladaEn && (estado === "ACTIVA" || estado === "EN_GRACIA")) {
      const filaActual = await suscripcionPorId(actual.id, tx);
      const termino =
        estado === "ACTIVA" && filaActual?.pagadoHasta && filaActual.pagadoHasta < filaActual.termino ? filaActual.pagadoHasta : (filaActual?.termino ?? actual.termino);
      if (await actualizarSiEsta(tx, actual.id, [estado], { renovacionCanceladaEn: ahora, termino })) {
        await registrarEvento(tx, {
          suscripcionId: actual.id,
          tipo: "CANCELACION_RENOVACION",
          autorId: null,
          motivo: "El proveedor de pagos informó la suscripción como cancelada: no se renovará.",
        });
      }
    }

    return estado;
  });

  await ejecutar(despues);
  return estadoFinal;
}

/**
 * Lleva una suscripción local al día con el proveedor. Si es una PENDIENTE
 * cuyo retorno del navegador se perdió, y la tarjeta sí quedó registrada a
 * tiempo, crea la suscripción en el proveedor (lo que el retorno no hizo).
 */
async function sincronizarUna(local: SuscripcionPasarela, proveedor: ProveedorPagos): Promise<EstadoSuscripcion> {
  if (local.proveedor !== proveedor.nombre) return local.estado;
  let idExterna = local.idSuscripcionExterna;

  if (!idExterna && local.estado === "PENDIENTE" && local.tokenRegistroExterno && local.idClienteExterno && local.caducaEn && local.caducaEn > new Date()) {
    const registro = await proveedor.resultadoRegistro(local.tokenRegistroExterno);
    if (registro.registrada && registro.idClienteExterno === local.idClienteExterno) {
      idExterna = (await proveedor.crearSuscripcion({ idClienteExterno: local.idClienteExterno, referencia: local.id })).idSuscripcionExterna;
      await guardarSuscripcionExterna(local.id, idExterna);
    }
  }
  if (!idExterna) return local.estado;

  const externa = await proveedor.consultarSuscripcion(idExterna);
  return sincronizar({ ...local, idSuscripcionExterna: idExterna }, externa, proveedor);
}

/**
 * Una PENDIENTE vencida (o reemplazada) caduca: CADUCADA, sin premium. Si
 * ya existía en el proveedor, primero se cancela allá, AHORA, para que no
 * se le cobre a nadie después. Si el proveedor no responde, no se caduca:
 * mejor reintentarlo en la próxima corrida que dejar un cobro vivo.
 */
async function caducar(local: SuscripcionPasarela, proveedor: ProveedorPagos, motivo: string): Promise<boolean> {
  if (local.estado !== "PENDIENTE") return false;
  if (local.idSuscripcionExterna) await proveedor.cancelarSuscripcion(local.idSuscripcionExterna, "ahora");
  return prisma.$transaction(async (tx) => {
    if (!(await actualizarSiEsta(tx, local.id, ["PENDIENTE"], { estado: "CADUCADA" }))) return false;
    await registrarEvento(tx, { suscripcionId: local.id, tipo: "CADUCIDAD", autorId: null, motivo });
    return true;
  });
}

// ─── Contratar ───────────────────────────────────────────────────────────

/** Los términos de la suscripción vigentes, para leerlos antes de contratar. Público. */
export async function terminosSuscripcion() {
  const version = await versionTerminosSuscripcionVigente();
  if (!version) throw new ErrorHttp(503, "TERMINOS_NO_DISPONIBLES", "Los términos de la suscripción no están disponibles. Intenta más tarde.");
  return { version: version.version, vigenteDesde: version.vigenteDesde.toISOString(), contenido: version.contenido };
}

/**
 * El prestador contrata el premium. Devuelve la URL de Flow a la que se
 * redirige su navegador para registrar la tarjeta: los datos de la tarjeta
 * se escriben ALLÁ y nunca pasan por esta API.
 *
 * La suscripción local nace PENDIENTE (sin premium) con el cliente y el
 * token de registro del proveedor. El premium llega con el pago confirmado.
 */
export async function contratar(usuarioId: string, versionTerminos: string): Promise<{ urlPago: string }> {
  const proveedor = obtenerProveedorPagos();
  if (!proveedor) throw pagoNoDisponible();

  // Primero los términos: sin aceptación de la versión vigente, nada sale hacia Flow.
  const terminos = await versionTerminosSuscripcionVigente();
  if (!terminos) throw new ErrorHttp(503, "TERMINOS_NO_DISPONIBLES", "Los términos de la suscripción no están disponibles. Intenta más tarde.");
  if (terminos.version !== versionTerminos) {
    throw new ErrorHttp(409, "TERMINOS_SUSCRIPCION_DESACTUALIZADOS", "Los términos de la suscripción cambiaron. Léelos de nuevo y vuelve a aceptarlos.", [
      { campo: "aceptaTerminos", mensaje: "Revisa la versión vigente de los términos de la suscripción y vuelve a aceptarla." },
    ]);
  }

  const premium = await planPorCodigo(CODIGO_PLAN_PREMIUM);
  if (!premium || premium.precioMensual <= 0) throw pagoNoDisponible();
  const usuario = await datosContratante(usuarioId);
  if (!usuario?.activo) throw new ErrorHttp(401, "NO_AUTENTICADO", "Debes iniciar sesión para continuar.");

  await cerrarVencidas({ usuarioId });
  const abierta = await suscripcionAbierta(usuarioId);
  if (abierta && abierta.estado !== "PENDIENTE") {
    throw new ErrorHttp(409, "YA_TIENE_PREMIUM", "Ya tienes una suscripción vigente. Puedes verla en «Mi plan».");
  }
  if (abierta) {
    // Volvió a «Contratar» con una pendiente: puede que la anterior sí se
    // haya pagado (y el aviso esté en camino). Se pregunta antes de reemplazarla.
    try {
      if ((await sincronizarUna(abierta, proveedor)) === "ACTIVA") {
        throw new ErrorHttp(409, "YA_TIENE_PREMIUM", "Tu pago anterior se confirmó: ya tienes el plan Premium.");
      }
      const actualizada = await suscripcionPorId(abierta.id);
      if (actualizada) await caducar(actualizada, proveedor, "Reemplazada por una contratación nueva antes de pagarse.");
    } catch (error) {
      if (error instanceof ErrorHttp) throw error;
      console.error("[pagos] No se pudo resolver la contratación pendiente:", error instanceof Error ? error.message : error);
      throw pasarelaCaida();
    }
  }

  const id = randomUUID();
  let idClienteExterno = await clientePasarela(usuarioId, proveedor.nombre);
  let registro;
  try {
    if (!idClienteExterno) {
      idClienteExterno = await proveedor.crearCliente({ usuarioId, nombre: usuario.nombre, correo: usuario.correo });
      await guardarClientePasarela(usuarioId, proveedor.nombre, idClienteExterno);
    }
    registro = await proveedor.iniciarRegistro({ idClienteExterno, urlRetorno: urlRetorno(id) });
  } catch (error) {
    console.error("[pagos] No se pudo iniciar el registro en el proveedor:", error instanceof Error ? error.message : error);
    throw errorDeContratacion(error);
  }

  const creada = await crearPendiente({
    id,
    usuarioId,
    planId: premium.id,
    proveedor: proveedor.nombre,
    idClienteExterno,
    tokenRegistro: registro.tokenRegistro,
    caducaEn: new Date(Date.now() + MINUTOS_CADUCIDAD_PENDIENTE * MINUTO_MS),
    versionTerminosId: terminos.id,
    versionTerminos: terminos.version,
  });
  if (creada === "ya_abierta") {
    throw new ErrorHttp(409, "CONTRATACION_EN_CURSO", "Ya hay una contratación en curso para tu cuenta. Recarga «Mi plan».");
  }
  return { urlPago: registro.urlRedireccion };
}

// ─── Avisos del proveedor (endpoints públicos) ───────────────────────────

export type ResultadoRetorno = "confirmado" | "procesando" | "cancelado";

/**
 * El navegador vuelve del formulario de la tarjeta. La firma de la URL (que
 * ata el retorno a UNA suscripción) ya se validó en la ruta. El token debe
 * ser el que guardamos para esa suscripción, y el resultado se le pregunta
 * al proveedor.
 */
export async function procesarRetorno(suscripcionId: string, token: string): Promise<ResultadoRetorno> {
  const proveedor = obtenerProveedorPagos();
  if (!proveedor) return "procesando";
  const local = await suscripcionPorId(suscripcionId);
  if (!local || local.proveedor !== proveedor.nombre || local.tokenRegistroExterno !== token) return "procesando";
  if (local.estado === "ACTIVA") return "confirmado";
  if (local.estado !== "PENDIENTE") return "cancelado";
  try {
    const registro = await proveedor.resultadoRegistro(token);
    if (!registro.registrada) return "cancelado";
    return (await sincronizarUna(local, proveedor)) === "ACTIVA" ? "confirmado" : "procesando";
  } catch (error) {
    // La reconciliación lo completará: al prestador se le dice «procesando».
    console.error("[pagos] Falló el retorno del registro:", error instanceof Error ? error.message : error);
    return "procesando";
  }
}

/**
 * Aviso de pago de Flow (urlCallback del plan). La firma de la URL ya se
 * validó en la ruta, ANTES de leer el cuerpo. Aquí:
 * 1. Con el token se consulta el pago a Flow. Si Flow no lo reconoce: era
 *    inventado; se registra en el log y se avisa, sin tocar la base.
 * 2. Se busca entre las suscripciones de QUIEN PAGÓ (según Flow) la que
 *    contiene ese cobro, consultándolas también a Flow.
 * 3. Se sincroniza esa suscripción (monto contra nuestro precio,
 *    idempotencia por cobro). Si el cobro no es de ninguna suscripción
 *    suya: incidente.
 * Los errores transitorios con Flow se propagan (responde 500 y Flow puede
 * reintentar); de todos modos la reconciliación lo recoge.
 */
export async function procesarConfirmacion(token: string, ip: string | undefined): Promise<void> {
  const proveedor = obtenerProveedorPagos();
  if (!proveedor) return;

  const pago = await proveedor.consultarPago(token);
  if (!pago) {
    await alertarIntentoSospechoso("token_desconocido", ip);
    return;
  }

  const candidatas = pago.correoPagador ? await candidatasDelPagador(proveedor.nombre, pago.correoPagador, new Date()) : [];
  for (const candidata of candidatas) {
    if (!candidata.idSuscripcionExterna) continue;
    const externa = await proveedor.consultarSuscripcion(candidata.idSuscripcionExterna);
    if (externa.cobros.some((cobro) => cobro.ordenExterna === pago.ordenExterna)) {
      await sincronizar(candidata, externa, proveedor);
      return;
    }
    // Un cobro rechazado puede no traer orden en el importe: sincronizar
    // igual deja la suscripción en gracia si corresponde.
    if (pago.estado !== "PAGADO") await sincronizar(candidata, externa, proveedor);
  }
  if (pago.estado !== "PAGADO") return;

  const tipo = candidatas.length > 0 ? "SUSCRIPCION_AJENA" : "SUSCRIPCION_INEXISTENTE";
  const nuevo = await registrarIncidente({
    tipo,
    suscripcionId: candidatas[0]?.id ?? null,
    referenciaExterna: `orden:${proveedor.nombre}:${pago.ordenExterna}`,
    detalle:
      tipo === "SUSCRIPCION_AJENA"
        ? `El pago ${pago.ordenExterna} (${pago.monto} ${pago.moneda}) figura pagado por el titular de la suscripción ${candidatas[0]?.id ?? "?"}, pero no es un cobro de ella. No se activó nada.`
        : `El pago ${pago.ordenExterna} (${pago.monto} ${pago.moneda}) no corresponde a ninguna suscripción registrada. No se activó nada.`,
  });
  if (nuevo) {
    await alertarAdministradores(
      tipo === "SUSCRIPCION_AJENA" ? "Aviso de pago para una suscripción ajena" : "Aviso de pago para una suscripción inexistente",
      `Orden ${pago.ordenExterna} por ${pago.monto} ${pago.moneda}. No se activó ningún plan. Revisa el panel de pagos.`,
    );
  }
}

// ─── Cancelar (el prestador, desde «Mi plan») ────────────────────────────

/**
 * Detiene la renovación y MANTIENE el premium hasta la fecha pagada: pagó
 * el mes, le corresponde el mes. En gracia (el último cobro falló, no hay
 * mes pagado por delante) termina ahora. Una contratación pendiente se anula.
 */
export async function cancelarPorPrestador(usuarioId: string): Promise<{ mensaje: string; hasta: string | null }> {
  const proveedor = obtenerProveedorPagos();
  await cerrarVencidas({ usuarioId });
  const abierta = await suscripcionAbierta(usuarioId);
  if (!abierta) throw new ErrorHttp(409, "SIN_SUSCRIPCION", "No tienes una suscripción que cancelar.");
  if (abierta.origen === "MANUAL") {
    throw new ErrorHttp(409, "SUSCRIPCION_MANUAL", "Tu plan lo activó el equipo de LocalCL y no se renueva solo: no hay nada que cancelar.");
  }
  if (!proveedor || abierta.proveedor !== proveedor.nombre) throw pagoNoDisponible();
  if (abierta.renovacionCanceladaEn) {
    throw new ErrorHttp(409, "YA_CANCELADA", "Ya cancelaste la renovación. Mantienes el plan hasta la fecha indicada en «Mi plan».");
  }

  try {
    if (abierta.estado === "PENDIENTE") {
      await caducar(abierta, proveedor, "La persona anuló la contratación antes de pagarla.");
      return { mensaje: "Anulaste la contratación. No se te cobró nada.", hasta: null };
    }
    if (abierta.idSuscripcionExterna) {
      await proveedor.cancelarSuscripcion(abierta.idSuscripcionExterna, abierta.estado === "EN_GRACIA" ? "ahora" : "al_final_del_periodo");
    }
  } catch (error) {
    if (error instanceof ErrorProveedorPagos) {
      console.error("[pagos] No se pudo cancelar en el proveedor:", error.message);
      throw pasarelaCaida();
    }
    throw error;
  }

  const ahora = new Date();
  const enGracia = abierta.estado === "EN_GRACIA";
  // ACTIVA: hasta el fin de lo pagado (sin el margen de renovación).
  const hasta = enGracia ? ahora : abierta.pagadoHasta && abierta.pagadoHasta > ahora ? abierta.pagadoHasta : abierta.termino;
  await prisma.$transaction(async (tx) => {
    const datos = enGracia ? { estado: "CANCELADA" as const, termino: ahora, renovacionCanceladaEn: ahora } : { termino: hasta, renovacionCanceladaEn: ahora };
    if (!(await actualizarSiEsta(tx, abierta.id, [abierta.estado], datos))) {
      throw new ErrorHttp(409, "SUSCRIPCION_CAMBIO", "Tu suscripción cambió mientras la cancelabas. Recarga «Mi plan».");
    }
    await registrarEvento(tx, {
      suscripcionId: abierta.id,
      tipo: enGracia ? "CANCELACION" : "CANCELACION_RENOVACION",
      autorId: usuarioId,
      motivo: enGracia ? "La persona canceló durante la gracia: el plan termina ahora." : `La persona canceló la renovación. Mantiene el plan hasta ${hasta.toISOString()}.`,
    });
  });
  await enviarSinInterrumpir(correoCancelacionSuscripcion(abierta.usuario.correo, { plan: abierta.plan.nombre, hasta: enGracia ? null : hasta }));
  return {
    mensaje: enGracia ? "Cancelaste tu plan. Termina hoy." : "Cancelaste la renovación. Mantienes el plan hasta el final del período pagado.",
    hasta: enGracia ? null : hasta.toISOString(),
  };
}

// ─── Reconciliación (script programado) ──────────────────────────────────

export interface ResultadoReconciliacion {
  revisadas: number;
  activas: number;
  enGracia: number;
  caducadas: number;
  avisosVencimiento: number;
  errores: number;
}

/**
 * Consulta al proveedor el estado de cada suscripción no cerrada y
 * sincroniza lo que falte. Pensada para correr cada 6 horas: un aviso que
 * se perdió con la API dormida se aplica aquí. Idempotente (usa sincronizar)
 * y en lotes de 50 con cursor. Un error con una suscripción se cuenta y la
 * corrida sigue con las demás.
 */
export async function reconciliar(ahora: Date = new Date()): Promise<ResultadoReconciliacion> {
  const resultado: ResultadoReconciliacion = { revisadas: 0, activas: 0, enGracia: 0, caducadas: 0, avisosVencimiento: 0, errores: 0 };
  await cerrarVencidas("todas");

  const proveedor = obtenerProveedorPagos();
  if (proveedor) {
    let cursor: string | null = null;
    for (;;) {
      const lote = await loteSincronizable(proveedor.nombre, ahora, cursor, TAMANO_LOTE);
      if (lote.length === 0) break;
      cursor = lote.at(-1)?.id ?? null;
      for (const suscripcion of lote) {
        resultado.revisadas += 1;
        try {
          const estado = await sincronizarUna(suscripcion, proveedor);
          if (estado === "ACTIVA") resultado.activas += 1;
          if (estado === "EN_GRACIA") resultado.enGracia += 1;
          if (estado === "PENDIENTE" && suscripcion.caducaEn && suscripcion.caducaEn <= ahora) {
            const actual = await suscripcionPorId(suscripcion.id);
            if (actual && (await caducar(actual, proveedor, "No se confirmó el pago en el plazo: la contratación caducó."))) resultado.caducadas += 1;
          }
        } catch (error) {
          resultado.errores += 1;
          console.error(`[pagos] No se pudo reconciliar la suscripción ${suscripcion.id}:`, error instanceof Error ? error.message : error);
        }
      }
      if (lote.length < TAMANO_LOTE) break;
    }
    // Lo que la sincronización acaba de cerrar o abrir queda al día.
    await cerrarVencidas("todas");
  }

  // Aviso previo al vencimiento de lo que NO se renueva. Se marca antes de
  // enviar: dos corridas a la vez no envían dos avisos.
  for (const suscripcion of await porVencerSinRenovacion(new Date(ahora.getTime() + DIAS_AVISO_VENCIMIENTO * DIA_MS))) {
    if (await marcarAvisoVencimiento(suscripcion.id)) {
      await enviarSinInterrumpir(correoVencimientoProximo(suscripcion.usuario.correo, { plan: suscripcion.plan.nombre, termino: suscripcion.termino }));
      resultado.avisosVencimiento += 1;
    }
  }
  return resultado;
}

// ─── Panel de administración ─────────────────────────────────────────────

export async function panelPagos() {
  const [pagos, incidentes] = await Promise.all([pagosRecientes(100), incidentesRecientes(100)]);
  return {
    pagos: pagos.map((pago) => ({
      id: pago.id,
      proveedor: pago.proveedor,
      idCobroExterno: pago.idCobroExterno,
      ordenExterna: pago.ordenExterna,
      monto: pago.monto,
      moneda: pago.moneda,
      estado: pago.estado,
      periodoInicio: pago.periodoInicio?.toISOString() ?? null,
      periodoTermino: pago.periodoTermino?.toISOString() ?? null,
      registradoEn: pago.creadoEn.toISOString(),
      suscripcion: { id: pago.suscripcion.id, estado: pago.suscripcion.estado },
      prestador: { nombre: pago.suscripcion.usuario.nombre, correo: pago.suscripcion.usuario.correo },
    })),
    incidentes: incidentes.map((incidente) => ({
      id: incidente.id,
      tipo: incidente.tipo,
      referenciaExterna: incidente.referenciaExterna,
      detalle: incidente.detalle,
      suscripcionId: incidente.suscripcionId,
      registradoEn: incidente.creadoEn.toISOString(),
    })),
  };
}
