"use client";

import type { ReactNode } from "react";
import { CheckCircle2, Handshake } from "lucide-react";
import type { AccountDialog } from "@/components/accounts/account-dialogs";
import type { AccountsPanelProps } from "@/components/accounts/accounts-workspace";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney, formatMonth, sumMoney } from "@/lib/finance-schedule";
import {
  billName,
  buildStatement,
  dueLabel,
  obligationName,
  type StatementRow,
} from "@/lib/finance-statement";
import { cn } from "@/lib/utils";

const NEGATIVE = "text-destructive";

function Ledger({
  title,
  rows,
  empty,
  showTotal,
}: {
  title: string;
  rows: StatementRow[];
  empty: string;
  showTotal?: boolean;
}) {
  const { t, locale } = useTranslation();
  return (
    <section>
      <h3 className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">{title}</h3>
      {rows.length ? (
        <ul className="max-h-60 overflow-y-auto" tabIndex={rows.length > 6 ? 0 : undefined}>
          {rows.map((row) => (
            <li
              key={row.id}
              className={cn(
                "flex items-baseline gap-3 border-b border-border/60 px-3 py-2 text-sm",
                row.waiting && "text-muted-foreground"
              )}
            >
              <span className="min-w-0 flex-1 truncate" title={row.label}>
                {row.label}
              </span>
              {row.note ? (
                <span className="shrink-0 text-xs text-muted-foreground">{row.note}</span>
              ) : null}
              <span className="shrink-0 font-semibold tabular-nums">
                {formatMoney(row.amount, locale)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-b border-border/60 px-3 py-3 text-sm text-muted-foreground">
          {empty}
        </p>
      )}
      {showTotal && rows.length ? (
        <p className="flex justify-between gap-3 border-t-2 border-foreground px-3 py-2.5 font-bold">
          <span>{t("accounts.total")}</span>
          <span className="tabular-nums">{formatMoney(sumMoney(rows), locale)}</span>
        </p>
      ) : null}
    </section>
  );
}

function TotalLine({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 py-1.5", className)}>
      <dt>{label}</dt>
      <dd className="font-semibold tabular-nums">{children}</dd>
    </div>
  );
}

/** The month as a CASHFLOW statement, with what is waiting on the admin beside it. */
export function CashflowBoard({ data, open }: AccountsPanelProps) {
  const { t, locale } = useTranslation();
  const { summary, month, today } = data;
  const money = (amount: number) => formatMoney(amount, locale);

  const { planned, income, waiting, expenses, assets, liabilities } = buildStatement(data, t);

  const todo: (StatementRow & { action: string; late?: boolean; dialog: AccountDialog })[] = [
    ...data.contracts
      .flatMap((contract) =>
        contract.installments
          .filter(
            (item) =>
              !item.paidOn && (item.dueDate < today || item.dueDate.startsWith(month))
          )
          .map((item) => ({
            id: item.id,
            label: contract.clientName,
            amount: item.amount,
            note: `\u200e${item.dueDate}\u200e`,
            late: item.dueDate < today,
            action: t("accounts.collect"),
            dialog: { kind: "collect" as const, client: contract.clientName, item },
          }))
      )
      .sort((a, b) => a.note.localeCompare(b.note)),
    ...[...data.carried, ...planned].map((item) => ({
      id: `${item.id}:${item.month}`,
      label:
        item.month === month
          ? obligationName(item, t)
          : `${obligationName(item, t)} · ${formatMonth(item.month, locale)}`,
      amount: item.due,
      note: dueLabel(item, t),
      late: item.dueOn < today,
      action: t("accounts.pay"),
      dialog: { kind: "payObligation" as const, obligation: item },
    })),
    ...data.bills
      .filter((bill) => !bill.paidOn)
      .map((bill) => ({
        id: bill.id,
        label: billName(bill, t),
        amount: bill.amount,
        action: t("accounts.pay"),
        dialog: { kind: "payBill" as const, bill },
      })),
  ];

  const coverage = summary.expenses
    ? Math.round((summary.income / summary.expenses) * 100)
    : summary.income
      ? 100
      : 0;
  const coverageText = t("accounts.coverage", {
    amount: money(summary.income),
    percent: coverage,
  });
  const marker = Math.min(coverage, 100);

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="surface-panel grid grid-cols-1 gap-x-8 gap-y-6 p-4 sm:p-6 lg:grid-cols-2">
        <div className="space-y-5 max-lg:order-2">
          <Ledger
            title={t("accounts.incomeList")}
            rows={[...income, ...waiting]}
            empty={t("accounts.noIncome")}
          />
          <Ledger
            title={t("accounts.expensesList")}
            rows={expenses}
            empty={t("accounts.noExpenses")}
          />
        </div>

        <div className="max-lg:order-1">
          <p className="text-sm font-semibold">{coverageText}</p>
          <div
            role="progressbar"
            aria-label={coverageText}
            aria-valuenow={marker}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-3 h-5 rounded border-[3px] border-primary p-[2px]"
          >
            <div
              className="h-full rounded-[1px] bg-primary transition-[width] duration-700 motion-reduce:transition-none"
              style={{ width: `${marker}%` }}
            />
          </div>
          <div className="relative mx-1.5 h-4" aria-hidden>
            <span
              className="absolute top-1 border-x-[9px] border-b-[12px] border-x-transparent border-b-primary transition-[inset-inline-start] duration-700 [margin-inline-start:-9px] motion-reduce:transition-none"
              style={{ insetInlineStart: `${marker}%` }}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-muted-foreground">
                {t("accounts.cash")}
              </p>
              <p
                className={cn(
                  "break-words text-3xl font-bold leading-tight tracking-tight tabular-nums sm:text-4xl",
                  (summary.cash ?? 0) < 0 && NEGATIVE
                )}
              >
                {summary.cash === null ? "—" : money(summary.cash)}
              </p>
            </div>
            <Button
              variant={summary.cash === null ? "default" : "outline"}
              onClick={() => open({ kind: "cash" })}
            >
              {t("accounts.cashSet")}
            </Button>
          </div>
          {summary.cash === null ? (
            <p className="mt-2 text-sm text-muted-foreground">{t("accounts.cashStart")}</p>
          ) : null}

          <dl className="mt-4 text-sm">
            <TotalLine label={t("accounts.totalIncome")}>{money(summary.income)}</TotalLine>
            {summary.expected > 0 ? (
              <TotalLine
                label={t("accounts.waiting")}
                className="text-muted-foreground"
              >
                {money(summary.expected)}
              </TotalLine>
            ) : null}
            <TotalLine label={t("accounts.totalExpenses")}>
              {money(summary.expenses)}
            </TotalLine>
            <TotalLine
              label={t("accounts.net")}
              className="mt-1 border-t-2 border-foreground pt-2.5 text-lg font-bold"
            >
              <span className={cn(summary.profit < 0 && NEGATIVE)}>
                {money(summary.profit)}
              </span>
            </TotalLine>
            <TotalLine label={t("accounts.margin")}>
              {summary.margin === null ? "—" : `\u200e${summary.margin}%\u200e`}
            </TotalLine>
            <TotalLine label={t("accounts.fixed")}>
              {money(summary.fixedObligations)}
            </TotalLine>
            <TotalLine label={t("accounts.yearly")}>
              <span className={cn(summary.yearlyProfit < 0 && NEGATIVE)}>
                {money(summary.yearlyProfit)}
              </span>
            </TotalLine>
          </dl>
          <p className="text-xs text-muted-foreground">{t("accounts.yearlyHint")}</p>
        </div>

        <div className="max-lg:order-3">
          <Ledger
            title={t("accounts.assets")}
            rows={assets}
            empty={t("accounts.noAssets")}
            showTotal
          />
        </div>
        <div className="max-lg:order-4">
          <Ledger
            title={t("accounts.liabilities")}
            rows={liabilities}
            empty={t("accounts.noLiabilities")}
            showTotal
          />
        </div>
      </div>

      <aside className="surface-panel overflow-hidden" aria-label={t("accounts.todo")}>
        <div className="p-5 pb-2 text-center">
          <Handshake
            className="mx-auto h-12 w-12 text-primary"
            strokeWidth={1.5}
            aria-hidden
          />
          <h3 className="mt-2 font-bold text-primary">{t("accounts.todo")}</h3>
          {summary.overdue > 0 ? (
            <p className={cn("mt-1 text-sm font-medium", NEGATIVE)}>
              {t("accounts.overdue", { amount: money(summary.overdue) })}
            </p>
          ) : null}
        </div>
        {todo.length ? (
          <ul className="max-h-[27rem] overflow-y-auto px-4">
            {todo.map((row) => (
              <li
                key={row.id}
                className="flex items-center gap-3 border-b border-border/60 py-3 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold" title={row.label}>
                    {row.label}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {money(row.amount)}
                    {row.note ? ` · ${row.note}` : ""}
                    {row.late ? (
                      <span className={cn("font-semibold", NEGATIVE)}>
                        {" "}
                        · {t("accounts.late")}
                      </span>
                    ) : null}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  className="max-sm:h-10"
                  aria-label={`${row.action}: ${row.label}`}
                  onClick={() => open(row.dialog)}
                >
                  {row.action}
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="flex items-center justify-center gap-2 px-4 py-8 text-sm text-muted-foreground">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            {t("accounts.todoEmpty")}
          </p>
        )}
        <div className="mt-2 grid grid-cols-2 gap-2 border-t border-border/60 bg-muted/40 p-3">
          <Button
            variant="secondary"
            onClick={() => open({ kind: "bill" })}
          >
            {t("accounts.expenseShort")}
          </Button>
          <Button
            variant="secondary"
            onClick={() => open({ kind: "contract" })}
          >
            {t("accounts.contractShort")}
          </Button>
        </div>
      </aside>
    </div>
  );
}
