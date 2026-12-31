/**
 * Accounts page money math.
 * Run: npx tsx scripts/verify-finance.ts
 */
import assert from "node:assert/strict";
import {
  type SummaryInput,
  carriedObligations,
  dueOn,
  remainingCommitment,
  summarizeFinance,
  yearTrend,
} from "../backend/src/finance/finance-summary";
import {
  areInstallmentsEqual,
  installmentMonths,
  shiftMonth,
  splitInstallments,
  sumMoney,
} from "../src/lib/finance-schedule";

const at = (value: string) => new Date(value);
const base: SummaryInput = {
  month: "2026-12",
  today: "2026-12-26",
  installments: [
    // Collected before the cash count, so it is already inside the counted cash.
    { amount: 10000, dueDate: "2026-12-01", paidAt: at("2026-12-02T10:00:00Z"), cashAt: at("2026-12-02T10:00:00Z") },
    { amount: 5000, dueDate: "2026-12-20", paidAt: null, cashAt: null },
    { amount: 5000, dueDate: "2027-01-20", paidAt: null, cashAt: null },
    // 00:30 on 1 January in Cairo: collected in January, not December.
    { amount: 700, dueDate: "2027-01-01", paidAt: at("2026-12-31T22:30:00Z"), cashAt: at("2026-12-31T22:30:00Z") },
  ],
  obligations: [
    { id: "rent", category: "rent", amount: 3000, startMonth: "2026-01", endMonth: null },
    { id: "loan", category: "other", amount: 1000, startMonth: "2026-01", endMonth: "2026-11" },
    { id: "payroll", category: "salaries", amount: 4000, startMonth: "2026-12", endMonth: null },
  ],
  bills: [
    // Rent was really 3200: the payment replaces the planned 3000.
    { amount: 3200, category: "rent", billDate: "2026-12-01", paidAt: at("2026-12-05T10:00:00Z"), cashAt: at("2026-12-05T10:00:00Z"), obligationId: "rent" },
    { amount: 300.5, category: "other", billDate: "2026-12-10", paidAt: null, cashAt: null, obligationId: null },
    { amount: 999, category: "other", billDate: "2026-11-10", paidAt: at("2026-11-10T10:00:00Z"), cashAt: at("2026-11-10T10:00:00Z"), obligationId: null },
  ],
  cashCount: { amount: 20000, countedAt: at("2026-12-03T10:00:00Z") },
};

const s = summarizeFinance(base);
// Only collected money is income; the 5000 due on the 20th waits.
assert.equal(s.income, 10000);
assert.equal(s.expected, 5000);
assert.equal(s.fixedObligations, 7000);
assert.equal(s.expenses, 7500.5);
assert.equal(s.expensesPaid, 3200);
assert.equal(s.profit, 2499.5);
assert.equal(s.margin, 25);
assert.equal(s.yearlyProfit, 29994);
assert.equal(s.receivable, 10000);
assert.equal(s.overdue, 5000);
assert.equal(s.cash, 20000 + 700 - 3200);
assert.deepEqual(s.byCategory, [
  { category: "salaries", amount: 4000 },
  { category: "rent", amount: 3200 },
  { category: "other", amount: 300.5 },
]);

// An older payment recorded after the count moves the cash, unless it was already counted.
const older = { amount: 500, category: "other", billDate: "2026-12-01", paidAt: at("2026-12-01T10:00:00Z"), obligationId: null };
const withBill = (cashAt: Date | null) =>
  summarizeFinance({ ...base, bills: [...base.bills, { ...older, cashAt }] }).cash;
assert.equal(withBill(at("2026-12-26T10:00:00Z")), 17000);
assert.equal(withBill(null), 17500);

// A 1000 advance leaves the cash now and lowers this month's salaries, not next month's.
const paidNow = at("2026-12-26T10:00:00Z");
const advance = { amount: 1000, category: "salaries", billDate: "2026-12-26", paidAt: paidNow, cashAt: paidNow, obligationId: null, deductMonth: "2026-12" };
const advanced = summarizeFinance({ ...base, bills: [...base.bills, advance] });
assert.equal(advanced.expenses, s.expenses);
assert.equal(advanced.cash, 17500 - 1000);
// Not handed over yet: nothing leaves the cash and the salary stays whole.
const pending = summarizeFinance({ ...base, bills: [...base.bills, { ...advance, paidAt: null, cashAt: null }] });
assert.deepEqual([pending.expenses, pending.cash], [s.expenses, s.cash]);
const nextMonth = yearTrend({ ...base, bills: [...base.bills, { ...advance, deductMonth: "2027-01" }] }, "2027-01");
assert.equal(nextMonth[0].expenses, 3000 + 4000 - 1000);
assert.equal(nextMonth[1].expenses, 3000 + 4000);

