import type { TranslationPath } from "@/i18n";
import { PAYROLL_OBLIGATION_ID, sumMoney } from "@/lib/finance-schedule";
import type { FinanceBill, FinanceObligation, FinanceOverview } from "@/types/finance";

export type Translate = (
  path: TranslationPath,
  vars?: Record<string, string | number>
) => string;

export interface StatementRow {
  id: string;
  label: string;
  amount: number;
  note?: string;
  waiting?: boolean;
}

export function obligationName(item: FinanceObligation, t: Translate): string {
  return item.id === PAYROLL_OBLIGATION_ID ? t("accounts.payroll") : item.name;
}

export function dueLabel(item: FinanceObligation, t: Translate): string {
  return t("accounts.dueOn", { date: `\u200e${item.dueOn}\u200e` });
}

export function billName(bill: FinanceBill, t: Translate): string {
  return bill.employeeId ? t("accounts.advance.of", { name: bill.name }) : bill.name;
}

/** The month's four lists, shared by the page and its PDF so they can never disagree. */
export function buildStatement(data: FinanceOverview, t: Translate) {
  const { month } = data;
  const monthBills = data.bills.filter(
    // An advance not handed over yet is not an expense: the salary is still whole.
    (bill) => bill.billDate.startsWith(month) && (bill.paidOn || !bill.employeeId)
  );
  const recorded = new Set(monthBills.map((bill) => bill.obligationId));
  const planned = data.obligations.filter(
    (item) => item.active && !recorded.has(item.id)
  );

  const installments = data.contracts.flatMap((contract) =>
    contract.installments.map((item) => ({
      ...item,
      label: contract.clientName,
    }))
  );
  const income: StatementRow[] = installments
    .filter((item) => item.paidOn?.startsWith(month))
    .map((item) => ({ ...item, note: t("accounts.collected") }));
  /** Due this month but not collected, so it is not income yet. */
  const waiting: StatementRow[] = installments
    .filter((item) => !item.paidOn && item.dueDate.startsWith(month))
    .map((item) => ({ ...item, note: t("accounts.waiting"), waiting: true }));
  const expenses: StatementRow[] = [
    ...planned.map((item) => ({
      id: item.id,
      label: obligationName(item, t),
      amount: item.due,
      note: dueLabel(item, t),
    })),
    ...monthBills.map((bill) => ({
      id: bill.id,
      label: billName(bill, t),
      amount: bill.amount,
      note: bill.paidOn ? t("accounts.paid") : undefined,
    })),
  ];
  const assets: StatementRow[] = data.contracts
    .map((contract) => ({
      id: contract.id,
      label: contract.clientName,
      amount: sumMoney(contract.installments.filter((item) => !item.paidOn)),
    }))
    .filter((row) => row.amount > 0);
  const liabilities: StatementRow[] = [
    ...data.obligations
      .filter((item) => item.remaining > 0)
      .map((item) => ({
        id: item.id,
        label: obligationName(item, t),
        amount: item.remaining,
        note: `\u200e${item.endMonth}\u200e`,
      })),
    ...data.bills
      .filter((bill) => !bill.paidOn && !bill.employeeId)
      .map((bill) => ({ id: bill.id, label: bill.name, amount: bill.amount })),
  ];
  return { planned, income, waiting, expenses, assets, liabilities };
}
