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
  active: boolean;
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
}

export interface FinanceMonth {
  month: string;
  income: number;
  collected: number;
  expenses: number;
  profit: number;
}

export interface FinanceOverview {
  month: string;
  today: string;
  summary: {
    income: number;
    collected: number;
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
  bills: FinanceBill[];
}
