/*
  Reconciliación de pagos con Flow.

    npm run pagos:reconciliar --workspace=@localcl/api

  Por qué existe: Render, en el plan gratuito, suspende la API por
  inactividad. Un aviso de pago de Flow puede llegar mientras duerme y
  perderse. Con dinero real eso es alguien que pagó y no recibió su plan.
  Este script le pregunta a Flow por cada suscripción no cerrada y aplica lo
  que falte: pagos confirmados, cobros fallidos (gracia), cancelaciones y
  contrataciones pendientes que caducaron. También envía el aviso previo al
  vencimiento de los planes que no se renuevan.

  - Idempotente: aplica por el mismo camino que el aviso de Flow (cada cobro
    se registra una sola vez, con restricción única), así que correrlo dos
    veces, o a la vez que llega un aviso, no duplica nada.
  - En lotes de 50 con cursor. Si una suscripción falla, se cuenta y sigue.
  - Corre cada 6 horas desde GitHub Actions
    (.github/workflows/pagos-reconciliacion.yml) y se puede correr a mano.

  Usa DATABASE_URL, PAGOS_PROVEEDOR y las credenciales de Flow del entorno
  donde se ejecuta.
*/
import { prisma } from "../db.js";
import { reconciliar } from "../modules/pagos/pagos.service.js";

async function main() {
  const resultado = await reconciliar();
  // Solo conteos: ni nombres, ni correos, ni identificadores.
  console.log(
    `Revisadas: ${resultado.revisadas}. Activas: ${resultado.activas}. En gracia: ${resultado.enGracia}. ` +
      `Caducadas: ${resultado.caducadas}. Avisos de vencimiento: ${resultado.avisosVencimiento}. Errores: ${resultado.errores}.`,
  );
  // Con errores, el job queda en rojo para que alguien lo mire.
  if (resultado.errores > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    console.error("La reconciliación de pagos falló:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
