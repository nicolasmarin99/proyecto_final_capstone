-- Agenda: citas que cliente y prestador ya acordaron por WhatsApp. La
-- plataforma no negocia fechas: registra el acuerdo, con una sola ronda de
-- respuesta (sin contrapropuestas).

-- CreateEnum
CREATE TYPE "estado_cita" AS ENUM ('PROPUESTA', 'CONFIRMADA', 'RECHAZADA', 'CANCELADA', 'REALIZADA', 'VENCIDA');

-- CreateEnum
CREATE TYPE "parte_cita" AS ENUM ('CLIENTE', 'PRESTADOR');

-- Todas las fechas son TIMESTAMPTZ: un instante absoluto (se guarda en UTC).
-- Chile cambia de horario dos veces al año; una hora local sin zona dejaría
-- corridas las citas guardadas antes del cambio.
-- CreateTable
CREATE TABLE "citas" (
    "id" TEXT NOT NULL,
    "cliente_id" TEXT NOT NULL,
    "prestador_id" TEXT NOT NULL,
    "servicio_id" TEXT NOT NULL,
    "inicio" TIMESTAMPTZ(3) NOT NULL,
    "duracion_minutos" INTEGER,
    "estado" "estado_cita" NOT NULL DEFAULT 'PROPUESTA',
    "propuesta_por" "parte_cita" NOT NULL,
    "nota" TEXT,
    "respondida_en" TIMESTAMPTZ(3),
    "motivo_rechazo" TEXT,
    "cancelada_por" "parte_cita",
    "cancelada_en" TIMESTAMPTZ(3),
    "motivo_cancelacion" TEXT,
    "recordatorio_enviado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "citas_pkey" PRIMARY KEY ("id")
);

-- La agenda de cada parte, ordenada por fecha.
-- CreateIndex
CREATE INDEX "citas_cliente_id_inicio_idx" ON "citas"("cliente_id", "inicio");

-- CreateIndex
CREATE INDEX "citas_prestador_id_inicio_idx" ON "citas"("prestador_id", "inicio");

-- CreateIndex
CREATE INDEX "citas_servicio_id_idx" ON "citas"("servicio_id");

-- Para cerrar las vencidas y para el recordatorio del día anterior.
-- CreateIndex
CREATE INDEX "citas_estado_inicio_idx" ON "citas"("estado", "inicio");

-- RESTRICT: una cita es historia compartida por dos personas.
-- AddForeignKey
ALTER TABLE "citas" ADD CONSTRAINT "citas_cliente_id_fkey" FOREIGN KEY ("cliente_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "citas" ADD CONSTRAINT "citas_prestador_id_fkey" FOREIGN KEY ("prestador_id") REFERENCES "perfiles_prestador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Clave compuesta: el servicio pertenece a ESTE prestador.
-- AddForeignKey
ALTER TABLE "citas" ADD CONSTRAINT "citas_servicio_id_prestador_id_fkey" FOREIGN KEY ("servicio_id", "prestador_id") REFERENCES "servicios"("id", "prestador_id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ─── Reglas que la base impone aunque la API fallara ────────────────────

-- Una cita abierta (PROPUESTA o CONFIRMADA) no puede tener una fecha pasada
-- AL MOMENTO DE CREARSE. Se compara con creado_en y no con now(): con now()
-- el CHECK se volvería a evaluar en cada UPDATE y una cita confirmada ya no
-- se podría tocar una vez llegada su hora (por ejemplo, para cerrarla como
-- REALIZADA). La API además impide confirmar una propuesta cuya hora pasó.
ALTER TABLE "citas"
  ADD CONSTRAINT "citas_fecha_futura_al_crearse"
  CHECK ("estado" NOT IN ('PROPUESTA', 'CONFIRMADA') OR "inicio" > "creado_en");

-- CANCELADA exige motivo (no vacío), quién y cuándo; los otros estados no
-- tienen nada de eso.
ALTER TABLE "citas"
  ADD CONSTRAINT "citas_cancelada_con_motivo"
  CHECK (
    ("estado" = 'CANCELADA') = (
      "motivo_cancelacion" IS NOT NULL AND char_length(btrim("motivo_cancelacion")) > 0
      AND "cancelada_por" IS NOT NULL
      AND "cancelada_en" IS NOT NULL
    )
  );

-- Solo una propuesta respondida tiene fecha de respuesta: las que siguen
-- esperando (PROPUESTA) o vencieron sin respuesta (VENCIDA), no.
ALTER TABLE "citas"
  ADD CONSTRAINT "citas_respondida_segun_estado"
  CHECK (("estado" IN ('PROPUESTA', 'VENCIDA')) = ("respondida_en" IS NULL));

-- El motivo de rechazo es opcional, pero solo existe en una rechazada.
ALTER TABLE "citas"
  ADD CONSTRAINT "citas_motivo_rechazo_solo_rechazada"
  CHECK ("motivo_rechazo" IS NULL OR "estado" = 'RECHAZADA');

ALTER TABLE "citas"
  ADD CONSTRAINT "citas_duracion_rango"
  CHECK ("duracion_minutos" IS NULL OR "duracion_minutos" BETWEEN 15 AND 720);

ALTER TABLE "citas"
  ADD CONSTRAINT "citas_textos_largo"
  CHECK (
    ("nota" IS NULL OR char_length("nota") BETWEEN 1 AND 300)
    AND ("motivo_rechazo" IS NULL OR char_length("motivo_rechazo") BETWEEN 1 AND 300)
    AND ("motivo_cancelacion" IS NULL OR char_length("motivo_cancelacion") <= 300)
  );

-- UN SOLO CICLO: a lo más una propuesta esperando respuesta por cliente y
-- prestador. Si la rechazan, se acuerda otra fecha por WhatsApp y se
-- propone de nuevo; no hay contrapropuestas encadenadas.
CREATE UNIQUE INDEX "citas_una_propuesta_abierta_por_pareja"
  ON "citas" ("cliente_id", "prestador_id")
  WHERE "estado" = 'PROPUESTA';
