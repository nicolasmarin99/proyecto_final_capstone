-- Pasarela de pago (Flow) para el plan premium.
--
-- Qué agrega:
-- - Estados nuevos de la suscripción: PENDIENTE (contratada, sin pago
--   confirmado: NO da premium), EN_GRACIA (falló un cobro de renovación:
--   conserva el premium unos días) y CADUCADA (pendiente abandonada).
-- - Los identificadores del proveedor en la suscripción, la fecha pagada y
--   la cancelación de la renovación.
-- - pagos: cada cobro confirmado, con restricción única sobre el
--   identificador del cobro en el proveedor (idempotencia).
-- - incidentes_pago: lo que llegó y no cuadró (monto, suscripción inexistente
--   o ajena). Solo inserción.
-- - Términos de la suscripción, versionados, y su aceptación por contrato.
-- - clientes_pasarela: el cliente que el proveedor creó para cada usuario.
--
-- Los enums se RECREAN en vez de usar ALTER TYPE ... ADD VALUE: un valor
-- agregado no se puede usar en la misma transacción, y el índice único de
-- abajo usa 'PENDIENTE' y 'EN_GRACIA'.

-- ─── Estados de la suscripción ──────────────────────────────────────────

DROP INDEX "suscripciones_una_activa_por_usuario";

ALTER TYPE "estado_suscripcion" RENAME TO "estado_suscripcion_anterior";
CREATE TYPE "estado_suscripcion" AS ENUM ('PENDIENTE', 'ACTIVA', 'EN_GRACIA', 'VENCIDA', 'CANCELADA', 'CADUCADA');
ALTER TABLE "suscripciones" ALTER COLUMN "estado" DROP DEFAULT;
ALTER TABLE "suscripciones"
  ALTER COLUMN "estado" TYPE "estado_suscripcion" USING "estado"::text::"estado_suscripcion";
ALTER TABLE "suscripciones" ALTER COLUMN "estado" SET DEFAULT 'ACTIVA';
DROP TYPE "estado_suscripcion_anterior";

ALTER TYPE "tipo_evento_suscripcion" RENAME TO "tipo_evento_suscripcion_anterior";
CREATE TYPE "tipo_evento_suscripcion" AS ENUM (
  'CONTRATACION', 'ACTIVACION', 'RENOVACION', 'COBRO_FALLIDO', 'VENCIMIENTO',
  'CANCELACION', 'CANCELACION_RENOVACION', 'CADUCIDAD'
);
ALTER TABLE "eventos_suscripcion"
  ALTER COLUMN "tipo" TYPE "tipo_evento_suscripcion" USING "tipo"::text::"tipo_evento_suscripcion";
DROP TYPE "tipo_evento_suscripcion_anterior";

-- CreateEnum
CREATE TYPE "estado_pago" AS ENUM ('APROBADO', 'MONTO_NO_COINCIDE');

-- CreateEnum
-- MONTO_NO_COINCIDE: Flow cobró otro monto que el precio del plan.
-- SUSCRIPCION_INEXISTENTE: un pago real de Flow que no es de ninguna suscripción nuestra.
-- SUSCRIPCION_AJENA: el cobro no pertenece a la suscripción de quien figura como pagador.
-- COBRO_EN_SUSCRIPCION_CERRADA: un cobro pagado que no se pudo aplicar (la persona ya tiene otra suscripción abierta).
CREATE TYPE "tipo_incidente_pago" AS ENUM ('MONTO_NO_COINCIDE', 'SUSCRIPCION_INEXISTENTE', 'SUSCRIPCION_AJENA', 'COBRO_EN_SUSCRIPCION_CERRADA');

-- ─── Suscripción: datos del proveedor ───────────────────────────────────

