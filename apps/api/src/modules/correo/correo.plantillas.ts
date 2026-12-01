import { env } from "../../env.js";
import type { CorreoSaliente } from "./correo.tipos.js";

/**
 * Plantillas de texto plano.
 *
 * Sin HTML por ahora: el texto plano llega igual en todos los clientes, no
 * arrastra imágenes remotas que delaten cuándo se abrió el correo, y es
 * bastante más difícil que termine marcado como spam.
 *
 * Ningún cuerpo lleva contraseñas ni datos personales más allá de lo
 * imprescindible. Los enlaces sí son credenciales de un solo uso, y por eso
 * duran poco y se invalidan al usarse; nunca deben registrarse en los logs.
 */

const FIRMA = "\n\nEquipo LocalCL\nEste es un correo automático, no respondas a esta dirección.";

function enlace(ruta: string, token: string): string {
  return `${env.URL_WEB}${ruta}?token=${encodeURIComponent(token)}`;
}

export function correoVerificacion(para: string, token: string): CorreoSaliente {
  return {
    para,
    asunto: "Confirma tu correo en LocalCL",
    cuerpo:
      "Te damos la bienvenida a LocalCL.\n\n" +
      "Para activar tu cuenta, abre este enlace:\n\n" +
      `${enlace("/verificar-correo", token)}\n\n` +
      "El enlace sirve una sola vez y vence en 24 horas.\n\n" +
      "Si no creaste esta cuenta, ignora este mensaje y no pasará nada." +
      FIRMA,
  };
}

/**
 * Se envía cuando alguien intenta registrarse con un correo que ya tiene
 * cuenta. Va a la dirección que ya existe, nunca a quien hizo el intento: si
 * la respuesta HTTP fuera distinta, el formulario de registro serviría para
 * averiguar quién está registrado.
 */
export function correoIntentoDeRegistro(para: string): CorreoSaliente {
  return {
    para,
    asunto: "Alguien intentó registrarse con tu correo en LocalCL",
    cuerpo:
      "Recibimos un intento de crear una cuenta en LocalCL con esta dirección, " +
      "que ya está registrada.\n\n" +
      "No hicimos ningún cambio y tu cuenta sigue igual.\n\n" +
      "Si fuiste tú, puedes iniciar sesión directamente:\n\n" +
      `${env.URL_WEB}/iniciar-sesion\n\n` +
      "Si querías ofrecer tus servicios, no necesitas otra cuenta: inicia sesión y, " +
      "en tu perfil, elige «Quiero ofrecer mis servicios». Tu cuenta pasa a ser de " +
      "prestador y conserva todo lo que ya tenías.\n\n" +
      "Si no reconoces el intento y te preocupa, cambia tu contraseña." +
      FIRMA,
  };
}

export function correoRecuperacion(para: string, token: string): CorreoSaliente {
  return {
    para,
    asunto: "Recupera el acceso a tu cuenta de LocalCL",
    cuerpo:
      "Pediste recuperar el acceso a tu cuenta de LocalCL.\n\n" +
      "Abre este enlace para elegir una contraseña nueva:\n\n" +
      `${enlace("/restablecer-contrasena", token)}\n\n` +
      "El enlace sirve una sola vez y vence en 30 minutos.\n\n" +
      "Si no pediste esto, ignora el mensaje: tu contraseña no cambió y nadie " +
      "puede entrar con este correo." +
      FIRMA,
  };
}

/**
 * Aviso posterior al cambio. Es la única señal que recibe la persona si a
 * alguien más le cambian la contraseña, así que se envía siempre, tanto en el
 * restablecimiento por enlace como en el cambio con sesión iniciada.
 */
export function correoContrasenaCambiada(para: string): CorreoSaliente {
  return {
    para,
    asunto: "Tu contraseña de LocalCL cambió",
    cuerpo:
      "La contraseña de tu cuenta de LocalCL acaba de cambiar.\n\n" +
      "Por seguridad cerramos las demás sesiones abiertas.\n\n" +
      "Si no fuiste tú, recupera el acceso de inmediato:\n\n" +
      `${env.URL_WEB}/recuperar-cuenta` +
      FIRMA,
  };
}

// ─── Agenda ──────────────────────────────────────────────────────────────
//
// Los correos de la agenda no llevan tokens: el enlace abre la cita en la
// cuenta de quien la recibe, y para verla hay que iniciar sesión. Del otro
// solo va el nombre con que lo conoce en LocalCL (el del prestador, o el de
// pila del cliente): nunca su correo ni su teléfono.

