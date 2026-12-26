"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import { financeApi, type BillInput } from "@/api/finance.api";
import type { RunSave } from "@/components/accounts/accounts-workspace";
import { ClientPicker, type PickedClient } from "@/components/accounts/client-picker";
import {
  BillFileField,
  CategoryField,
  Field,
  FormDialog,
  MoneyInput,
  PaymentFields,
  readPayment,
} from "@/components/accounts/form-dialog";
import { AdvanceDialog } from "@/components/accounts/advance-dialog";
import { BillViewDialog } from "@/components/accounts/bill-view-dialog";
import { ReportDialog } from "@/components/accounts/report-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useTranslation } from "@/hooks/use-translation";
import {
  formatMoney,
  formatMonth,
  splitInstallments,
  sumMoney,
} from "@/lib/finance-schedule";
import { billName, obligationName } from "@/lib/finance-statement";
import { readFileBase64 } from "@/services/work/work-projects.service";
import type {
  ExpenseCategory,
  FinanceBill,
  FinanceContract,
  FinanceInstallment,
  FinanceObligation,
  FinanceOverview,
} from "@/types/finance";

export type AccountDialog =
  | { kind: "cash" }
  | { kind: "report" }
  | { kind: "advance" }
  | { kind: "collect"; client: string; item: FinanceInstallment }
  | { kind: "contract"; contract?: FinanceContract }
  | { kind: "obligation"; obligation?: FinanceObligation }
  | { kind: "payObligation"; obligation: FinanceObligation }
  | { kind: "bill"; bill?: FinanceBill }
  | { kind: "payBill"; bill: FinanceBill }
  | { kind: "viewBill"; bill: FinanceBill };

export interface DialogProps {
  data: FinanceOverview;
  run: RunSave;
  onClose: () => void;
}

const MB = 1024 * 1024;

export function AccountDialogs({
  dialog,
  ...props
}: { dialog: AccountDialog } & DialogProps) {
  const { t, locale } = useTranslation();
  const { data, run, onClose } = props;

  switch (dialog.kind) {
    case "report":
      return <ReportDialog data={data} onClose={onClose} />;
    case "viewBill":
      return <BillViewDialog bill={dialog.bill} today={data.today} onClose={onClose} />;
    case "advance":
      return <AdvanceDialog {...props} />;
    case "cash":
      return (
        <FormDialog
          title={t("accounts.cashSet")}
          description={t("accounts.cashHint")}
          onClose={onClose}
          onSubmit={(form) => run(financeApi.countCash(Number(form.get("amount"))))}
        >
          <MoneyInput
            label={t("accounts.amount")}
            name="amount"
            min={0}
            defaultValue={
              data.summary.cash === null ? "" : Math.max(data.summary.cash, 0)
            }
          />
        </FormDialog>
      );
    case "collect":
      return (
        <FormDialog
          title={`${dialog.client} · ${formatMoney(dialog.item.amount, locale)}`}
          onClose={onClose}
          onSubmit={(form) =>
            run(financeApi.payInstallment(dialog.item.id, readPayment(form)))
          }
        >
          <PaymentFields data={data} spends={false} />
        </FormDialog>
      );
    case "payBill":
      return (
        <FormDialog
          title={`${billName(dialog.bill, t)} · ${formatMoney(dialog.bill.amount, locale)}`}
          onClose={onClose}
          onSubmit={(form) => run(financeApi.payBill(dialog.bill.id, readPayment(form)))}
        >
          <PaymentFields data={data} />
        </FormDialog>
      );
    case "contract":
      return <ContractDialog contract={dialog.contract} {...props} />;
    case "obligation":
      return <ObligationDialog obligation={dialog.obligation} {...props} />;
    case "payObligation":
      return <BillDialog obligation={dialog.obligation} {...props} />;
    case "bill":
      return <BillDialog bill={dialog.bill} {...props} />;
  }
}

