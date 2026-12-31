import type { FinanceInstallment } from "@/types/finance";

export const PAYROLL_OBLIGATION_ID = "payroll";

/** Same day next month, or the month's last day when that day does not exist. */
function addMonths(date: string, months: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(day, lastDay)))
    .toISOString()
    .slice(0, 10);
}

/** Equal monthly installments; the last one absorbs the rounding difference. */
export function splitInstallments(
  total: number,
  count: number,
  firstDate: string
): { dueDate: string; amount: number }[] {
  const each = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) => ({
    dueDate: addMonths(firstDate, index),
    amount:
      index === count - 1
        ? Math.round((total - each * (count - 1)) * 100) / 100
        : each,
  }));
}

/** A last installment that only absorbs rounding still counts as equal. */
export function areInstallmentsEqual(items: Pick<FinanceInstallment, "amount">[]) {
  const [first, ...rest] = items.map((item) => item.amount);
  const last = rest.pop() ?? first;
  return (
    rest.every((amount) => amount === first) && Math.abs(last - first) < items.length
  );
}

/** Adds in whole piastres, so 0.1 + 0.2 is exactly 0.3. */
export function sumMoney(rows: { amount: number }[]): number {
  return rows.reduce((total, row) => total + Math.round(row.amount * 100), 0) / 100;
}

/** Months that have installments, oldest first, with how many clients owe in each. */
export function installmentMonths(
  contracts: { installments: Pick<FinanceInstallment, "dueDate">[] }[],
  selected: string
): { month: string; clients: number }[] {
  // The selected month is always listed, even with nothing due in it.
  const counts = new Map([[selected, 0]]);
  for (const contract of contracts) {
    const months = contract.installments.map((item) => item.dueDate.slice(0, 7));
    for (const month of new Set(months)) {
      counts.set(month, (counts.get(month) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([month, clients]) => ({ month, clients }))
    .sort((a, b) => a.month.localeCompare(b.month));
}

/** Latin digits in both languages, like the CRM pages; keeps piastres when there are any. */
export function formatMoney(amount: number, locale: string): string {
  return new Intl.NumberFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-EG", {
    style: "currency",
    currency: "EGP",
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

export function shiftMonth(month: string, delta: number): string {
  return addMonths(`${month}-01`, delta).slice(0, 7);
}

export function formatMonth(
  month: string,
  locale: string,
  style: "long" | "short" = "long"
): string {
  return new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    month: style,
    ...(style === "long" ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}
