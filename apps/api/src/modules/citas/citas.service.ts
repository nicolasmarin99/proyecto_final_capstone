import { DURACION_SUPUESTA_CHOQUE, instanteDesdeHoraChile, nombreDePila, partesHoraChile, textoCitaChile } from "@localcl/shared";
import { ErrorHttp } from "../../shared/errores.js";
import { enviarSinInterrumpir } from "../correo/index.js";
import {
  correoCitaCancelada,
  correoCitaConfirmada,
  correoCitaPropuesta,
  correoCitaRechazada,
  correoRecordatorioCita,
  type DatosCorreoCita,
} from "../correo/correo.plantillas.js";
import { esServicioVisible } from "../servicios/servicios.visibilidad.js";
import {
  buscarCita,
  buscarServicio,
  buscarUsuario,
  cambiarSiEstado,
  cerrarVencidas,
  choquesDe,
  citasDeUsuario,
  contactosDelPrestador,
  crearCita,
  paraRecordar,
  perfilDe,
  propuestaAbierta,
  reservarRecordatorio,
  tieneContacto,
  type FilaCita,
} from "./citas.repository.js";
import type { DatosProponerCita } from "./citas.schema.js";

/*
  AGENDA. La gente se pone de acuerdo por WhatsApp; aquí queda registrado el
  resultado. No hay negociación de fechas ni nada parecido a un chat:

  - Cualquiera de las dos partes PROPONE la fecha que ya acordaron. Quien
    propone queda aceptando: nunca confirma su propia propuesta.
  - La otra parte CONFIRMA o RECHAZA (motivo opcional). Rechazada, la cita se
    cierra: si quieren otra fecha, la acuerdan por WhatsApp y se propone de
    nuevo. Un solo ciclo: a lo más una propuesta abierta por pareja.
  - Una CONFIRMADA la cancela cualquiera de los dos, con motivo, y es definitivo.
  - REALIZADA y VENCIDA se fijan al consultar (cerrarVencidas), sin cron.

  Solo las dos partes ven y tocan una cita: cualquier otra cuenta recibe 403.
  Los correos usan enviarSinInterrumpir: si fallan, la operación se completa
  igual y el fallo queda en el log.
*/

type Parte = "CLIENTE" | "PRESTADOR";

function citaNoEncontrada(): ErrorHttp {
  return new ErrorHttp(404, "CITA_NO_ENCONTRADA", "Esa cita no existe.");
}

function citaAjena(): ErrorHttp {
  return new ErrorHttp(403, "CITA_AJENA", "Esta cita no es tuya.");
}

/** Qué parte de la cita es ese usuario, o null si es un tercero. */
function parteDe(cita: FilaCita, usuarioId: string): Parte | null {
  if (cita.clienteId === usuarioId) return "CLIENTE";
  if (cita.prestador.usuarioId === usuarioId) return "PRESTADOR";
  return null;
}

/**
 * Cómo se llama la otra parte para quien mira: el prestador, con su nombre
 * público; el cliente, solo con su nombre de pila (lo mismo que se publica de
 * él en una valoración).
 */
function nombreDeLaOtraParte(cita: FilaCita, miParte: Parte): string {
  return miParte === "CLIENTE" ? cita.prestador.usuario.nombre : nombreDePila(cita.cliente.nombre);
}

/** Fin estimado para detectar choques: sin duración, se supone una hora. */
function finEstimado(cita: { inicio: Date; duracionMinutos: number | null }): Date {
  return new Date(cita.inicio.getTime() + (cita.duracionMinutos ?? DURACION_SUPUESTA_CHOQUE) * 60 * 1000);
}

/** Lo que ve una de las partes de su cita. */
function vista(cita: FilaCita, miParte: Parte) {
  const propuestaPorMi = cita.propuestaPor === miParte;
  return {
    id: cita.id,
    /** El instante en UTC (ISO); la web lo muestra en hora de Chile. */
    inicio: cita.inicio.toISOString(),
    duracionMinutos: cita.duracionMinutos,
    estado: cita.estado,
    nota: cita.nota,
    miParte,
    propuestaPorMi,
    puedoResponder: cita.estado === "PROPUESTA" && !propuestaPorMi,
    puedoCancelar: cita.estado === "CONFIRMADA",
    otraParte: { nombre: nombreDeLaOtraParte(cita, miParte) },
    servicio: { id: cita.servicio.id, titulo: cita.servicio.titulo },
    respondidaEn: cita.respondidaEn?.toISOString() ?? null,
    motivoRechazo: cita.motivoRechazo,
    cancelacion:
      cita.estado === "CANCELADA" && cita.canceladaEn && cita.motivoCancelacion
        ? { porMi: cita.canceladaPor === miParte, en: cita.canceladaEn.toISOString(), motivo: cita.motivoCancelacion }
        : null,
    creadaEn: cita.creadoEn.toISOString(),
  };
}

