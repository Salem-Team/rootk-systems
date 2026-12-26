"use client";

import { financeApi } from "@/api/finance.api";
import type { AccountsPanelProps } from "@/components/accounts/accounts-workspace";
import { useTranslation } from "@/hooks/use-translation";
import { billName } from "@/lib/finance-statement";
import { cn } from "@/lib/utils";
import type { FinanceBill } from "@/types/finance";

/** Paid or not paid yet, and one tap to change it back. */
export function PaidToggle({
  bill,
  run,
  open,
}: { bill: FinanceBill } & Pick<AccountsPanelProps, "run" | "open">) {
  const { t } = useTranslation();
  const isPaid = Boolean(bill.paidOn);
  const options = [
    {
      label: t("accounts.paid"),
      on: isPaid,
      tone: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
      pick: () => open({ kind: "payBill", bill }),
    },
    {
      label: t("accounts.unpay"),
      on: !isPaid,
      tone: "bg-muted text-foreground",
      pick: () => void run(financeApi.payBill(bill.id, { paidOn: null })),
    },
  ];
  return (
    <div
      role="group"
      aria-label={billName(bill, t)}
      className="flex rounded-lg border border-border p-0.5 text-xs font-semibold"
    >
      {options.map((option) => (
        <button
          key={option.label}
          type="button"
          aria-pressed={option.on}
          onClick={option.on ? undefined : option.pick}
          className={cn(
            "rounded-md px-2.5 py-1.5 transition-colors focus-visible:outline-2 max-sm:py-2.5",
            option.on ? option.tone : "text-muted-foreground hover:bg-accent"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
