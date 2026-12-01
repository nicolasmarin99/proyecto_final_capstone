import {
  DURACION_MAXIMA_CITA,
  DURACION_MINIMA_CITA,
  LARGO_MAXIMO_MOTIVO_CITA,
  LARGO_MAXIMO_NOTA_CITA,
  LARGO_MINIMO_MOTIVO_CANCELACION,
  MESES_MAXIMOS_ANTICIPACION,
  instanteDesdeHoraChile,
} from "@localcl/shared";
import { z } from "zod";

/** Ids de la URL. Sin exigir formato UUID: un id con otra forma no existe (404). */
export const esquemaIdCita = z.object({ id: z.string().min(1).max(64) });
export const esquemaIdServicio = z.object({ servicioId: z.string().min(1).max(64) });

const textoOpcional = (maximo: number, campo: string) =>
  z
    .string({ error: `${campo} debe ser texto.` })
    .trim()
    .max(maximo, `${campo} no puede superar los ${maximo} caracteres.`)
    .nullable()
    .optional()
    // Vacío es «sin texto».
    .transform((texto) => (texto ? texto : null));

/**
 * POST /citas — { servicioId, clienteId?, fecha, hora, duracionMinutos?, nota? }
 *
 * fecha («AAAA-MM-DD») y hora («HH:mm») son la hora de CHILE que acordaron.
 * El esquema la convierte en un instante (UTC) con la misma función que usa
 * la web (instanteDesdeHoraChile): una hora que no existe por el cambio de
 * horario se rechaza aquí.
 *
 * clienteId solo cuenta cuando propone el PRESTADOR (con quién agenda). Si
 * propone el cliente, el cliente es siempre quien tiene la sesión. Estado,
 * quién propone y fechas de respuesta los fija el servidor: no se declaran.
 */
export const esquemaProponerCita = z
  .object({
    servicioId: z.string({ error: "Indica el servicio." }).min(1, "Indica el servicio.").max(64),
    clienteId: z.string().min(1).max(64).optional(),
    fecha: z.string({ error: "Indica la fecha." }),
    hora: z.string({ error: "Indica la hora." }),
    duracionMinutos: z
      .number({ error: "La duración debe ser un número de minutos." })
      .int("La duración debe ser un número entero de minutos.")
      .min(DURACION_MINIMA_CITA, `La duración mínima es de ${DURACION_MINIMA_CITA} minutos.`)
      .max(DURACION_MAXIMA_CITA, `La duración máxima es de ${DURACION_MAXIMA_CITA / 60} horas.`)
      .nullable()
      .optional(),
    nota: textoOpcional(LARGO_MAXIMO_NOTA_CITA, "La nota"),
  })
  .transform((datos, contexto) => {
    const resultado = instanteDesdeHoraChile(datos.fecha, datos.hora);
    if ("error" in resultado) {
      contexto.addIssue({
        code: "custom",
        path: resultado.error === "HORA_INEXISTENTE" ? ["hora"] : ["fecha"],
        message:
          resultado.error === "HORA_INEXISTENTE"
            ? "Esa hora no existe ese día por el cambio de horario. Elige otra."
            : "La fecha o la hora no son válidas.",
      });
      return z.NEVER;
    }
    const ahora = Date.now();
    if (resultado.instante.getTime() <= ahora) {
      contexto.addIssue({ code: "custom", path: ["fecha"], message: "La fecha y hora de la cita ya pasaron." });
      return z.NEVER;
    }
    const limite = new Date(ahora);
    limite.setUTCMonth(limite.getUTCMonth() + MESES_MAXIMOS_ANTICIPACION);
    if (resultado.instante > limite) {
      contexto.addIssue({ code: "custom", path: ["fecha"], message: `Solo se pueden registrar citas hasta ${MESES_MAXIMOS_ANTICIPACION} meses adelante.` });
      return z.NEVER;
    }
    return {
      servicioId: datos.servicioId,
      clienteId: datos.clienteId ?? null,
      inicio: resultado.instante,
      duracionMinutos: datos.duracionMinutos ?? null,
      nota: datos.nota ?? null,
    };
  });

export type DatosProponerCita = z.infer<typeof esquemaProponerCita>;

/** POST /citas/:id/rechazar — { motivo? }: opcional y breve. */
export const esquemaRechazo = z.object({ motivo: textoOpcional(LARGO_MAXIMO_MOTIVO_CITA, "El motivo") }).transform((datos) => ({ motivo: datos.motivo ?? null }));

/** POST /citas/:id/cancelar — { motivo }: obligatorio (también lo exige la base). */
export const esquemaCancelacion = z.object({
  motivo: z
    .string({ error: "Indica el motivo de la cancelación." })
    .trim()
    .min(LARGO_MINIMO_MOTIVO_CANCELACION, `Explica el motivo en al menos ${LARGO_MINIMO_MOTIVO_CANCELACION} caracteres.`)
    .max(LARGO_MAXIMO_MOTIVO_CITA, `El motivo no puede superar los ${LARGO_MAXIMO_MOTIVO_CITA} caracteres.`),
});