export type VistaCita = ReturnType<typeof vista>;

/** Varias citas, cada una vista desde la parte que ese usuario es en ella. */
function vistasPara(citas: FilaCita[], usuarioId: string): VistaCita[] {
  return citas.flatMap((cita) => {
    const parte = parteDe(cita, usuarioId);
    return parte ? [vista(cita, parte)] : [];
  });
}

/** Lo que va en un correo para quien lo recibe (la otra parte de quien actuó). */
function datosCorreo(cita: FilaCita, destinatario: Parte): DatosCorreoCita {
  return {
    citaId: cita.id,
    otraParte: nombreDeLaOtraParte(cita, destinatario),
    servicio: cita.servicio.titulo,
    cuando: textoCitaChile(cita.inicio),
  };
}

/** El correo de esa parte, si su cuenta sigue activa. */
function correoDe(cita: FilaCita, parte: Parte): string | null {
  const cuenta = parte === "CLIENTE" ? cita.cliente : cita.prestador.usuario;
  return cuenta.activo ? cuenta.correo : null;
}

const otra = (parte: Parte): Parte => (parte === "CLIENTE" ? "PRESTADOR" : "CLIENTE");

/** La cita, si existe (404) y si quien pide es una de las partes (403). Antes, cierra la vencida. */
async function citaPropia(usuarioId: string, citaId: string) {
  await cerrarVencidas({ citaId });
  const cita = await buscarCita(citaId);
  if (!cita) throw citaNoEncontrada();
  const miParte = parteDe(cita, usuarioId);
  if (!miParte) throw citaAjena();
  return { cita, miParte };
}

/**
 * Registra la fecha que ya acordaron. Quién propone sale de la sesión:
 * - el dueño del servicio propone como PRESTADOR, y dice con qué cliente;
 * - cualquier otra cuenta propone como CLIENTE, siempre para sí misma.
 * Exige un contacto registrado entre ese cliente y ese prestador.
 */
export async function proponer(usuarioId: string, datos: DatosProponerCita) {
  const servicio = await buscarServicio(datos.servicioId);
  if (!servicio || !(await esServicioVisible(servicio.id))) {
    throw new ErrorHttp(404, "SERVICIO_NO_ENCONTRADO", "Ese servicio no existe o no está publicado.");
  }

  const propone: Parte = servicio.prestador.usuarioId === usuarioId ? "PRESTADOR" : "CLIENTE";
  let clienteId = usuarioId;
  if (propone === "PRESTADOR") {
    if (!datos.clienteId) {
      throw new ErrorHttp(400, "DATOS_INVALIDOS", "Los datos enviados no son válidos.", [{ campo: "clienteId", mensaje: "Indica con quién es la cita." }]);
    }
    if (datos.clienteId === usuarioId) {
      throw new ErrorHttp(403, "AUTOAGENDA", "No puedes agendar una cita contigo mismo.");
    }
    const cliente = await buscarUsuario(datos.clienteId);
    if (!cliente?.activo) throw new ErrorHttp(404, "CLIENTE_NO_ENCONTRADO", "Esa persona no existe o ya no tiene cuenta activa.");
    clienteId = cliente.id;
  }

  if (!(await tieneContacto(clienteId, servicio.prestadorId))) {
    throw new ErrorHttp(
      403,
      "SIN_CONTACTO",
      propone === "CLIENTE"
        ? "Solo puedes registrar citas con prestadores que contactaste desde LocalCL."
        : "Solo puedes registrar citas con personas que te contactaron desde LocalCL.",
    );
  }

  await cerrarVencidas({ usuarioId });
  const resultado = await crearCita({
    clienteId,
    prestadorId: servicio.prestadorId,
    servicioId: servicio.id,
    inicio: datos.inicio,
    duracionMinutos: datos.duracionMinutos,
    nota: datos.nota,
    propuestaPor: propone,
  });
  if (resultado.resultado === "propuesta_abierta") {
    throw new ErrorHttp(
      409,
      "PROPUESTA_ABIERTA",
      "Ya hay una cita con esta persona esperando respuesta. Espera a que la confirme o la rechace antes de registrar otra.",
    );
  }

  const { cita } = resultado;
  const destinatario = otra(propone);
  const para = correoDe(cita, destinatario);
  if (para) await enviarSinInterrumpir(correoCitaPropuesta(para, datosCorreo(cita, destinatario)));
  return vista(cita, propone);
}