ALTER TABLE "suscripciones"
  ADD COLUMN "proveedor" TEXT,
  ADD COLUMN "id_cliente_externo" TEXT,
  ADD COLUMN "id_suscripcion_externa" TEXT,
  ADD COLUMN "token_registro_externo" TEXT,
  ADD COLUMN "caduca_en" TIMESTAMPTZ(3),
  ADD COLUMN "pagado_hasta" TIMESTAMPTZ(3),
  ADD COLUMN "renovacion_cancelada_en" TIMESTAMPTZ(3),
  ADD COLUMN "aviso_vencimiento_enviado_en" TIMESTAMPTZ(3);

CREATE UNIQUE INDEX "suscripciones_id_suscripcion_externa_key" ON "suscripciones"("proveedor", "id_suscripcion_externa");
CREATE INDEX "suscripciones_proveedor_estado_idx" ON "suscripciones"("proveedor", "estado");

-- A lo más UNA suscripción abierta por usuario: pendiente, activa o en
-- gracia. Las demás quedan como historia.
CREATE UNIQUE INDEX "suscripciones_una_abierta_por_usuario"
  ON "suscripciones" ("usuario_id")
  WHERE "estado" IN ('PENDIENTE', 'ACTIVA', 'EN_GRACIA');

-- Una suscripción de la pasarela siempre sabe de qué proveedor y de qué
-- cliente es; una manual no tiene nada de eso.
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_datos_pasarela" CHECK (
  ("origen" = 'PASARELA' AND "proveedor" IS NOT NULL AND "id_cliente_externo" IS NOT NULL)
  OR ("origen" = 'MANUAL' AND "proveedor" IS NULL AND "id_cliente_externo" IS NULL AND "id_suscripcion_externa" IS NULL)
);

-- Pendiente y en gracia solo existen en la pasarela; la pendiente siempre
-- tiene fecha de caducidad.
ALTER TABLE "suscripciones" ADD CONSTRAINT "suscripciones_estados_pasarela" CHECK (
  ("estado" NOT IN ('PENDIENTE', 'EN_GRACIA') OR "origen" = 'PASARELA')
  AND ("estado" <> 'PENDIENTE' OR "caduca_en" IS NOT NULL)
);

-- ─── Pagos ──────────────────────────────────────────────────────────────

CREATE TABLE "pagos" (
    "id" TEXT NOT NULL,
    "suscripcion_id" TEXT NOT NULL,
    "proveedor" TEXT NOT NULL,
    "id_cobro_externo" TEXT NOT NULL,
    "orden_externa" TEXT,
    "monto" INTEGER NOT NULL,
    "moneda" TEXT NOT NULL,
    "estado" "estado_pago" NOT NULL,
    "periodo_inicio" TIMESTAMPTZ(3),
    "periodo_termino" TIMESTAMPTZ(3),
    "pagado_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pagos_pkey" PRIMARY KEY ("id")
);

-- LA IDEMPOTENCIA: un cobro del proveedor se registra una sola vez. Si el
-- aviso llega tres veces, la segunda y la tercera chocan aquí.
CREATE UNIQUE INDEX "pagos_proveedor_id_cobro_externo_key" ON "pagos"("proveedor", "id_cobro_externo");
CREATE INDEX "pagos_suscripcion_id_idx" ON "pagos"("suscripcion_id");
CREATE INDEX "pagos_creado_en_idx" ON "pagos"("creado_en");

ALTER TABLE "pagos" ADD CONSTRAINT "pagos_suscripcion_id_fkey"
  FOREIGN KEY ("suscripcion_id") REFERENCES "suscripciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pagos" ADD CONSTRAINT "pagos_monto_no_negativo" CHECK ("monto" >= 0);

-- Un pago es un hecho: no se edita ni se borra.
CREATE TRIGGER "pagos_solo_insercion"
  BEFORE UPDATE OR DELETE ON "pagos"
  FOR EACH ROW EXECUTE FUNCTION "rechazar_modificacion_bitacora"();

-- ─── Incidentes ─────────────────────────────────────────────────────────