/** Adds or edits an expense. With `obligation`, records its payment for the shown month. */
function BillDialog({
  bill,
  obligation,
  data,
  run,
  onClose,
}: { bill?: FinanceBill; obligation?: FinanceObligation } & DialogProps) {
  const { t, locale } = useTranslation();
  const { today } = data;
  // A payment belongs to the month it is for, even when it is paid in the next one.
  const month = obligation?.month ?? data.month;
  const isObligation = Boolean(obligation || bill?.obligationId || bill?.employeeId);

  async function submit(form: FormData) {
    const picked = form.get("file");
    let file: BillInput["file"];
    if (picked instanceof File && picked.size > 0) {
      const isImage = picked.type.startsWith("image/");
      if (picked.size > (isImage ? 5 : 10) * MB) {
        toast.error(t("accounts.fileTooLarge"));
        return false;
      }
      file = {
        fileName: picked.name,
        mimeType: picked.type || "application/pdf",
        dataBase64: await readFileBase64(picked),
      };
    }
    const input: BillInput = {
      name: obligation ? obligationName(obligation, t) : String(form.get("name") ?? ""),
      category:
        obligation?.category ??
        ((form.get("category") ?? bill?.category) as ExpenseCategory),
      amount: Number(form.get("amount")),
      billDate: obligation ? `${month}-01` : String(form.get("billDate") ?? ""),
      file,
    };
    return run(
      bill
        ? financeApi.updateBill(bill.id, input)
        : financeApi.createBill({
            ...input,
            ...readPayment(form),
            obligationId: obligation?.id,
          })
    );
  }

  return (
    <FormDialog
      title={
        obligation
          ? `${obligationName(obligation, t)} · ${formatMonth(month, locale)}`
          : bill
            ? `${t("common.edit")} · ${billName(bill, t)}`
            : t("accounts.addBill")
      }
      description={bill || obligation ? undefined : t("accounts.billHint")}
      onClose={onClose}
      onSubmit={submit}
    >
      {isObligation ? null : (
        <Field
          label={t("accounts.billName")}
          name="name"
          defaultValue={bill?.name}
          maxLength={160}
          required
        />
      )}
      <MoneyInput
        label={t("accounts.amount")}
        name="amount"
        defaultValue={bill?.amount ?? obligation?.due}
      />
      {isObligation ? null : (
        <>
          <CategoryField value={bill?.category} />
          <Field
            label={t("accounts.billDate")}
            name="billDate"
            type="date"
            defaultValue={
              bill?.billDate ?? (today.startsWith(month) ? today : `${month}-01`)
            }
            required
          />
        </>
      )}
      {bill ? null : <PaymentFields data={data} optional={!obligation} />}
      <BillFileField
        label={
          bill?.fileName
            ? t("accounts.replaceFile", { name: bill.fileName })
            : `${t("accounts.file")} (${t("common.optional")})`
        }
      />
    </FormDialog>
  );
}

function ObligationDialog({
  obligation,
  data,
  run,
  onClose,
}: { obligation?: FinanceObligation } & DialogProps) {
  const { t } = useTranslation();

  async function submit(form: FormData) {
    const startMonth = String(form.get("startMonth"));
    const endMonth = String(form.get("endMonth")) || null;
    if (endMonth && endMonth < startMonth) {
      toast.error(t("accounts.endBeforeStart"));
      return false;
    }
    return run(
      financeApi.saveObligation(obligation?.id, {
        name: String(form.get("name")),
        category: form.get("category") as ExpenseCategory,
        amount: Number(form.get("amount")),
        startMonth,
        endMonth,
        dueDay: Number(form.get("dueDay")),
      })
    );
  }

  return (
    <FormDialog
      title={t(obligation ? "accounts.editObligation" : "accounts.addObligation")}
      onClose={onClose}
      onSubmit={submit}
    >
      <Field
        label={t("accounts.name")}
        name="name"
        defaultValue={obligation?.name}
        maxLength={160}
        required
      />
      <MoneyInput
        label={t("accounts.monthly")}
        name="amount"
        defaultValue={obligation?.amount}
      />
      <Field
        label={t("accounts.dueDay")}
        name="dueDay"
        type="number"
        min={1}
        max={31}
        step={1}
        inputMode="numeric"
        defaultValue={obligation?.dueDay ?? 1}
        required
      />
      <CategoryField value={obligation?.category} />
      <div className="grid items-end gap-4 sm:grid-cols-2">
        <Field
          label={t("accounts.startMonth")}
          name="startMonth"
          type="month"
          placeholder="YYYY-MM"
          pattern="\d{4}-\d{2}"
          defaultValue={obligation?.startMonth ?? data.month}
          required
        />
        <Field
          label={t("accounts.endMonth")}
          name="endMonth"
          type="month"
          placeholder="YYYY-MM"
          pattern="\d{4}-\d{2}"
          defaultValue={obligation?.endMonth ?? ""}
        />
      </div>
    </FormDialog>
  );
}

interface DraftRow {
  key: string;
  id?: string;
  dueDate: string;
  amount: string;
  paid: boolean;
}

