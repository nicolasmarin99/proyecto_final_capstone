/*
  Recordatorio del día anterior de cada cita CONFIRMADA.

    npm run citas:recordar --workspace=@localcl/api

  Busca las citas confirmadas de MAÑANA (en hora de Chile) y escribe a las
  dos partes. Corre una vez al día desde GitHub Actions
  (.github/workflows/citas-recordatorio.yml) y se puede correr a mano.

  - Idempotente: cada cita se marca (recordatorio_enviado_en) antes de
    enviar, así que repetir la corrida, o dos a la vez, no envían dos veces.
  - Antes cierra las citas vencidas, igual que al consultar la agenda.
  - Si un correo falla, queda en el log y la corrida sigue
    (enviarSinInterrumpir).

  Usa la base de DATABASE_URL y el correo de CORREO_TRANSPORTE del entorno
  donde se ejecuta.
*/
import { prisma } from "../db.js";
import { enviarRecordatorios } from "../modules/citas/citas.service.js";

async function main() {
  const resultado = await enviarRecordatorios();
  // Solo conteos: ni nombres, ni correos, ni ids de personas.
  console.log(`${resultado.citas} citas confirmadas para mañana; ${resultado.correos} recordatorios enviados.`);
}

main()
  .catch((error: unknown) => {
    console.error("No se pudieron enviar los recordatorios:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
