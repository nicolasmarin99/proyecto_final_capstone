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