/** Los datos de una cita que van en un correo, ya en hora de Chile. */
export interface DatosCorreoCita {
  citaId: string;
  /** Quien hizo la acción, como lo ve el destinatario. */
  otraParte: string;
  servicio: string;
  /** «martes, 15 de junio de 2027, 10:30» (textoCitaChile). */
  cuando: string;
}

function enlaceCita(citaId: string): string {
  return `${env.URL_WEB}/agenda?cita=${encodeURIComponent(citaId)}`;
}

export function correoCitaPropuesta(para: string, cita: DatosCorreoCita): CorreoSaliente {
  return {
    para,
    asunto: `${cita.otraParte} registró una cita contigo en LocalCL`,
    cuerpo:
      `${cita.otraParte} registró en LocalCL la cita que acordaron:\n\n` +
      `Servicio: ${cita.servicio}\n` +
      `Fecha y hora: ${cita.cuando} (hora de Chile)\n\n` +
      "Confírmala o recházala desde tu agenda:\n\n" +
      `${enlaceCita(cita.citaId)}\n\n` +
      "Si la fecha no es la que acordaron, recházala y pónganse de acuerdo de nuevo por WhatsApp." +
      FIRMA,
  };
}

export function correoCitaConfirmada(para: string, cita: DatosCorreoCita): CorreoSaliente {
  return {
    para,
    asunto: `${cita.otraParte} confirmó la cita del ${cita.cuando}`,
    cuerpo:
      `${cita.otraParte} confirmó la cita:\n\n` +
      `Servicio: ${cita.servicio}\n` +
      `Fecha y hora: ${cita.cuando} (hora de Chile)\n\n` +
      `Puedes verla en tu agenda:\n\n${enlaceCita(cita.citaId)}` +
      FIRMA,
  };
}

export function correoCitaRechazada(para: string, cita: DatosCorreoCita, motivo: string | null): CorreoSaliente {
  return {
    para,
    asunto: `${cita.otraParte} rechazó la cita del ${cita.cuando}`,
    cuerpo:
      `${cita.otraParte} rechazó la cita que registraste:\n\n` +
      `Servicio: ${cita.servicio}\n` +
      `Fecha y hora: ${cita.cuando} (hora de Chile)\n` +
      (motivo ? `Motivo: ${motivo}\n` : "") +
      "\nSi todavía quieren hacer el trabajo, acuerden otra fecha por WhatsApp y vuelve a registrarla en LocalCL:\n\n" +
      enlaceCita(cita.citaId) +
      FIRMA,
  };
}

export function correoCitaCancelada(para: string, cita: DatosCorreoCita, motivo: string): CorreoSaliente {
  return {
    para,
    asunto: `${cita.otraParte} canceló la cita del ${cita.cuando}`,
    cuerpo:
      `${cita.otraParte} canceló la cita:\n\n` +
      `Servicio: ${cita.servicio}\n` +
      `Fecha y hora: ${cita.cuando} (hora de Chile)\n` +
      `Motivo: ${motivo}\n\n` +
      `La cancelación es definitiva. Puedes verla en tu agenda:\n\n${enlaceCita(cita.citaId)}` +
      FIRMA,
  };
}

export function correoRecordatorioCita(para: string, cita: DatosCorreoCita): CorreoSaliente {
  return {
    para,
    asunto: `Recordatorio: mañana tienes una cita con ${cita.otraParte}`,
    cuerpo:
      `Te recordamos la cita de mañana con ${cita.otraParte}:\n\n` +
      `Servicio: ${cita.servicio}\n` +
      `Fecha y hora: ${cita.cuando} (hora de Chile)\n\n` +
      "Si no podrás asistir, cancélala desde tu agenda para que la otra persona lo sepa:\n\n" +
      enlaceCita(cita.citaId) +
      FIRMA,
  };
}

// ─── Plan premium y pagos ────────────────────────────────────────────────
// Ningún correo lleva datos de la tarjeta: nuestra API no los conoce.

const fechaLarga = new Intl.DateTimeFormat("es-CL", { dateStyle: "long", timeZone: "America/Santiago" });
const pesos = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
const ENLACE_MI_PLAN = () => `${env.URL_WEB}/mi/plan`;

export interface DatosCorreoPago {
  plan: string;
  monto: number;
  periodoInicio: Date | null;
  periodoTermino: Date | null;
  /** Número de orden del pago en Flow, para reclamos. */
  orden: string | null;
  renovacion: boolean;
}

