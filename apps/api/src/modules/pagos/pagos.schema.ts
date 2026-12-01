import { z } from "zod";

/**
 * POST /prestadores/yo/plan/contratar — { aceptaTerminos: true, versionTerminos }
 * La casilla va como `true` literal: cualquier otro valor se rechaza. La
 * versión es la que la persona tuvo en pantalla.
 */
export const esquemaContratar = z.object({
  aceptaTerminos: z.literal(true, { error: "Debes aceptar los términos de la suscripción para contratar." }),
  versionTerminos: z.string({ error: "Indica la versión de los términos que leíste." }).trim().min(1).max(40),
});

/** Lo único que Flow envía en un aviso: un token opaco. */
export const esquemaAvisoProveedor = z.object({
  token: z.string().trim().min(1).max(200),
});

/** ?s=<id de la suscripción> en la URL de retorno. */
export const esquemaRetorno = z.object({
  s: z.string().min(1).max(64),
});
