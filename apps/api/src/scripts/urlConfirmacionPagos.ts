/*
  Imprime la URL de confirmación que se registra en Flow como urlCallback
  del plan premium (ver el README, «Pagos con Flow»).

    npm run pagos:url-confirmacion --workspace=@localcl/api

  Se corre con las MISMAS PAGOS_URL_PUBLICA_API y PAGOS_SECRETO_URL que
  tiene la API en producción. La URL lleva la firma: trátala como un
  secreto (no la pegues en un chat ni en un issue).
*/
import { env } from "../env.js";
import { urlConfirmacion } from "../modules/pagos/pagos.firma.js";

if (env.PAGOS_SECRETO_URL.length < 32 || !env.PAGOS_URL_PUBLICA_API) {
  console.error("Configura PAGOS_URL_PUBLICA_API y PAGOS_SECRETO_URL (las de producción) antes de generar la URL.");
  process.exitCode = 1;
} else {
  console.log(urlConfirmacion());
}
