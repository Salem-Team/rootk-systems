"use client";

import {
  useRef,
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { Loader2, Upload } from "lucide-react";
import type { PaymentInput } from "@/api/finance.api";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney } from "@/lib/finance-schedule";
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type FinanceOverview,
} from "@/types/finance";

/** Mount it to open it; `onSubmit` resolves true once saved. */
export function FormDialog({
  title,
  description,
  submitLabel,
  onClose,
  onSubmit,
  children,
  className,
}: {
  title: string;
  description?: string;
  submitLabel?: string;
  onClose: () => void;
  onSubmit: (form: FormData) => Promise<boolean>;
  children: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  // State lags a render behind; the ref stops a double click from saving twice.
  const saving = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      if (await onSubmit(new FormData(event.currentTarget))) onClose();
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !saving.current && onClose()}>
      <DialogContent
        className={className}
        {...(description ? {} : { "aria-describedby": undefined })}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : null}
        </DialogHeader>
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col gap-4">
          <DialogBody className="grid grid-cols-1 content-start gap-4 p-1">{children}</DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="animate-spin" /> : null}
              {submitLabel ?? t("common.save")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Field({
  label,
  name,
  ...props
}: { label: string; name: string } & ComponentProps<typeof Input>) {
  return (
    <div className="space-y-2">
      <Label htmlFor={`accounts-${name}`}>{label}</Label>
      <Input id={`accounts-${name}`} name={name} {...props} />
    </div>
  );
}

export function MoneyInput(props: ComponentProps<typeof Field>) {
  return (
    <Field
      type="number"
      min={0.01}
      max={100000000000}
      step="any"
      inputMode="decimal"
      required
      {...props}
    />
  );
}

export function CategoryField({ value }: { value?: ExpenseCategory }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<ExpenseCategory>(value ?? "other");
  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="text-[13px] font-medium">{t("accounts.categoryLabel")}</legend>
      <div className="flex flex-wrap gap-1.5">
        {EXPENSE_CATEGORIES.map((category) => (
          <label
            key={category}
            className="cursor-pointer rounded-lg border border-border bg-card px-3 py-2 text-[13px] font-medium transition-colors hover:bg-accent has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2"
          >
            <input
              type="radio"
              name="category"
              value={category}
              checked={selected === category}
              onChange={() => setSelected(category)}
              className="sr-only"
            />
            {t(`accounts.category.${category}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** The browser's own file control shows English text, so a label stands in for it. */
export function BillFileField({ label }: { label: string }) {
  const { t } = useTranslation();
  const [fileName, setFileName] = useState("");
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-4 text-sm transition-colors hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
      <Upload className="h-5 w-5 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="block truncate text-xs text-muted-foreground">
          {fileName || t("accounts.fileHint")}
        </span>
      </span>
      <input
        name="file"
        type="file"
        accept="application/pdf,image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={(event) => setFileName(event.target.files?.[0]?.name ?? "")}
      />
    </label>
  );
}

/** Payment date. Asks about the cash only when the last count may already include it. */
export function PaymentFields({
  data,
  optional = false,
  spends = true,
}: {
  data: FinanceOverview;
  optional?: boolean;
  /** False when the money comes in. */
  spends?: boolean;
}) {
  const { t, locale } = useTranslation();
  const { today } = data;
  const [paidOn, setPaidOn] = useState(today);
  const countedOn = data.summary.cashCountedOn;
  const maybeCounted =
    paidOn !== "" && paidOn !== today && countedOn !== null && paidOn <= countedOn;

  return (
    <>
      <Field
        label={t(optional ? "accounts.paidOn" : "accounts.paymentDate")}
        name="paidOn"
        type="date"
        value={paidOn}
        max={today}
        required={!optional}
        onChange={(event) => setPaidOn(event.target.value)}
      />
      {spends && data.summary.cash !== null ? (
        <p className="text-sm text-muted-foreground">
          {t("accounts.fromCash", { amount: formatMoney(data.summary.cash, locale) })}
        </p>
      ) : null}
      {maybeCounted ? (
        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/40 p-3 text-sm">
          <input
            type="checkbox"
            name="alreadyInCash"
            className="mt-1 h-4 w-4 accent-primary"
          />
          <span>
            {t("accounts.alreadyInCash", { date: `\u200e${countedOn}\u200e` })}
          </span>
        </label>
      ) : null}
    </>
  );
}

export function readPayment(form: FormData): PaymentInput {
  return {
    paidOn: String(form.get("paidOn") ?? "") || null,
    alreadyInCash: form.has("alreadyInCash"),
  };
}
