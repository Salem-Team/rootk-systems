import { api } from "@/api/http";
import { API_ROUTES, toQuery } from "@/api/routes";
import { getHttpClient } from "@/lib/http-client";
import type {
  AdvanceOptions,
  ExpenseCategory,
  FinanceClient,
  FinanceOverview,
} from "@/types/finance";

const routes = API_ROUTES.finance;
type Saved = { id: string } | null;

export interface PaymentInput {
  paidOn: string | null;
  /** The last cash count already included this payment, so the cash must not move. */
  alreadyInCash?: boolean;
}

export interface BillInput {
  name: string;
  category: ExpenseCategory;
  amount: number;
  billDate: string;
  file?: { fileName: string; mimeType: string; dataBase64: string };
}

export interface ContractInput {
  leadId: string | null;
  clientName: string;
  description: string;
  installments: { id?: string; dueDate: string; amount: number }[];
}

export interface ObligationInput {
  name: string;
  category: ExpenseCategory;
  amount: number;
  startMonth: string;
  endMonth: string | null;
  dueDay: number;
}

export const financeApi = {
  overview: (month?: string) =>
    api.get<FinanceOverview | null>(`${routes.root}${toQuery({ month })}`, null),
  clients: () => api.getList<FinanceClient>(routes.clients),
  saveContract: (id: string | undefined, input: ContractInput) =>
    id
      ? api.patch<Saved>(`${routes.contracts}/${id}`, input, null)
      : api.post<Saved>(routes.contracts, input, null),
  deleteContract: (id: string) => api.delete<Saved>(`${routes.contracts}/${id}`, null),
  payInstallment: (id: string, input: PaymentInput) =>
    api.patch<Saved>(routes.installmentPayment(id), input, null),
  saveObligation: (id: string | undefined, input: ObligationInput) =>
    id
      ? api.patch<Saved>(`${routes.obligations}/${id}`, input, null)
      : api.post<Saved>(routes.obligations, input, null),
  deleteObligation: (id: string) =>
    api.delete<Saved>(`${routes.obligations}/${id}`, null),
  createBill: (input: BillInput & PaymentInput & { obligationId?: string }) =>
    api.post<Saved>(routes.bills, input, null),
  updateBill: (id: string, input: BillInput) =>
    api.patch<Saved>(`${routes.bills}/${id}`, input, null),
  payBill: (id: string, input: PaymentInput) =>
    api.patch<Saved>(routes.billPayment(id), input, null),
  deleteBill: (id: string) => api.delete<Saved>(`${routes.bills}/${id}`, null),
  billFile: (id: string) => getHttpClient().requestBlob(routes.billFile(id)),
  advanceOptions: (month: string) =>
    api.get<AdvanceOptions | null>(`${routes.advances}${toQuery({ month })}`, null),
  createAdvance: (
    input: PaymentInput & { employeeId: string; amount: number; deductMonth: string }
  ) => api.post<Saved>(routes.advances, input, null),
  step: (id: string, way: "undo" | "redo") =>
    api.post<Saved>(routes.change(id, way), {}, null),
  countCash: (amount: number) => api.post<Saved>(routes.cash, { amount }, null),
};
