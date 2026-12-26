"use client";

import { HandCoins, Pencil, Plus, Trash2 } from "lucide-react";
import { financeApi } from "@/api/finance.api";
import type { AccountsPanelProps } from "@/components/accounts/accounts-workspace";
import { PaidToggle } from "@/components/accounts/paid-toggle";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPanel } from "@/components/shared/section-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import {
  PAYROLL_OBLIGATION_ID,
  formatMoney,
  formatMonth,
} from "@/lib/finance-schedule";
import { dueLabel, obligationName } from "@/lib/finance-statement";

export function ObligationsPanel({ data, run, open }: AccountsPanelProps) {
  const { t, locale } = useTranslation();
  const money = (amount: number) => formatMoney(amount, locale);

  return (
    <SectionPanel
      title={t("accounts.tabs.obligations")}
      description={t("accounts.obligationsHint", {
        amount: money(data.summary.fixedObligations),
        month: formatMonth(data.month, locale),
      })}
      actions={
        <Button onClick={() => open({ kind: "obligation" })}>
          <Plus className="h-4 w-4" />
          {t("accounts.addObligation")}
        </Button>
      }
    >
      {data.obligations.length === 0 ? (
        <EmptyState compact title={t("accounts.emptyObligations")} />
      ) : (
        <ul className="divide-y divide-border/60">
          {data.obligations.map((item) => {
            const isPayroll = item.id === PAYROLL_OBLIGATION_ID;
            const bill = data.bills.find(
              (row) =>
                row.obligationId === item.id && row.billDate.startsWith(data.month)
            );
            return (
              <li key={item.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate text-sm font-medium">{obligationName(item, t)}</p>
                  <p className="text-xs text-muted-foreground">
                    {isPayroll
                      ? item.due < item.amount && !bill
                        ? t("accounts.advance.after", {
                            total: money(item.amount),
                            advances: money(item.amount - item.due),
                          })
                        : t("accounts.payrollHint")
                      : `${t(`accounts.category.${item.category}`)} · ${
                          item.endMonth
                            ? t("accounts.until", {
                                month: formatMonth(item.endMonth, locale),
                              })
                            : t("accounts.ongoing")
                        }`}
                    {item.active && !bill ? (
                      <>
                        {` · ${dueLabel(item, t)}`}
                        {item.dueOn < data.today ? (
                          <span className="font-semibold text-destructive">
                            {` · ${t("accounts.late")}`}
                          </span>
                        ) : null}
                      </>
                    ) : null}
                    {item.remaining > 0
                      ? ` · ${t("accounts.remaining", { amount: money(item.remaining) })}`
                      : ""}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">
                  {money(bill?.amount ?? item.due)}
                </span>
                {bill ? (
                  <PaidToggle bill={bill} run={run} open={open} />
                ) : item.active ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="max-sm:h-10"
                    onClick={() => open({ kind: "payObligation", obligation: item })}
                  >
                    {t("accounts.pay")}
                  </Button>
                ) : (
                  <Badge variant="secondary">{t("accounts.notThisMonth")}</Badge>
                )}
                {isPayroll ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="max-sm:h-10"
                    onClick={() => open({ kind: "advance" })}
                  >
                    <HandCoins className="h-4 w-4" />
                    {t("accounts.advance.add")}
                  </Button>
                ) : (
                  <div className="flex">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t("common.edit")} ${item.name}`}
                      onClick={() => open({ kind: "obligation", obligation: item })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t("common.delete")} ${item.name}`}
                      onClick={() => {
                        if (
                          window.confirm(t("accounts.deleteConfirm", { name: item.name }))
                        ) {
                          void run(financeApi.deleteObligation(item.id));
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionPanel>
  );
}
