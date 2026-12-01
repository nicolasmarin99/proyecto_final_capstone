import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../env.js";

/*
  LA FIRMA DE LAS URL DE AVISO.

  Flow no firma sus avisos: hace un POST con un único campo, `token`, a la
  URL que le registramos. Por eso la firma va en ESA URL: la armamos
  nosotros con un HMAC-SHA256 de su propósito («confirmacion», o «retorno:»
  más el id de la suscripción) usando PAGOS_SECRETO_URL, y solo nosotros y
  Flow la conocemos. Un aviso inventado no la trae, o trae otra.

  - Se valida ANTES de leer el cuerpo (pagos.routes.ts pone este control
    antes del parser del formulario).
  - Se compara en tiempo constante (timingSafeEqual): una comparación normal
    termina en el primer carácter distinto, y medir esos tiempos permitiría
    adivinar la firma de a un carácter.
  - Es la PRIMERA capa. La segunda, la que decide, es que nada del aviso se
    cree: con el token se le pregunta a Flow por una llamada firmada con
    nuestras credenciales, y solo vale lo que Flow responde.

  Sin PAGOS_SECRETO_URL (proveedor simulado o apagado) la clave es aleatoria
  por proceso: las URL firmadas sirven mientras viva la API, que es lo que
  necesitan las pruebas y el desarrollo.
*/

const clave: Buffer =
  env.PAGOS_SECRETO_URL.length >= 32
    ? createHmac("sha256", env.PAGOS_SECRETO_URL).update("localcl:pagos:url:v1").digest()
    : randomBytes(32);

export type PropositoFirma = "confirmacion" | `retorno:${string}`;

export function firmaDe(proposito: PropositoFirma): string {
  return createHmac("sha256", clave).update(proposito, "utf8").digest("base64url");
}

/** ¿La firma recibida es la de ese propósito? Cualquier cosa que no sea un texto es inválida. */
export function firmaValida(proposito: PropositoFirma, recibida: unknown): boolean {
  if (typeof recibida !== "string" || recibida.length === 0 || recibida.length > 128) return false;
  const esperada = Buffer.from(firmaDe(proposito), "utf8");
  const dada = Buffer.from(recibida, "utf8");
  // timingSafeEqual exige el mismo largo; el largo de la esperada es fijo y
  // público (43 caracteres), así que compararlo antes no filtra nada.
  return dada.length === esperada.length && timingSafeEqual(dada, esperada);
}

function base(): string {
  const configurada = env.PAGOS_URL_PUBLICA_API.replace(/\/+$/, "");
  return configurada || `http://localhost:${env.PORT}`;
}

/** La URL que se registra en Flow como urlCallback del plan premium. */
export function urlConfirmacion(): string {
  return `${base()}/pagos/notificaciones/confirmacion?firma=${firmaDe("confirmacion")}`;
}

/** Adónde vuelve el navegador después de registrar la tarjeta: ligada a UNA suscripción. */
export function urlRetorno(suscripcionId: string): string {
  const parametros = new URLSearchParams({ s: suscripcionId, firma: firmaDe(`retorno:${suscripcionId}`) });
  return `${base()}/pagos/notificaciones/retorno?${parametros.toString()}`;
}