/** Las citas de quien consulta, con las vencidas ya cerradas. */
export async function agenda(usuarioId: string) {
  await cerrarVencidas({ usuarioId });
  const citas = await citasDeUsuario(usuarioId);
  return { citas: vistasPara(citas, usuarioId) };
}

/**
 * Una cita. Si quien consulta puede confirmarla, trae también sus otras
 * citas CONFIRMADAS que se superponen: la web las muestra ANTES de confirmar.
 * Es un aviso, no un bloqueo.
 */
export async function detalle(usuarioId: string, citaId: string) {
  const { cita, miParte } = await citaPropia(usuarioId, citaId);
  const propia = vista(cita, miParte);
  const choques = propia.puedoResponder ? await choquesDe(usuarioId, cita.id, cita.inicio, finEstimado(cita)) : [];
  return { cita: propia, choques: vistasPara(choques, usuarioId) };
}

function noEsperaRespuesta(): ErrorHttp {
  return new ErrorHttp(409, "CITA_SIN_RESPUESTA_PENDIENTE", "Esta cita ya no espera respuesta.");
}

/** La otra parte confirma. Si choca con otra cita suya, igual se confirma: el aviso se dio antes. */
export async function confirmar(usuarioId: string, citaId: string) {
  const { cita, miParte } = await citaPropia(usuarioId, citaId);
  if (cita.estado !== "PROPUESTA") throw noEsperaRespuesta();
  if (cita.propuestaPor === miParte) {
    throw new ErrorHttp(403, "PROPUESTA_PROPIA", "No puedes confirmar una cita que registraste tú: la confirma la otra persona.");
  }
  if (!(await cambiarSiEstado(cita.id, "PROPUESTA", { estado: "CONFIRMADA", respondidaEn: new Date() }, { soloSiNoEmpezo: true }))) {
    throw noEsperaRespuesta();
  }

  const actualizada = await buscarCita(cita.id);
  if (!actualizada) throw citaNoEncontrada();
  const choques = await choquesDe(usuarioId, actualizada.id, actualizada.inicio, finEstimado(actualizada));
  const para = correoDe(actualizada, actualizada.propuestaPor);
  if (para) await enviarSinInterrumpir(correoCitaConfirmada(para, datosCorreo(actualizada, actualizada.propuestaPor)));
  return { cita: vista(actualizada, miParte), choques: vistasPara(choques, usuarioId) };
}

/** La otra parte rechaza: la cita se cierra. No hay contrapropuesta. */
export async function rechazar(usuarioId: string, citaId: string, motivo: string | null) {
  const { cita, miParte } = await citaPropia(usuarioId, citaId);
  if (cita.estado !== "PROPUESTA") throw noEsperaRespuesta();
  if (cita.propuestaPor === miParte) {
    throw new ErrorHttp(403, "PROPUESTA_PROPIA", "No puedes rechazar una cita que registraste tú: la responde la otra persona.");
  }
  if (!(await cambiarSiEstado(cita.id, "PROPUESTA", { estado: "RECHAZADA", respondidaEn: new Date(), motivoRechazo: motivo }))) {
    throw noEsperaRespuesta();
  }

  const actualizada = await buscarCita(cita.id);
  if (!actualizada) throw citaNoEncontrada();
  const para = correoDe(actualizada, actualizada.propuestaPor);
  if (para) await enviarSinInterrumpir(correoCitaRechazada(para, datosCorreo(actualizada, actualizada.propuestaPor), motivo));
  return { cita: vista(actualizada, miParte) };
}

/** Cualquiera de las dos partes cancela una CONFIRMADA, con motivo. Es definitivo. */
export async function cancelar(usuarioId: string, citaId: string, motivo: string) {
  const { cita, miParte } = await citaPropia(usuarioId, citaId);
  if (cita.estado !== "CONFIRMADA") {
    throw new ErrorHttp(409, "CITA_NO_CANCELABLE", "Solo se puede cancelar una cita confirmada que todavía no ocurre.");
  }
  if (!(await cambiarSiEstado(cita.id, "CONFIRMADA", { estado: "CANCELADA", canceladaPor: miParte, canceladaEn: new Date(), motivoCancelacion: motivo }))) {
    throw new ErrorHttp(409, "CITA_NO_CANCELABLE", "Solo se puede cancelar una cita confirmada que todavía no ocurre.");
  }

  const actualizada = await buscarCita(cita.id);
  if (!actualizada) throw citaNoEncontrada();
  const destinatario = otra(miParte);
  const para = correoDe(actualizada, destinatario);
  if (para) await enviarSinInterrumpir(correoCitaCancelada(para, datosCorreo(actualizada, destinatario), motivo));
  return { cita: vista(actualizada, miParte) };
}