CREATE TABLE "incidentes_pago" (
    "id" TEXT NOT NULL,
    "tipo" "tipo_incidente_pago" NOT NULL,
    "suscripcion_id" TEXT,
    "referencia_externa" TEXT NOT NULL,
    "detalle" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "incidentes_pago_pkey" PRIMARY KEY ("id")
);

-- El mismo cobro que no cuadra se registra (y se avisa) una sola vez,
-- aunque la reconciliación lo vuelva a ver cada 6 horas.
CREATE UNIQUE INDEX "incidentes_pago_tipo_referencia_externa_key" ON "incidentes_pago"("tipo", "referencia_externa");
CREATE INDEX "incidentes_pago_creado_en_idx" ON "incidentes_pago"("creado_en");

ALTER TABLE "incidentes_pago" ADD CONSTRAINT "incidentes_pago_suscripcion_id_fkey"
  FOREIGN KEY ("suscripcion_id") REFERENCES "suscripciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "incidentes_pago" ADD CONSTRAINT "incidentes_pago_detalle"
  CHECK (char_length(btrim("detalle")) BETWEEN 1 AND 500);

CREATE TRIGGER "incidentes_pago_solo_insercion"
  BEFORE UPDATE OR DELETE ON "incidentes_pago"
  FOR EACH ROW EXECUTE FUNCTION "rechazar_modificacion_bitacora"();

-- ─── Cliente en el proveedor ────────────────────────────────────────────

CREATE TABLE "clientes_pasarela" (
    "usuario_id" TEXT NOT NULL,
    "proveedor" TEXT NOT NULL,
    "id_cliente_externo" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "clientes_pasarela_pkey" PRIMARY KEY ("usuario_id", "proveedor")
);

CREATE UNIQUE INDEX "clientes_pasarela_proveedor_id_cliente_externo_key" ON "clientes_pasarela"("proveedor", "id_cliente_externo");

ALTER TABLE "clientes_pasarela" ADD CONSTRAINT "clientes_pasarela_usuario_id_fkey"
  FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ─── Términos de la suscripción ─────────────────────────────────────────

CREATE TABLE "versiones_terminos_suscripcion" (
    "id" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "contenido" TEXT NOT NULL,
    "vigente_desde" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "versiones_terminos_suscripcion_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "versiones_terminos_suscripcion_version_key" ON "versiones_terminos_suscripcion"("version");

-- Una aceptación por contratación: qué versión tuvo en pantalla quien
-- contrató, y cuándo. Se escribe en la misma transacción que la suscripción.
CREATE TABLE "aceptaciones_terminos_suscripcion" (
    "suscripcion_id" TEXT NOT NULL,
    "usuario_id" TEXT NOT NULL,
    "version_id" TEXT NOT NULL,
    "aceptada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "aceptaciones_terminos_suscripcion_pkey" PRIMARY KEY ("suscripcion_id")
);

CREATE INDEX "aceptaciones_terminos_suscripcion_usuario_id_idx" ON "aceptaciones_terminos_suscripcion"("usuario_id");
CREATE INDEX "aceptaciones_terminos_suscripcion_version_id_idx" ON "aceptaciones_terminos_suscripcion"("version_id");

ALTER TABLE "aceptaciones_terminos_suscripcion" ADD CONSTRAINT "aceptaciones_terminos_suscripcion_suscripcion_id_fkey"
  FOREIGN KEY ("suscripcion_id") REFERENCES "suscripciones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "aceptaciones_terminos_suscripcion" ADD CONSTRAINT "aceptaciones_terminos_suscripcion_usuario_id_fkey"
  FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "aceptaciones_terminos_suscripcion" ADD CONSTRAINT "aceptaciones_terminos_suscripcion_version_id_fkey"
  FOREIGN KEY ("version_id") REFERENCES "versiones_terminos_suscripcion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER "aceptaciones_terminos_suscripcion_solo_insercion"
  BEFORE UPDATE OR DELETE ON "aceptaciones_terminos_suscripcion"
  FOR EACH ROW EXECUTE FUNCTION "rechazar_modificacion_bitacora"();
