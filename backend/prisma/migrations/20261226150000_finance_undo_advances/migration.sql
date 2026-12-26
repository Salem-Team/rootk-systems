-- AlterTable
ALTER TABLE "FinanceCashCount" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "FinanceBill" ADD COLUMN "employeeId" TEXT,
ADD COLUMN "deductMonth" TEXT;

-- CreateTable
CREATE TABLE "FinanceChange" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(14,2),
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,
    "undoneAt" TIMESTAMP(3),
    "undoneBy" TEXT,

    CONSTRAINT "FinanceChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceChange_companyId_createdAt_idx" ON "FinanceChange"("companyId", "createdAt");

-- AddForeignKey
ALTER TABLE "FinanceChange" ADD CONSTRAINT "FinanceChange_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Backfill: what was added or deleted before this table existed can be undone too.
-- Earlier edits and payment changes kept no old values, so they are not listed.
WITH stamp AS (SELECT to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at)
INSERT INTO "FinanceChange" ("id", "companyId", "kind", "label", "amount", "rows", "createdAt", "createdBy")
SELECT 'new_' || o."id", o."companyId", 'obligation.create', o."name", o."amount",
       jsonb_build_array(jsonb_build_object('model', 'financeObligation', 'id', o."id", 'data', jsonb_build_object('deletedAt', stamp.at))),
       o."createdAt", o."createdBy"
  FROM "FinanceObligation" o, stamp
UNION ALL
SELECT 'del_' || o."id", o."companyId", 'obligation.delete', o."name", o."amount",
       jsonb_build_array(jsonb_build_object('model', 'financeObligation', 'id', o."id", 'data', jsonb_build_object('deletedAt', NULL))),
       o."deletedAt", o."updatedBy"
  FROM "FinanceObligation" o WHERE o."deletedAt" IS NOT NULL
UNION ALL
SELECT 'new_' || b."id", b."companyId", 'bill.create', b."name", b."amount",
       jsonb_build_array(jsonb_build_object('model', 'financeBill', 'id', b."id", 'data', jsonb_build_object('deletedAt', stamp.at, 'periodKey', NULL))),
       b."createdAt", b."createdBy"
  FROM "FinanceBill" b, stamp
UNION ALL
SELECT 'del_' || b."id", b."companyId", 'bill.delete', b."name", b."amount",
       jsonb_build_array(jsonb_build_object('model', 'financeBill', 'id', b."id", 'data', jsonb_build_object('deletedAt', NULL,
         'periodKey', b."companyId" || ':' || b."obligationId" || ':' || to_char(b."billDate", 'YYYY-MM')))),
       b."deletedAt", b."updatedBy"
  FROM "FinanceBill" b WHERE b."deletedAt" IS NOT NULL
UNION ALL
SELECT 'new_' || c."id", c."companyId", 'cash.count', '', c."amount",
       jsonb_build_array(jsonb_build_object('model', 'financeCashCount', 'id', c."id", 'data', jsonb_build_object('deletedAt', stamp.at))),
       c."countedAt", c."createdBy"
  FROM "FinanceCashCount" c, stamp
UNION ALL
SELECT 'new_' || k."id", k."companyId", 'contract.create', k."clientName", SUM(i."amount"),
       jsonb_build_array(jsonb_build_object('model', 'financeContract', 'id', k."id", 'data', jsonb_build_object('deletedAt', stamp.at)))
         || jsonb_agg(jsonb_build_object('model', 'financeInstallment', 'id', i."id", 'data', jsonb_build_object('deletedAt', stamp.at))),
       k."createdAt", k."createdBy"
  FROM "FinanceContract" k JOIN "FinanceInstallment" i ON i."contractId" = k."id", stamp
 GROUP BY k."id", stamp.at
UNION ALL
SELECT 'del_' || k."id", k."companyId", 'contract.delete', k."clientName", NULL,
       jsonb_build_array(jsonb_build_object('model', 'financeContract', 'id', k."id", 'data', jsonb_build_object('deletedAt', NULL)))
         || jsonb_agg(jsonb_build_object('model', 'financeInstallment', 'id', i."id", 'data', jsonb_build_object('deletedAt', NULL))),
       k."deletedAt", k."updatedBy"
  FROM "FinanceContract" k JOIN "FinanceInstallment" i ON i."contractId" = k."id" AND i."deletedAt" = k."deletedAt"
 WHERE k."deletedAt" IS NOT NULL
 GROUP BY k."id";
