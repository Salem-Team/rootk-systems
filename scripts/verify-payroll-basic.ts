/**
 * Pay rule: the basic salary alone, less the month's paid advances.
 * Run: npx tsx scripts/verify-payroll-basic.ts
 */
import assert from "node:assert/strict";
import { PayrollPayslipCalcService } from "../backend/src/payroll/services/payroll-payslip-calc.service";
import { mergePolicy } from "../backend/src/lib/payroll-defaults";
import { periodBoundsFor } from "../backend/src/payroll/payroll.helpers";

const slipFor = (joinDate: string, advance: number | null) =>
  new PayrollPayslipCalcService({
    employee: { findUnique: async () => ({ joinDate: new Date(joinDate) }) },
    financeBill: { aggregate: async () => ({ _sum: { amount: advance } }) },
  } as never).computePayslip(
    "cmp",
    "emp",
    periodBoundsFor("2026-12"),
    mergePolicy(null),
    {
      basicSalary: 10000,
      allowances: { housing: 900, transportation: 300 },
      bonuses: 500,
      commission: 250,
      incentives: 100,
      manualAdjustments: 50,
      deductions: { insurance: 400, tax: 200, advances: 100, penalties: 75 },
    }
  );

async function main() {
  const whole = await slipFor("2026-08-06", null);
  assert.equal(whole.net, 10000);
  assert.equal(whole.gross, 10000);
  assert.equal(whole.overtimePay, 0);
  assert.equal(whole.deductionsTotal, 0);

  const advance = await slipFor("2026-08-06", 3000);
  assert.equal(advance.net, 7000);
  assert.equal(advance.advances, 3000);

  const joinedLate = await slipFor("2026-12-20", null);
  assert.ok(joinedLate.net > 0 && joinedLate.net < 10000);

  console.log("✓ payroll pays the basic salary less advances");
}

void main();