function ContractDialog({
  contract,
  data,
  run,
  onClose,
}: { contract?: FinanceContract } & DialogProps) {
  const { t, locale } = useTranslation();
  const [client, setClient] = useState<PickedClient>({
    leadId: contract?.leadId ?? null,
    name: contract?.clientName ?? "",
  });
  const [rows, setRows] = useState<DraftRow[]>(
    () =>
      contract?.installments.map((item) => ({
        key: item.id,
        id: item.id,
        dueDate: item.dueDate,
        amount: String(item.amount),
        paid: Boolean(item.paidOn),
      })) ?? []
  );
  const [total, setTotal] = useState("");
  const [count, setCount] = useState("");
  const [firstDate, setFirstDate] = useState(data.today);

  const canSplit =
    Number(total) >= Number(count) &&
    Number.isInteger(Number(count)) &&
    Number(count) >= 1 &&
    Number(count) <= 240 &&
    Boolean(firstDate);

  const newRow = (dueDate: string, amount: string): DraftRow => ({
    key: crypto.randomUUID(),
    dueDate,
    amount,
    paid: false,
  });

  function patch(key: string, change: Partial<DraftRow>) {
    setRows((list) => list.map((row) => (row.key === key ? { ...row, ...change } : row)));
  }

  async function submit(form: FormData) {
    if (!rows.length || rows.some((row) => !row.dueDate || !(Number(row.amount) > 0))) {
      toast.error(t("accounts.installmentInvalid"));
      return false;
    }
    return run(
      financeApi.saveContract(contract?.id, {
        leadId: client.leadId,
        clientName: client.name,
        description: String(form.get("description")),
        installments: rows.map((row) => ({
          id: row.id,
          dueDate: row.dueDate,
          amount: Number(row.amount),
        })),
      })
    );
  }

  return (
    <FormDialog
      title={t(contract ? "accounts.editContract" : "accounts.addContract")}
      className="sm:max-w-xl"
      onClose={onClose}
      onSubmit={submit}
    >
      <ClientPicker value={client} onChange={setClient} />
      <Field
        label={`${t("accounts.description")} (${t("common.optional")})`}
        name="description"
        defaultValue={contract?.description}
        maxLength={1000}
      />
      {contract ? null : (
        <section className="space-y-3 rounded-xl border border-border/70 bg-muted/10 p-4">
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Field
              label={t("accounts.contractTotal")}
              name="total"
              type="number"
              min={1}
              step="any"
              value={total}
              onChange={(event) => setTotal(event.target.value)}
            />
            <Field
              label={t("accounts.count")}
              name="count"
              type="number"
              min={1}
              max={240}
              value={count}
              onChange={(event) => setCount(event.target.value)}
            />
            <Field
              label={t("accounts.firstDate")}
              name="firstDate"
              type="date"
              value={firstDate}
              onChange={(event) => setFirstDate(event.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={!canSplit}
            onClick={() =>
              setRows(
                splitInstallments(Number(total), Number(count), firstDate).map((item) =>
                  newRow(item.dueDate, String(item.amount))
                )
              )
            }
          >
            {t("accounts.split")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("accounts.splitHint")}</p>
        </section>
      )}
      <ul className="grid gap-2">
        {rows.map((row, index) => (
          <li key={row.key} className="flex items-center gap-2">
            <span className="w-6 text-xs tabular-nums text-muted-foreground">
              {index + 1}
            </span>
            <Input
              type="date"
              aria-label={`${t("common.date")} ${index + 1}`}
              value={row.dueDate}
              disabled={row.paid}
              onChange={(event) => patch(row.key, { dueDate: event.target.value })}
            />
            <Input
              type="number"
              min={0.01}
              step="any"
              aria-label={`${t("accounts.amount")} ${index + 1}`}
              value={row.amount}
              disabled={row.paid}
              onChange={(event) => patch(row.key, { amount: event.target.value })}
            />
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="shrink-0"
              disabled={row.paid}
              aria-label={`${t("common.remove")} ${index + 1}`}
              onClick={() => setRows((list) => list.filter((r) => r.key !== row.key))}
            >
              <X className="h-4 w-4" />
            </Button>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setRows((list) => [...list, newRow("", "")])}
        >
          <Plus className="h-4 w-4" />
          {t("accounts.addInstallment")}
        </Button>
        <span className="text-sm font-semibold tabular-nums">
          {formatMoney(
            sumMoney(rows.map((row) => ({ amount: Number(row.amount) || 0 }))),
            locale
          )}
        </span>
      </div>
    </FormDialog>
  );
}
