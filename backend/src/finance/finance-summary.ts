/** Pure money math for the accounts page. Amounts are EGP; months are `YYYY-MM`. */

export const PAYROLL_OBLIGATION_ID = "payroll";

export interface SummaryInput {
  month: string;
  /** Cairo date, `YYYY-MM-DD`. */
  today: string;
  installments: {
    amount: number;
    dueDate: string;
    paidAt: Date | null;
    cashAt: Date | null;
  }[];
  obligations: {
    id: string;
    category: string;
    amount: number;
    startMonth: string;
    endMonth: string | null;
  }[];
  bills: {
    amount: number;
    category: string;
    billDate: string;
    paidAt: Date | null;
    cashAt: Date | null;
    obligationId: string | null;
    /** Payroll month a salary advance comes off. */
    deductMonth?: string | null;
  }[];
  cashCount: { amount: number; countedAt: Date } | null;
}

type Ledger = Pick<SummaryInput, "installments" | "obligations" | "bills">;

const cairoFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function cairoDate(value: Date): string {
  return cairoFormat.format(value);
}

export function isActiveInMonth(
  item: { startMonth: string; endMonth: string | null },
  month: string
): boolean {
  return item.startMonth <= month && (!item.endMonth || month <= item.endMonth);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** Adds in whole piastres, so long lists never drift by a fraction. */
const sum = (rows: { amount: number }[]) =>
  rows.reduce((total, row) => total + Math.round(row.amount * 100), 0) / 100;

/** Salaries still to pay are what is left after the month's advances. */
export function dueInMonth(
  obligation: { id: string; amount: number },
  bills: { amount: number; deductMonth?: string | null }[],
  month: string
): number {
  if (obligation.id !== PAYROLL_OBLIGATION_ID) return obligation.amount;
  const advances = sum(bills.filter((b) => b.deductMonth === month));
  return Math.max(0, round2(obligation.amount - advances));
}

/** The month's real expenses: what was recorded, plus fixed obligations not recorded yet. */
function monthExpenses(ledger: Ledger, month: string) {
  const recorded = ledger.bills.filter((b) => b.billDate.startsWith(month));
  // A recorded payment replaces the planned amount, so nothing counts twice.
  const recordedIds = new Set(recorded.map((b) => b.obligationId));
  const active = ledger.obligations.filter((o) => isActiveInMonth(o, month));
  const planned = active
    .filter((o) => !recordedIds.has(o.id))
    .map((o) => ({ ...o, amount: dueInMonth(o, ledger.bills, month) }));
  return { active, recorded, planned };
}

export function monthTotals(ledger: Ledger, month: string) {
  const { recorded, planned } = monthExpenses(ledger, month);
  const income = sum(ledger.installments.filter((i) => i.dueDate.startsWith(month)));
  const expenses = round2(sum(recorded) + sum(planned));
  return {
    month,
    income,
    collected: sum(
      ledger.installments.filter(
        (i) => i.paidAt && cairoDate(i.paidAt).startsWith(month)
      )
    ),
    expenses,
    profit: round2(income - expenses),
  };
}

/** January to December of the month's year. */
export function yearTrend(ledger: Ledger, month: string) {
  const year = month.slice(0, 4);
  return Array.from({ length: 12 }, (_, index) =>
    monthTotals(ledger, `${year}-${String(index + 1).padStart(2, "0")}`)
  );
}

/** What is left on an obligation that ends, from this month on. Ongoing ones have no total. */
export function remainingCommitment(
  obligation: Ledger["obligations"][number],
  bills: Ledger["bills"],
  currentMonth: string
): number {
  if (!obligation.endMonth) return 0;
  const from =
    obligation.startMonth > currentMonth ? obligation.startMonth : currentMonth;
  const index = (month: string) =>
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7));
  const months = Math.max(0, index(obligation.endMonth) - index(from) + 1);
  const recorded = bills.filter(
    (b) =>
      b.obligationId === obligation.id &&
      b.billDate.slice(0, 7) >= from &&
      b.billDate.slice(0, 7) <= obligation.endMonth!
  ).length;
  return round2(Math.max(0, months - recorded) * obligation.amount);
}

export function summarizeFinance(input: SummaryInput) {
  const { month, today, installments, bills, cashCount } = input;
  const { active, recorded, planned } = monthExpenses(input, month);
  const { income, collected, expenses, profit } = monthTotals(input, month);
  const unpaid = installments.filter((i) => !i.paidAt);

  const spent = [...recorded, ...planned];

  const sinceCount = (row: { cashAt: Date | null }) =>
    Boolean(cashCount && row.cashAt && row.cashAt > cashCount.countedAt);

  return {
    income,
    collected,
    fixedObligations: sum(active),
    expenses,
    expensesPaid: sum(recorded.filter((b) => b.paidAt)),
    profit,
    /** Percent of income; null when the month has no income. */
    margin: income > 0 ? round2((profit / income) * 100) : null,
    yearlyProfit: round2(profit * 12),
    cash: cashCount
      ? round2(
          cashCount.amount +
            sum(installments.filter(sinceCount)) -
            sum(bills.filter(sinceCount))
        )
      : null,
    cashCountedOn: cashCount ? cairoDate(cashCount.countedAt) : null,
    receivable: sum(unpaid),
    overdue: sum(unpaid.filter((i) => i.dueDate < today)),
    byCategory: [...new Set(spent.map((row) => row.category))]
      .map((category) => ({
        category,
        amount: sum(spent.filter((row) => row.category === category)),
      }))
      .sort((a, b) => b.amount - a.amount),
  };
}
