-- Planes y suscripciones, SIN pasarela de pago: por ahora un administrador
-- activa el plan premium a mano (origen MANUAL). El cobro llega después y
-- sus suscripciones tendrán origen PASARELA.
--
-- Un prestador sin suscripción ACTIVA está en el plan GRATUITO: no hay filas
-- de suscripción gratuita.

-- CreateEnum
CREATE TYPE "estado_suscripcion" AS ENUM ('ACTIVA', 'VENCIDA', 'CANCELADA');

-- CreateEnum
CREATE TYPE "origen_suscripcion" AS ENUM ('MANUAL', 'PASARELA');

-- CreateEnum
CREATE TYPE "tipo_evento_suscripcion" AS ENUM ('ACTIVACION', 'VENCIMIENTO', 'CANCELACION');

-- CreateTable
CREATE TABLE "planes" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,
    "precio_mensual" INTEGER NOT NULL,
    "limite_servicios" INTEGER,
    "con_destacados" BOOLEAN NOT NULL,
    "vigente" BOOLEAN NOT NULL DEFAULT true,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "planes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suscripciones" (
    "id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "estado" "estado_suscripcion" NOT NULL DEFAULT 'ACTIVA',
    "origen" "origen_suscripcion" NOT NULL,
    "inicio" TIMESTAMPTZ(3) NOT NULL,
    "termino" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "suscripciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "eventos_suscripcion" (
    "id" TEXT NOT NULL,
    "suscripcion_id" TEXT NOT NULL,
    "tipo" "tipo_evento_suscripcion" NOT NULL,
    "autor_id" TEXT,
    "motivo" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "eventos_suscripcion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "planes_codigo_key" ON "planes"("codigo");

-- CreateIndex
CREATE INDEX "suscripciones_usuario_id_estado_idx" ON "suscripciones"("usuario_id", "estado");

-- CreateIndex
CREATE INDEX "suscripciones_estado_termino_idx" ON "suscripciones"("estado", "termino");

-- CreateIndex
CREATE INDEX "eventos_suscripcion_suscripcion_id_creado_en_idx" ON "eventos_suscripcion"("suscripcion_id", "creado_en");

-- CreateIndex
CREATE INDEX "eventos_suscripcion_autor_id_idx" ON "eventos_suscripcion"("autor_id");

-- AddForeignKey
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "planes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_suscripcion" ADD CONSTRAINT "eventos_suscripcion_suscripcion_id_fkey" FOREIGN KEY ("suscripcion_id") REFERENCES "suscripciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "eventos_suscripcion" ADD CONSTRAINT "eventos_suscripcion_autor_id_fkey" FOREIGN KEY ("autor_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ─── Reglas que la base impone aunque la API fallara ────────────────────

-- El precio y el límite son datos del plan.
ALTER TABLE "planes"
  ADD CONSTRAINT "planes_precio_no_negativo" CHECK ("precio_mensual" >= 0);
ALTER TABLE "planes"
  ADD CONSTRAINT "planes_limite_positivo" CHECK ("limite_servicios" IS NULL OR "limite_servicios" >= 1);
ALTER TABLE "planes"
  ADD CONSTRAINT "planes_codigo_formato" CHECK ("codigo" ~ '^[A-Z][A-Z_]*$');

-- La fecha de término no puede ser anterior a la de inicio.
ALTER TABLE "suscripciones"
  ADD CONSTRAINT "suscripciones_termino_desde_inicio" CHECK ("termino" >= "inicio");

-- A lo más UNA suscripción ACTIVA por usuario. Las vencidas y canceladas no
-- cuentan: quedan como historia.
CREATE UNIQUE INDEX "suscripciones_una_activa_por_usuario"
  ON "suscripciones" ("usuario_id")
  WHERE "estado" = 'ACTIVA';

-- Toda acción sobre una suscripción dice por qué.
ALTER TABLE "eventos_suscripcion"
  ADD CONSTRAINT "eventos_suscripcion_motivo" CHECK (char_length(btrim("motivo")) BETWEEN 1 AND 300);

-- Solo inserción: la misma función que eventos_credencial, accesos_documento,
-- moderaciones_imagen, decisiones_reporte y revisiones_extraccion. Una
-- bitácora que se puede editar no prueba nada.
CREATE TRIGGER "eventos_suscripcion_solo_insercion"
  BEFORE UPDATE OR DELETE ON "eventos_suscripcion"
  FOR EACH ROW EXECUTE FUNCTION "rechazar_modificacion_bitacora"();
