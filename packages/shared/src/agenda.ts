/**
 * Agenda: citas que cliente y prestador ya acordaron por WhatsApp.
 *
 * ZONA HORARIA. Las citas se guardan como un INSTANTE (timestamptz, en UTC)
 * y se leen y escriben en hora de Chile continental. Chile cambia de horario
 * dos veces al año (UTC-3 en verano, UTC-4 en invierno), así que «10:30» no
 * es siempre el mismo desfase: la conversión mira la fecha concreta. Todo se
 * resuelve aquí, en un solo lugar, para que la API y la web no difieran.
 *
 * - Al pasar a horario de verano, una hora no existe (por ejemplo, en 2027
 *   las 00:00–00:59 del 5 de septiembre): se rechaza.
 * - Al pasar a horario de invierno, una hora ocurre dos veces (las 23:00–
 *   23:59 del 3 de abril de 2027): se toma la PRIMERA, que es la que
 *   alguien entiende al acordar «a las 23:30 del sábado».
 */

export const ZONA_HORARIA_CHILE = "America/Santiago";

export const ESTADOS_CITA = ["PROPUESTA", "CONFIRMADA", "RECHAZADA", "CANCELADA", "REALIZADA", "VENCIDA"] as const;
export type EstadoCita = (typeof ESTADOS_CITA)[number];

export const LARGO_MAXIMO_NOTA_CITA = 300;
export const LARGO_MAXIMO_MOTIVO_CITA = 300;
export const LARGO_MINIMO_MOTIVO_CANCELACION = 5;
export const DURACION_MINIMA_CITA = 15;
export const DURACION_MAXIMA_CITA = 12 * 60;
/** Para detectar choques cuando una cita no indica duración. */
export const DURACION_SUPUESTA_CHOQUE = 60;
/** Hasta cuántos meses hacia adelante se puede agendar. */
export const MESES_MAXIMOS_ANTICIPACION = 12;

const MINUTO_MS = 60 * 1000;

const partes = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA_HORARIA_CHILE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function leerPartes(instante: Date) {
  const valores = Object.fromEntries(partes.formatToParts(instante).map((parte) => [parte.type, parte.value]));
  return {
    anio: Number(valores.year),
    mes: Number(valores.month),
    dia: Number(valores.day),
    hora: Number(valores.hour),
    minuto: Number(valores.minute),
  };
}

/** La fecha y hora de Chile de un instante: { fecha: "AAAA-MM-DD", hora: "HH:mm" }. */
export function partesHoraChile(instante: Date): { fecha: string; hora: string } {
  const p = leerPartes(instante);
  const dos = (n: number) => String(n).padStart(2, "0");
  return { fecha: `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`, hora: `${dos(p.hora)}:${dos(p.minuto)}` };
}

/** Desfase de Chile respecto de UTC en ese instante, en minutos (-180 o -240). */
function desfaseMinutos(instante: Date): number {
  const p = leerPartes(instante);
  const comoUtc = Date.UTC(p.anio, p.mes - 1, p.dia, p.hora, p.minuto);
  return Math.round((comoUtc - Math.floor(instante.getTime() / MINUTO_MS) * MINUTO_MS) / MINUTO_MS);
}

export type ResultadoHoraChile = { instante: Date } | { error: "FORMATO_INVALIDO" | "HORA_INEXISTENTE" };

/**
 * «2027-06-15» + «10:30» en hora de Chile → el instante en UTC.
 *
 * Se prueban los desfases vigentes alrededor de esa fecha y se queda con los
 * que, vueltos a hora de Chile, dan exactamente la hora pedida. Ninguno: la
 * hora no existe (cambio a horario de verano). Dos: la hora se repite
 * (cambio a horario de invierno) y se elige la primera.
 */
export function instanteDesdeHoraChile(fecha: string, hora: string): ResultadoHoraChile {
  const f = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  const h = /^(\d{2}):(\d{2})$/.exec(hora);
  if (!f || !h) return { error: "FORMATO_INVALIDO" };
  const [anio, mes, dia, horas, minutos] = [Number(f[1]), Number(f[2]), Number(f[3]), Number(h[1]), Number(h[2])];
  const comoUtc = Date.UTC(anio, mes - 1, dia, horas, minutos);
  const deVuelta = new Date(comoUtc);
  // Fechas u horas que no existen en el calendario (31 de febrero, 25:00).
  if (
    deVuelta.getUTCFullYear() !== anio ||
    deVuelta.getUTCMonth() !== mes - 1 ||
    deVuelta.getUTCDate() !== dia ||
    deVuelta.getUTCHours() !== horas ||
    deVuelta.getUTCMinutes() !== minutos
  ) {
    return { error: "FORMATO_INVALIDO" };
  }

  const desfases = new Set([-12, 0, 12].map((horasCorrimiento) => desfaseMinutos(new Date(comoUtc + horasCorrimiento * 60 * MINUTO_MS))));
  const candidatos = [...desfases]
    .map((desfase) => new Date(comoUtc - desfase * MINUTO_MS))
    .filter((instante) => {
      const p = partesHoraChile(instante);
      return p.fecha === fecha && p.hora === hora;
    })
    .sort((a, b) => a.getTime() - b.getTime());

  const [primero] = candidatos;
  return primero ? { instante: primero } : { error: "HORA_INEXISTENTE" };
}

const formatoLargo = new Intl.DateTimeFormat("es-CL", {
  timeZone: ZONA_HORARIA_CHILE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** «martes, 15 de junio de 2027, 10:30»: la fecha y hora de una cita, en hora de Chile. */
export function textoCitaChile(instante: Date): string {
  return formatoLargo.format(instante);
}

/** «10:30», en hora de Chile. */
export function horaChile(instante: Date): string {
  return partesHoraChile(instante).hora;
}