const empty = summarizeFinance({ ...base, installments: [], cashCount: null });
assert.equal(empty.margin, null);
assert.equal(empty.cash, null);

// Each month of the chart must equal that month's own summary.
const trend = yearTrend(base, "2026-12");
assert.equal(trend.length, 12);
for (const row of trend) {
  const own = summarizeFinance({ ...base, month: row.month });
  assert.deepEqual(
    [row.income, row.expected, row.expenses, row.profit],
    [own.income, own.expected, own.expenses, own.profit]
  );
}
assert.equal(trend[10].expenses, 3000 + 1000 + 999);
assert.equal(trend[11].profit, 2499.5);

// Salaries are due on the 5th of the next month; the rest on their own day.
const rent = { id: "rent", dueDay: 1 };
assert.equal(dueOn({ id: "payroll", dueDay: 5 }, "2026-12"), "2027-01-05");
assert.equal(dueOn(rent, "2026-12"), "2026-12-01");
assert.equal(dueOn({ id: "x", dueDay: 31 }, "2027-02"), "2027-02-28");
// In January, December's unpaid salaries are still waiting; its paid rent is not.
assert.deepEqual(
  carriedObligations(base.obligations, [...base.bills, advance], "2027-01").map((o) => [o.id, o.month, o.due]),
  [["payroll", "2026-12", 3000]]
);

const loan = { id: "x", category: "other", amount: 1000, startMonth: "2026-10", endMonth: "2027-02" };
const paidLoan = { ...older, obligationId: "x", cashAt: null };
assert.equal(remainingCommitment(loan, [], "2026-12"), 3000);
assert.equal(remainingCommitment(loan, [{ ...paidLoan, billDate: "2026-12-01" }], "2026-12"), 2000);
assert.equal(remainingCommitment(loan, [{ ...paidLoan, billDate: "2026-11-01" }], "2026-12"), 3000);
assert.equal(remainingCommitment(loan, [], "2026-01"), 5000);
assert.equal(remainingCommitment(loan, [], "2027-03"), 0);
assert.equal(remainingCommitment({ ...loan, endMonth: null }, [], "2026-12"), 0);

assert.equal(shiftMonth("2026-01", -1), "2025-12");
assert.equal(shiftMonth("2026-12", 1), "2027-01");

const split = splitInstallments(10000, 3, "2026-12-31");
assert.deepEqual(split, [
  { dueDate: "2026-12-31", amount: 3333 },
  { dueDate: "2027-01-31", amount: 3333 },
  { dueDate: "2027-02-28", amount: 3334 },
]);
assert.equal(areInstallmentsEqual(split), true);
assert.equal(areInstallmentsEqual([{ amount: 5000 }, { amount: 2000 }]), false);

assert.equal(areInstallmentsEqual([{ amount: 5000 }, { amount: 5001 }, { amount: 5000 }]), false);

// Piastres stay exact: a plain float sum of these is 0.30000000000000004 and 99.99999999999857.
assert.equal(sumMoney([{ amount: 0.1 }, { amount: 0.2 }]), 0.3);
assert.equal(sumMoney(Array(1000).fill({ amount: 0.1 })), 100);
for (const [total, count] of [[100.01, 3], [99999.99, 7], [1234.5, 12], [10, 10]]) {
  assert.equal(sumMoney(splitInstallments(total, count, "2026-01-31")), total);
}

// Two installments in one month are one client; an empty selected month is still listed.
const due = (...dates: string[]) => ({ installments: dates.map((dueDate) => ({ dueDate })) });
assert.deepEqual(
  installmentMonths([due("2027-01-01", "2027-01-31"), due("2026-12-31", "2027-01-05")], "2026-11"),
  [
    { month: "2026-11", clients: 0 },
    { month: "2026-12", clients: 1 },
    { month: "2027-01", clients: 2 },
  ]
);

console.log("✓ finance summary and installment schedule");
