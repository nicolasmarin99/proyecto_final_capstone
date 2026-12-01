import { z } from "zod";

export const MESES_MAXIMOS_ACTIVACION = 24;

const motivo = z
  .string({ error: "Indica el motivo." })
  .trim()
  .min(5, "Explica el motivo en al menos 5 caracteres.")
  .max(300, "El motivo no puede superar los 300 caracteres.");

/**
 * POST /admin/suscripciones — { correo, meses, motivo }
 * El plan es siempre el premium (es el único que se activa a mano); el
 * origen MANUAL y las fechas los fija el servidor.
 */
export const esquemaActivar = z.object({
  correo: z.string({ error: "Indica el correo del prestador." }).trim().toLowerCase().pipe(z.email("Debe ser un correo válido.")),
  meses: z
    .number({ error: "Indica la duración en meses." })
    .int("La duración debe ser un número entero de meses.")
    .min(1, "La duración mínima es 1 mes.")
    .max(MESES_MAXIMOS_ACTIVACION, `La duración máxima es ${MESES_MAXIMOS_ACTIVACION} meses.`),
  motivo,
});

export type DatosActivar = z.infer<typeof esquemaActivar>;

export const esquemaCancelar = z.object({ motivo });
export const esquemaIdSuscripcion = z.object({ id: z.string().min(1).max(64) });
