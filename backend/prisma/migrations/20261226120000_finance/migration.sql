-- CreateTable
CREATE TABLE "FinanceContract" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "leadId" TEXT,
    "clientName" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FinanceContract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceInstallment" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "contractId" TEXT NOT NULL,
    "dueDate" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "paidAt" TIMESTAMP(3),
    "cashAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FinanceInstallment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceObligation" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "amount" DECIMAL(14,2) NOT NULL,
    "startMonth" TEXT NOT NULL,
    "endMonth" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FinanceObligation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceBill" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "amount" DECIMAL(14,2) NOT NULL,
    "billDate" DATE NOT NULL,
    "paidAt" TIMESTAMP(3),
    "cashAt" TIMESTAMP(3),
    "obligationId" TEXT,
    "periodKey" TEXT,
    "fileName" TEXT,
    "fileKey" TEXT,
    "fileMime" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "FinanceBill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCashCount" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "countedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdBy" TEXT,

    CONSTRAINT "FinanceCashCount_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FinanceContract_companyId_idx" ON "FinanceContract"("companyId");

-- CreateIndex
CREATE INDEX "FinanceContract_leadId_idx" ON "FinanceContract"("leadId");

-- CreateIndex
CREATE INDEX "FinanceInstallment_companyId_dueDate_idx" ON "FinanceInstallment"("companyId", "dueDate");

-- CreateIndex
CREATE INDEX "FinanceInstallment_contractId_idx" ON "FinanceInstallment"("contractId");

-- CreateIndex
CREATE INDEX "FinanceObligation_companyId_idx" ON "FinanceObligation"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceBill_periodKey_key" ON "FinanceBill"("periodKey");

-- CreateIndex
CREATE INDEX "FinanceBill_companyId_billDate_idx" ON "FinanceBill"("companyId", "billDate");

-- CreateIndex
CREATE INDEX "FinanceCashCount_companyId_countedAt_idx" ON "FinanceCashCount"("companyId", "countedAt");

-- AddForeignKey
ALTER TABLE "FinanceContract" ADD CONSTRAINT "FinanceContract_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceContract" ADD CONSTRAINT "FinanceContract_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "CrmLead"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceInstallment" ADD CONSTRAINT "FinanceInstallment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceInstallment" ADD CONSTRAINT "FinanceInstallment_contractId_fkey" FOREIGN KEY ("contractId") REFERENCES "FinanceContract"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceObligation" ADD CONSTRAINT "FinanceObligation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceBill" ADD CONSTRAINT "FinanceBill_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCashCount" ADD CONSTRAINT "FinanceCashCount_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

