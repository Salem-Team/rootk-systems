"use client";

import { useEffect, useState } from "react";
import { financeApi } from "@/api/finance.api";
import type { DialogProps } from "@/components/accounts/account-dialogs";
import {
  Field,
  FormDialog,
  MoneyInput,
  PaymentFields,
  readPayment,
} from "@/components/accounts/form-dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney, formatMonth } from "@/lib/finance-schedule";
import type { AdvanceOptions } from "@/types/finance";
import { toast } from "sonner";

/** Cash given to an employee now and taken off that month's salary. */
export function AdvanceDialog({ data, run, onClose }: DialogProps) {
  const { t, dir, locale } = useTranslation();
  const [month, setMonth] = useState(data.month);
  const [employeeId, setEmployeeId] = useState("");
  const [options, setOptions] = useState<AdvanceOptions | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    let mounted = true;
    setOptions(null);
    void financeApi.advanceOptions(month).then((res) => {
      if (!mounted) return;
      setOptions(res.data);
      setFailed(!res.success);
    });
    return () => {
      mounted = false;
    };
  }, [month]);

  const employee = options?.employees.find((row) => row.id === employeeId);
  const label = formatMonth(month || data.month, locale);
  const hint = failed
    ? t("accounts.errors.failed")
    : options?.closed
      ? t("accounts.advance.closed", { month: label })
      : options && !options.employees.length
        ? t("accounts.advance.noSalaries")
        : employee
          ? t("accounts.advance.left", {
              amount: formatMoney(employee.left, locale),
              month: label,
            })
          : "";

  async function submit(form: FormData) {
    if (!employee || options?.closed) {
      toast.error(hint || t("accounts.advance.pick"));
      return false;
    }
    const amount = Number(form.get("amount"));
    if (amount > employee.left) {
      toast.error(hint);
      return false;
    }
    return run(
      financeApi.createAdvance({
        ...readPayment(form),
        employeeId,
        amount,
        deductMonth: month,
      })
    );
  }

  return (
    <FormDialog
      title={t("accounts.advance.add")}
      description={t("accounts.advance.hint")}
      onClose={onClose}
      onSubmit={submit}
    >
      <div className="space-y-2">
        <Label htmlFor="accounts-employee">{t("accounts.advance.employee")}</Label>
        <Select value={employeeId} onValueChange={setEmployeeId} dir={dir}>
          <SelectTrigger id="accounts-employee" className="h-11">
            <SelectValue placeholder={t("accounts.advance.pick")} />
          </SelectTrigger>
          <SelectContent>
            {(options?.employees ?? []).map((row) => (
              <SelectItem key={row.id} value={row.id}>
                {row.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <MoneyInput label={t("accounts.amount")} name="amount" />
      <PaymentFields data={data} />
      <Field
        label={t("accounts.advance.month")}
        name="deductMonth"
        type="month"
        placeholder="YYYY-MM"
        pattern="\d{4}-\d{2}"
        value={month}
        onChange={(event) => setMonth(event.target.value)}
        required
      />
      <p role="status" className="min-h-5 text-sm text-muted-foreground">
        {hint}
      </p>
    </FormDialog>
  );
}
