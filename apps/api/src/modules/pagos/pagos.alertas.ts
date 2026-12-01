import { enviarSinInterrumpir } from "../correo/index.js";
import { correoAlertaPagos } from "../correo/correo.plantillas.js";
import { correosAdministradores } from "./pagos.repository.js";

/*
  VIGILANCIA. Dos clases de aviso a los administradores:

  1. Incidentes verificados (monto distinto, suscripción inexistente o
     ajena): ya quedaron en incidentes_pago, con restricción única, así que
     cada uno se avisa UNA vez. Fabricarlos exige un pago real en Flow: no se
     pueden generar en masa.

  2. Intentos sospechosos que NO tocan la base (firma de URL inválida o
     ausente, o un token que Flow no reconoce): cualquiera puede enviarlos
     desde internet. Se registran SIEMPRE en el log del servidor, y por
     correo a lo más uno cada 15 minutos, con el conteo de los que se
     omitieron. Sin ese límite, el endpoint público serviría para inundar la
     bandeja del administrador (y la cuota del proveedor de correo).
     Lo que se registra es el motivo, la hora y la IP; nunca el cuerpo, que
     es contenido controlado por quien envía.
*/

export async function alertarAdministradores(asunto: string, detalle: string): Promise<void> {
  const destinatarios = await correosAdministradores();
  for (const para of destinatarios) {
    await enviarSinInterrumpir(correoAlertaPagos(para, { asunto, detalle }));
  }
}

const VENTANA_MS = 15 * 60 * 1000;
let ultimoAviso = 0;
let omitidos = 0;

export async function alertarIntentoSospechoso(motivo: "firma_invalida" | "token_desconocido", ip: string | undefined, ahora = Date.now()): Promise<void> {
  console.warn(`[pagos] Aviso de pago rechazado: ${motivo}.`, { ip: ip ?? "desconocida", hora: new Date(ahora).toISOString() });
  if (ahora - ultimoAviso < VENTANA_MS) {
    omitidos += 1;
    return;
  }
  const previos = omitidos;
  ultimoAviso = ahora;
  omitidos = 0;
  const texto =
    motivo === "firma_invalida"
      ? "Llegó a la URL pública de confirmación de pagos una petición SIN la firma correcta. No se leyó su contenido ni se tocó la base."
      : "Llegó un aviso de pago con la firma correcta, pero Flow no reconoce su token. No se activó nada. Si se repite, la URL de confirmación pudo filtrarse: cambia PAGOS_SECRETO_URL y registra la URL nueva en Flow.";
  await alertarAdministradores(
    motivo === "firma_invalida" ? "Intento de confirmación de pago con firma inválida" : "Aviso de pago con un token desconocido",
    `${texto}\n\nIP de origen: ${ip ?? "desconocida"}\nHora: ${new Date(ahora).toISOString()}` +
      (previos > 0 ? `\nIntentos similares en los últimos 15 minutos sin aviso por correo: ${previos}.` : ""),
  );
}

/** Para las pruebas: vuelve a abrir la ventana del límite. */
export function reiniciarLimiteAlertas(): void {
  ultimoAviso = 0;
  omitidos = 0;
}
