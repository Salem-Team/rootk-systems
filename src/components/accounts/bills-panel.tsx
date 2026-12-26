"use client";

import { FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { financeApi } from "@/api/finance.api";
import type { AccountsPanelProps } from "@/components/accounts/accounts-workspace";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPanel } from "@/components/shared/section-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney, formatMonth } from "@/lib/finance-schedule";
import { billName } from "@/lib/finance-statement";
import type { FinanceBill } from "@/types/finance";

export function BillsPanel({ data, run, open }: AccountsPanelProps) {
  const { t, locale } = useTranslation();

  async function openFile(bill: FinanceBill) {
    try {
      const url = URL.createObjectURL(await financeApi.billFile(bill.id));
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast.error(t("accounts.errors.file"));
    }
  }

  return (
    <SectionPanel
      title={t("accounts.tabs.bills")}
      description={t("accounts.billsHint")}
      actions={
        <Button onClick={() => open({ kind: "bill" })}>
          <Plus className="h-4 w-4" />
          {t("accounts.addBill")}
        </Button>
      }
    >
      {data.bills.length === 0 ? (
        <EmptyState compact title={t("accounts.emptyBills")} />
      ) : (
        <ul className="divide-y divide-border/60">
          {data.bills.map((bill) => (
            <li key={bill.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium" title={billName(bill, t)}>
                  {billName(bill, t)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t(`accounts.category.${bill.category}`)} · {"\u200e"}
                  {bill.billDate}
                  {bill.deductMonth
                    ? ` · ${t("accounts.advance.comesOff", { month: formatMonth(bill.deductMonth, locale) })}`
                    : ""}
                </p>
              </div>
              <span className="font-semibold tabular-nums">
                {formatMoney(bill.amount, locale)}
              </span>
              {bill.paidOn ? (
                <>
                  <Badge variant="success">{t("accounts.paid")}</Badge>
                  {bill.employeeId ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`${t("accounts.unpay")} ${bill.name}`}
                      onClick={() =>
                        void run(financeApi.payBill(bill.id, { paidOn: null }))
                      }
                    >
                      {t("accounts.unpay")}
                    </Button>
                  )}
                </>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="max-sm:h-10"
                  onClick={() => open({ kind: "payBill", bill })}
                >
                  {t("accounts.pay")}
                </Button>
              )}
              <div className="flex">
                {bill.fileName ? (
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`${t("accounts.openFile")} ${bill.name}`}
                    title={bill.fileName}
                    onClick={() => void openFile(bill)}
                  >
                    <FileText className="h-4 w-4" />
                  </Button>
                ) : null}
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${t("common.edit")} ${bill.name}`}
                  onClick={() => open({ kind: "bill", bill })}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${t("common.delete")} ${bill.name}`}
                  onClick={() => {
                    if (window.confirm(t("accounts.deleteConfirm", { name: bill.name }))) {
                      void run(financeApi.deleteBill(bill.id));
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SectionPanel>
  );
}
