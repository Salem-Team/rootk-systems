export const EXPENSE_CATEGORIES = [
  "salaries",
  "rent",
  "software",
  "marketing",
  "equipment",
  "transport",
  "taxes",
  "other",
] as const;

export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface FinanceClient {
  id: string;
  name: string;
  companyName: string;
  phone: string;
}

export interface FinanceInstallment {
  id: string;
  dueDate: string;
  amount: number;
  paidOn: string | null;
}

export interface FinanceContract {
  id: string;
  /** CRM client id; null when the name was typed by hand. */
  leadId: string | null;
  clientName: string;
  description: string;
  installments: FinanceInstallment[];
}

export interface FinanceObligation {
  /** `payroll` is the live salaries row; it is not editable here. */
  id: string;
  name: string;
  category: ExpenseCategory;
  amount: number;
  startMonth: string;
  endMonth: string | null;
  dueDay: number;
  /** The month `due` and `dueOn` are for. */
  month: string;
  dueOn: string;
  active: boolean;
  /** This month's amount; for salaries, what is left after advances. */
  due: number;
  /** Left to pay until `endMonth`; 0 for ongoing obligations. */
  remaining: number;
}

export interface FinanceBill {
  id: string;
  name: string;
  category: ExpenseCategory;
  amount: number;
  billDate: string;
  paidOn: string | null;
  obligationId: string | null;
  fileName: string | null;
  /** Set for a salary advance: who took it and the payroll month it comes off. */
  employeeId: string | null;
  deductMonth: string | null;
}

/** One saved action that can be undone or redone. */
export interface FinanceChange {
  id: string;
  kind: string;
  label: string;
  amount: number | null;
}

export interface AdvanceOptions {
  /** That month's salaries are already paid or approved. */
  closed: boolean;
  employees: { id: string; name: string; left: number }[];
}

export interface FinanceMonth {
  month: string;
  /** Collected this month. */
  income: number;
  /** Due this month and not collected yet. */
  expected: number;
  expenses: number;
  profit: number;
}

export interface FinanceOverview {
  undo: FinanceChange | null;
  redo: FinanceChange | null;
  month: string;
  today: string;
  summary: {
    income: number;
    expected: number;
    fixedObligations: number;
    expenses: number;
    expensesPaid: number;
    profit: number;
    margin: number | null;
    yearlyProfit: number;
    cash: number | null;
    cashCountedOn: string | null;
    receivable: number;
    overdue: number;
    byCategory: { category: ExpenseCategory; amount: number }[];
  };
  trend: FinanceMonth[];
  contracts: FinanceContract[];
  obligations: FinanceObligation[];
  /** Last month's obligations with no payment recorded. */
  carried: FinanceObligation[];
  bills: FinanceBill[];
}
