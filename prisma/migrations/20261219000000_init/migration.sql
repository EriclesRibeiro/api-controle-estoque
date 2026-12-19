-- Migration inicial da v1 (LLD seção 6).
-- Tabelas, unique de SKU, CHECKs e constraint trigger diferido que impede
-- a confirmação de uma reserva idempotente sem resultado persistido.

-- CreateTable
CREATE TABLE "products" (
    "id" UUID NOT NULL,
    "sku" TEXT NOT NULL,
    "sku_normalized" TEXT NOT NULL,
    "stock" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "idempotency_records" (
    "idempotency_key" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "response_status" SMALLINT,
    "response_body" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),

    CONSTRAINT "idempotency_records_pkey" PRIMARY KEY ("idempotency_key")
);

-- CreateIndex
CREATE UNIQUE INDEX "products_sku_normalized_key" ON "products"("sku_normalized");

-- Constraints de integridade declaradas manualmente (LLD seção 6).
ALTER TABLE "products"
    ADD CONSTRAINT "products_stock_non_negative" CHECK ("stock" >= 0),
    ADD CONSTRAINT "products_sku_not_blank" CHECK (char_length("sku") > 0 AND char_length("sku_normalized") > 0);

ALTER TABLE "idempotency_records"
    ADD CONSTRAINT "idempotency_records_result_pair" CHECK (("response_status" IS NULL) = ("response_body" IS NULL)),
    ADD CONSTRAINT "idempotency_records_status_range" CHECK ("response_status" IS NULL OR "response_status" BETWEEN 100 AND 599),
    ADD CONSTRAINT "idempotency_records_fingerprint_len" CHECK (char_length("fingerprint") = 64);

-- Constraint trigger diferido: no COMMIT, toda linha corrente de
-- idempotency_records precisa ter status e corpo persistidos. A consulta
-- relê a linha pelo PK para observar o estado final da transação.
CREATE OR REPLACE FUNCTION "idempotency_records_require_result"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    current_status SMALLINT;
    current_body JSONB;
BEGIN
    SELECT "response_status", "response_body"
      INTO current_status, current_body
      FROM "idempotency_records"
     WHERE "idempotency_key" = NEW."idempotency_key";

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    IF current_status IS NULL OR current_body IS NULL THEN
        RAISE EXCEPTION 'idempotency_records_completed: registro % sem resultado persistido', NEW."idempotency_key";
    END IF;

    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "idempotency_records_completed"
AFTER INSERT OR UPDATE ON "idempotency_records"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW
EXECUTE FUNCTION "idempotency_records_require_result"();
