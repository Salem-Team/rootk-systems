import assert from "node:assert/strict";
import { it } from "node:test";
import { mergePolicy } from "../src/lib/payroll-defaults";
import { PayrollPayslipCalcService } from "../src/payroll/services/payroll-payslip-calc.service";
import { PayrollRunsService } from "../src/payroll/services/payroll-runs.service";

it("approving from finance review counts the advances taken during it", async () => {
  let approved: { net: number; advances: number } | undefined;
  const month = new Date().toISOString().slice(0, 7);
  const prisma = {
    payrollRun: {
      findFirst: async () => ({ id: "run", status: "finance_review", payload: {} }),
      update: async () => ({}),
    },
    employee: {
      findMany: async () => [{ id: "emp" }],
      findUnique: async () => ({ joinDate: new Date("2020-01-01") }),
    },
    employeePayslip: {
      findMany: async () => [],
      upsert: async (args: { update: { payload: typeof approved } }) => {
        approved = args.update.payload;
      },
    },
    financeBill: {
      aggregate: async ({ where }: { where: { deductMonth: string } }) => ({
        _sum: { amount: where.deductMonth === month ? 3000 : null },
      }),
    },
  } as never;
  await new PayrollRunsService(
    prisma,
    { notifyDomain: async () => {} } as never,
    { getMergedPolicy: async () => mergePolicy(null) } as never,
    { findSalary: async () => ({ basicSalary: 10000 }) } as never,
    new PayrollPayslipCalcService(prisma)
  ).advance("cmp");
  assert.equal(approved?.net, 7000);
  assert.equal(approved?.advances, 3000);
});