/**
 * Para la página de un servicio: ¿puede quien mira proponer una cita? Solo
 * un cliente con contacto con ese prestador; el dueño propone desde su agenda.
 */
export async function estadoEnServicio(usuarioId: string, servicioId: string) {
  const servicio = await buscarServicio(servicioId);
  if (!servicio || !(await esServicioVisible(servicio.id))) {
    throw new ErrorHttp(404, "SERVICIO_NO_ENCONTRADO", "Ese servicio no existe o no está publicado.");
  }
  if (servicio.prestador.usuarioId === usuarioId) return { puedeProponer: false, motivo: "PROPIO" as const, propuestaAbierta: null };
  if (!(await tieneContacto(usuarioId, servicio.prestadorId))) return { puedeProponer: false, motivo: "SIN_CONTACTO" as const, propuestaAbierta: null };

  await cerrarVencidas({ usuarioId });
  const abierta = await propuestaAbierta(usuarioId, servicio.prestadorId);
  return {
    puedeProponer: abierta === null,
    motivo: abierta ? ("PROPUESTA_ABIERTA" as const) : null,
    propuestaAbierta: abierta ? vista(abierta, "CLIENTE") : null,
  };
}

/**
 * La «ficha de contactos» del prestador: quienes lo contactaron, para
 * proponerles una cita. De cada uno, solo el nombre de pila y el servicio
 * por el que escribió: nunca su correo ni su teléfono.
 */
export async function contactosParaAgendar(usuarioId: string) {
  const perfil = await perfilDe(usuarioId);
  if (!perfil) throw new ErrorHttp(409, "PERFIL_REQUERIDO", "Completa tu perfil de prestador para agendar citas.");
  const vistos = new Set<string>();
  const contactos = [];
  for (const contacto of await contactosDelPrestador(perfil.id)) {
    // Uno por persona (el más reciente), y nunca uno mismo ni una cuenta inactiva.
    if (vistos.has(contacto.cliente.id) || contacto.cliente.id === usuarioId || !contacto.cliente.activo) continue;
    vistos.add(contacto.cliente.id);
    contactos.push({
      clienteId: contacto.cliente.id,
      nombre: nombreDePila(contacto.cliente.nombre),
      servicio: contacto.servicio ? { id: contacto.servicio.id, titulo: contacto.servicio.titulo } : null,
      contactadoEn: contacto.creadoEn.toISOString(),
    });
  }
  return { contactos };
}

/** «AAAA-MM-DD» + n días. */
function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split("-").map(Number);
  return new Date(Date.UTC(anio ?? 0, (mes ?? 1) - 1, (dia ?? 1) + dias)).toISOString().slice(0, 10);
}

/** El primer instante de ese día en Chile. Si las 00:00 no existen (cambio de horario), son las 01:00. */
function inicioDelDiaChile(fecha: string): Date {
  for (const hora of ["00:00", "01:00"]) {
    const resultado = instanteDesdeHoraChile(fecha, hora);
    if ("instante" in resultado) return resultado.instante;
  }
  throw new Error(`No se pudo calcular el inicio del día ${fecha} en Chile.`);
}

/**
 * Recordatorio a las dos partes de cada cita CONFIRMADA de MAÑANA (en hora
 * de Chile). Lo corre una vez al día scripts/recordarCitas.ts. Idempotente:
 * cada cita se reserva antes de enviar, así que repetir la corrida, o dos
 * corridas a la vez, no envían dos veces.
 */
export async function enviarRecordatorios(ahora: Date = new Date()) {
  await cerrarVencidas("todas");
  const manana = sumarDias(partesHoraChile(ahora).fecha, 1);
  const citas = await paraRecordar(inicioDelDiaChile(manana), inicioDelDiaChile(sumarDias(manana, 1)));
  let enviados = 0;
  for (const cita of citas) {
    if (!(await reservarRecordatorio(cita.id))) continue;
    for (const parte of ["CLIENTE", "PRESTADOR"] as const) {
      const para = correoDe(cita, parte);
      if (!para) continue;
      await enviarSinInterrumpir(correoRecordatorioCita(para, datosCorreo(cita, parte)));
      enviados += 1;
    }
  }
  return { citas: citas.length, correos: enviados };
}