export function correoPagoConfirmado(para: string, pago: DatosCorreoPago): CorreoSaliente {
  const periodo =
    pago.periodoInicio && pago.periodoTermino ? `Período: del ${fechaLarga.format(pago.periodoInicio)} al ${fechaLarga.format(pago.periodoTermino)}\n` : "";
  return {
    para,
    asunto: pago.renovacion ? `Renovamos tu plan ${pago.plan} en LocalCL` : `Tu plan ${pago.plan} en LocalCL está activo`,
    cuerpo:
      (pago.renovacion ? `Recibimos el pago de la renovación de tu plan ${pago.plan}.\n\n` : `Recibimos tu pago y tu plan ${pago.plan} ya está activo.\n\n`) +
      `Plan: ${pago.plan}\n` +
      `Monto pagado: ${pesos.format(pago.monto)}\n` +
      periodo +
      (pago.orden ? `N.º de orden en Flow: ${pago.orden}\n` : "") +
      "\nEl cobro lo procesó Flow. LocalCL no recibe ni guarda los datos de tu tarjeta.\n\n" +
      "El plan se renueva solo cada mes. Puedes cancelar cuando quieras desde «Mi plan»; " +
      "si cancelas, mantienes el plan hasta el final del período que ya pagaste:\n\n" +
      ENLACE_MI_PLAN() +
      FIRMA,
  };
}

export function correoCobroFallido(para: string, datos: { plan: string; graciaHasta: Date }): CorreoSaliente {
  return {
    para,
    asunto: `No pudimos cobrar la renovación de tu plan ${datos.plan}`,
    cuerpo:
      `Flow intentó cobrar la renovación de tu plan ${datos.plan} y el cargo no se pudo hacer ` +
      "(por ejemplo, porque la tarjeta venció o no tenía cupo).\n\n" +
      `No te quitamos el plan: lo mantienes hasta el ${fechaLarga.format(datos.graciaHasta)} mientras Flow reintenta el cobro.\n\n` +
      "Si cambiaste de tarjeta, cancela y vuelve a contratar desde «Mi plan» para registrar la nueva:\n\n" +
      ENLACE_MI_PLAN() +
      "\n\nSi el cobro no se logra en ese plazo, tu cuenta pasa al plan gratuito. Tus servicios siguen publicados." +
      FIRMA,
  };
}

export function correoVencimientoProximo(para: string, datos: { plan: string; termino: Date }): CorreoSaliente {
  return {
    para,
    asunto: `Tu plan ${datos.plan} termina el ${fechaLarga.format(datos.termino)}`,
    cuerpo:
      `Tu plan ${datos.plan} termina el ${fechaLarga.format(datos.termino)} y no se renovará.\n\n` +
      "Después pasas al plan gratuito: tus servicios siguen publicados y visibles, pero dejas de aparecer " +
      "en la franja de destacados y no podrás publicar servicios nuevos por sobre el límite del plan gratuito.\n\n" +
      `Si quieres seguir con el plan, puedes contratarlo desde «Mi plan»:\n\n${ENLACE_MI_PLAN()}` +
      FIRMA,
  };
}

export function correoCancelacionSuscripcion(para: string, datos: { plan: string; hasta: Date | null }): CorreoSaliente {
  return {
    para,
    asunto: `Cancelaste tu plan ${datos.plan} en LocalCL`,
    cuerpo:
      "Recibimos la cancelación de tu plan. No se te hará ningún cobro más.\n\n" +
      (datos.hasta
        ? `Mantienes el plan ${datos.plan} hasta el ${fechaLarga.format(datos.hasta)}, que es el final del período que ya pagaste. `
        : `Tu plan ${datos.plan} terminó hoy. `) +
      "Después pasas al plan gratuito: tus servicios siguen publicados y visibles.\n\n" +
      `Puedes volver a contratar cuando quieras desde «Mi plan»:\n\n${ENLACE_MI_PLAN()}` +
      FIRMA,
  };
}

/** Alerta interna para los administradores. Sin datos de tarjeta (no los tenemos) ni secretos. */
export function correoAlertaPagos(para: string, datos: { asunto: string; detalle: string }): CorreoSaliente {
  return {
    para,
    asunto: `[LocalCL · pagos] ${datos.asunto}`,
    cuerpo:
      `${datos.detalle}\n\n` +
      "Revisa el panel de administración (Pagos e incidentes) y el log de la API.\n\n" +
      `${env.URL_WEB}/admin` +
      FIRMA,
  };
}
