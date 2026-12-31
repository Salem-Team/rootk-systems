"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { financeApi } from "@/api/finance.api";
import type { AccountsPanelProps } from "@/components/accounts/accounts-workspace";
import { EmptyState } from "@/components/shared/empty-state";
import { SectionPanel } from "@/components/shared/section-panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTranslation } from "@/hooks/use-translation";
import {
  areInstallmentsEqual,
  formatMoney,
  formatMonth,
  installmentMonths,
  sumMoney,
} from "@/lib/finance-schedule";
import { cn } from "@/lib/utils";
import type { FinanceContract, FinanceInstallment } from "@/types/finance";

const FILTERS = ["all", "late"] as const;
type Filter = (typeof FILTERS)[number] | "month";

export function ContractsPanel({
  data,
  run,
  open,
  onMonthChange,
}: AccountsPanelProps & { onMonthChange: (month: string) => void }) {
  const { t, locale } = useTranslation();
  const [filter, setFilter] = useState<Filter>("all");
  const { month, today } = data;
  // Picking a month anywhere on the page, header included, filters by it.
  const [lastMonth, setLastMonth] = useState(month);
  if (month !== lastMonth) {
    setLastMonth(month);
    setFilter("month");
  }
  const money = (amount: number) => formatMoney(amount, locale);

  const matches = (item: FinanceInstallment, by: Filter) =>
    by === "all" ||
    (by === "month" ? item.dueDate.startsWith(month) : isLate(item));
  const isLate = (item: FinanceInstallment) => !item.paidOn && item.dueDate < today;
  const contractsFor = (by: Filter) =>
    data.contracts.filter((contract) =>
      contract.installments.some((item) => matches(item, by))
    );
  const shown = contractsFor(filter);
  const dueThisMonth = data.contracts
    .flatMap((contract) => contract.installments)
    .filter((item) => matches(item, "month"));

  function remove(contract: FinanceContract) {
    if (contract.installments.some((item) => item.paidOn)) {
      toast.error(t("accounts.contractHasPaid"));
      return;
    }
    if (window.confirm(t("accounts.deleteConfirm", { name: contract.clientName }))) {
      void run(financeApi.deleteContract(contract.id));
    }
  }

  return (
    <SectionPanel
      title={t("accounts.tabs.contracts")}
      actions={
        <Button onClick={() => open({ kind: "contract" })}>
          <Plus className="h-4 w-4" />
          {t("accounts.addContract")}
        </Button>
      }
    >
      <div
        role="group"
        aria-label={t("common.filters")}
        className="mb-4 flex flex-wrap items-center gap-2"
      >
        {FILTERS.map((item) => (
          <Button
            key={item}
            size="sm"
            variant={filter === item ? "default" : "outline"}
            className="max-sm:h-10"
            aria-pressed={filter === item}
            onClick={() => setFilter(item)}
          >
            {t(`accounts.filter.${item}`)}
            <span className="opacity-70">{contractsFor(item).length}</span>
          </Button>
        ))}
        <Select
          value={filter === "month" ? month : ""}
          onValueChange={(next) => {
            // Radix also reports "" when the value is cleared from outside.
            if (!next) return;
            setFilter("month");
            onMonthChange(next);
          }}
        >
          <SelectTrigger
            aria-label={t("accounts.monthFilter")}
            className={cn(
              "h-8 w-auto gap-2 text-xs font-medium max-sm:h-10",
              filter === "month" && "border-primary font-semibold text-primary"
            )}
          >
            <SelectValue placeholder={t("accounts.monthFilter")} />
          </SelectTrigger>
          <SelectContent>
            {installmentMonths(data.contracts, month).map((item) => (
              <SelectItem key={item.month} value={item.month}>
                {t("accounts.filter.month", { month: formatMonth(item.month, locale) })}
                {` (${item.clients})`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {filter === "month" && dueThisMonth.length > 0 ? (
        <p
          aria-live="polite"
          className="mb-4 flex flex-wrap justify-between gap-x-4 gap-y-1 rounded-xl bg-muted/50 px-4 py-3 text-sm"
        >
          <span>
            {t("accounts.collectedOf", {
              amount: money(sumMoney(dueThisMonth.filter((item) => item.paidOn))),
              total: money(sumMoney(dueThisMonth)),
            })}
          </span>
          <strong>
            {t("accounts.remaining", {
              amount: money(sumMoney(dueThisMonth.filter((item) => !item.paidOn))),
            })}
          </strong>
        </p>
      ) : null}
      {shown.length === 0 ? (
        <EmptyState
          compact
          title={t(
            data.contracts.length ? "accounts.noMatches" : "accounts.emptyContracts"
          )}
        />
      ) : (
        <ul className="grid grid-cols-1 items-start gap-3 xl:grid-cols-2">
          {shown.map((contract) => {
            const items = contract.installments;
            const unpaid = items.filter((item) => !item.paidOn);
            const equal = areInstallmentsEqual(items);
            const total = sumMoney(items);
            const remaining = sumMoney(unpaid);
            const collectedText = t("accounts.collectedOf", {
              amount: money(sumMoney(items.filter((item) => item.paidOn))),
              total: money(total),
            });
            return (
              <li
                key={contract.id}
                className="rounded-xl border border-border/70 bg-card p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="truncate font-semibold" title={contract.clientName}>
                      {contract.clientName}
                    </h4>
                    {contract.description ? (
                      <p className="mt-0.5 text-[13px] text-muted-foreground">
                        {contract.description}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t("accounts.editContract")} ${contract.clientName}`}
                      onClick={() => open({ kind: "contract", contract })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`${t("common.delete")} ${contract.clientName}`}
                      onClick={() => remove(contract)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <Badge variant={equal ? "info" : "warning"}>
                    {t(equal ? "accounts.equal" : "accounts.unequal")}
                    {equal ? ` · ${money(items[0].amount)}` : ""}
                  </Badge>
                  <Badge variant="secondary">
                    {t("accounts.installmentsLeft", {
                      left: unpaid.length,
                      total: items.length,
                    })}
                  </Badge>
                  <Badge variant="outline">
                    {t("accounts.endsOn", {
                      date: `\u200e${items[items.length - 1].dueDate}\u200e`,
                    })}
                  </Badge>
                </div>
                <div className="mt-4 space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-muted-foreground">{collectedText}</span>
                    <strong>
                      {t("accounts.remaining", { amount: money(remaining) })}
                    </strong>
                  </div>
                  <Progress
                    value={(1 - remaining / total) * 100}
                    aria-label={collectedText}
                    className="rtl:-scale-x-100"
                  />
                </div>
                <details
                  // Remount on a filter change so the matching installments show at once.
                  key={`${filter}-${month}`}
                  open={filter !== "all"}
                  className="mt-3 border-t border-border/60 pt-2"
                >
                  <summary className="cursor-pointer py-1.5 text-sm font-medium text-primary">
                    {t("accounts.showInstallments")}
                  </summary>
                  <ul className="divide-y divide-border/60">
                    {items
                      .filter((item) => matches(item, filter))
                      .map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm"
                        >
                          <span className="tabular-nums" dir="ltr">
                            {item.dueDate}
                          </span>
                          <span className="flex-1 font-medium tabular-nums">
                            {money(item.amount)}
                          </span>
                          {item.paidOn ? (
                            <>
                              <Badge variant="success">
                                {t("accounts.collectedOn", {
                                  date: `\u200e${item.paidOn}\u200e`,
                                })}
                              </Badge>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  void run(
                                    financeApi.payInstallment(item.id, { paidOn: null })
                                  )
                                }
                              >
                                {t("accounts.undo")}
                              </Button>
                            </>
                          ) : (
                            <>
                              {isLate(item) ? (
                                <Badge variant="danger">{t("accounts.late")}</Badge>
                              ) : null}
                              <Button
                                size="sm"
                                variant="outline"
                                className="max-sm:h-10"
                                onClick={() =>
                                  open({
                                    kind: "collect",
                                    client: contract.clientName,
                                    item,
                                  })
                                }
                              >
                                {t("accounts.collect")}
                              </Button>
                            </>
                          )}
                        </li>
                      ))}
                  </ul>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </SectionPanel>
  );
}
