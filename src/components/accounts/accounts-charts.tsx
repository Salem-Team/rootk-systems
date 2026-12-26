"use client";

import type { SyntheticEvent } from "react";
import { useReducedMotion } from "framer-motion";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceArea,
  ReferenceLine,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ChartHtmlLegend } from "@/components/shared/chart-rtl";
import { SafeResponsiveChart } from "@/components/shared/safe-responsive-chart";
import { chartAxisTick, chartTooltipStyle } from "@/constants/chart-tooltip";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney, formatMonth, sumMoney } from "@/lib/finance-schedule";
import { cn } from "@/lib/utils";
import type { FinanceMonth, FinanceOverview } from "@/types/finance";

interface Series {
  key: "income" | "expected" | "expenses" | "profit";
  label: string;
  color: string;
}

function MonthTooltip({
  active,
  payload,
  series,
}: {
  active?: boolean;
  payload?: readonly { payload?: FinanceMonth }[];
  series: Series[];
}) {
  const { locale, dir } = useTranslation();
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div dir={dir} style={chartTooltipStyle}>
      <p className="mb-1.5 text-muted-foreground">{formatMonth(row.month, locale)}</p>
      {series.map((item) => (
        <p key={item.key} className="flex items-center gap-2 py-0.5">
          <span
            className="h-0.5 w-3 rounded"
            style={{ background: item.color }}
            aria-hidden
          />
          <strong className="text-sm">{formatMoney(row[item.key], locale)}</strong>
          <span className="text-muted-foreground">{item.label}</span>
        </p>
      ))}
    </div>
  );
}

function MonthBars({
  data,
  series,
  label,
  onMonthChange,
}: {
  data: FinanceOverview;
  series: Series[];
  label: string;
  onMonthChange: (month: string) => void;
}) {
  const { locale, isRtl } = useTranslation();
  const reduceMotion = useReducedMotion();
  const compact = new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  const currentMonth = data.today.slice(0, 7);

  // Recharts reports the last hovered month, which is stale on a tap, so read the position.
  function pickMonth(event: SyntheticEvent) {
    const plot = event.currentTarget
      .querySelector(".recharts-cartesian-grid")
      ?.getBoundingClientRect();
    if (!plot?.width) return;
    const { clientX } = event.nativeEvent as MouseEvent;
    const fromStart = isRtl ? plot.right - clientX : clientX - plot.left;
    const row = data.trend[Math.floor((fromStart / plot.width) * data.trend.length)];
    if (row) onMonthChange(row.month);
  }

  return (
    <div role="img" aria-label={label}>
      <SafeResponsiveChart height={260} mobileHeight={220}>
        <BarChart
          data={data.trend}
          margin={{ top: 8, right: 4, left: 4, bottom: 0 }}
          barGap={2}
          maxBarSize={20}
          className="cursor-pointer"
          onClick={(_, event) => pickMonth(event)}
        >
          <CartesianGrid stroke="var(--border)" vertical={false} />
          <ReferenceArea
            x1={data.month}
            x2={data.month}
            fill="var(--primary)"
            fillOpacity={0.12}
          />
          <XAxis
            dataKey="month"
            reversed={isRtl}
            tickLine={false}
            axisLine={false}
            interval="equidistantPreserveStart"
            minTickGap={0}
            tick={{ fontSize: 10, fill: "var(--muted-foreground)" }}
            tickFormatter={(month: string) => formatMonth(month, locale, "short")}
          />
          <YAxis
            orientation={isRtl ? "right" : "left"}
            width={46}
            tickLine={false}
            axisLine={false}
            tick={{ ...chartAxisTick, fill: "var(--muted-foreground)" }}
            tickFormatter={(value: number) => compact.format(value)}
          />
          <ReferenceLine y={0} stroke="var(--muted-foreground)" />
          <Tooltip
            cursor={{ fill: "var(--primary)", fillOpacity: 0.08 }}
            content={<MonthTooltip series={series} />}
          />
          {series.map((item) => (
            <Bar
              key={item.key}
              dataKey={item.key}
              // What is still to collect sits on top of what was collected.
              stackId={item.key === "expected" ? "income" : item.key}
              fill={item.color}
              radius={[4, 4, 0, 0]}
              isAnimationActive={!reduceMotion}
            >
              {data.trend.map((row) => (
                <Cell
                  key={row.month}
                  fill={
                    item.key === "profit" && row.profit < 0
                      ? "var(--destructive)"
                      : item.color
                  }
                  // Months that have not come yet are a plan, not a result.
                  fillOpacity={
                    item.key === "expected" || row.month > currentMonth ? 0.45 : 1
                  }
                />
              ))}
            </Bar>
          ))}
        </BarChart>
      </SafeResponsiveChart>
    </div>
  );
}

export function AccountsCharts({
  data,
  onMonthChange,
}: {
  data: FinanceOverview;
  onMonthChange: (month: string) => void;
}) {
  const { t, locale } = useTranslation();
  const { trend, summary } = data;
  const year = data.month.slice(0, 4);
  const money = (amount: number) => formatMoney(amount, locale);
  const total = (key: Series["key"]) => sumMoney(trend.map((row) => ({ amount: row[key] })));

  const income: Series = {
    key: "income",
    label: t("accounts.incomeList"),
    color: "var(--chart-2)",
  };
  const expected: Series = {
    key: "expected",
    label: t("accounts.waiting"),
    color: "var(--chart-2)",
  };
  const expenses: Series = {
    key: "expenses",
    label: t("accounts.expensesList"),
    color: "var(--chart-3)",
  };
  const profit: Series = {
    key: "profit",
    label: t("accounts.net"),
    color: "var(--primary)",
  };
  const biggest = summary.byCategory[0]?.amount ?? 0;

  return (
    <section className="space-y-4" aria-label={t("accounts.stats", { year })}>
      <h3 className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground">{t("accounts.stats", { year })}</h3>
      <dl className="grid gap-3 sm:grid-cols-3">
        {[income, expenses, profit].map((item) => {
          const value = total(item.key);
          return (
            <div key={item.key} className="surface-panel p-4">
              <dt className="text-sm text-muted-foreground">
                {t("accounts.yearTotal", { name: item.label })}
              </dt>
              <dd
                className={cn(
                  "mt-1 text-2xl font-bold",
                  value < 0 && "text-destructive"
                )}
              >
                {money(value)}
              </dd>
            </div>
          );
        })}
      </dl>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <figure className="surface-panel p-4 sm:p-5">
          <figcaption className="mb-3 font-semibold">
            {t("accounts.chartFlow")}
          </figcaption>
          <MonthBars
            data={data}
            series={[income, expected, expenses]}
            label={t("accounts.chartFlow")}
            onMonthChange={onMonthChange}
          />
          <ChartHtmlLegend
            payload={[income, expenses].map((item) => ({
              value: item.label,
              color: item.color,
              dataKey: item.key,
            }))}
          />
        </figure>
        <figure className="surface-panel p-4 sm:p-5">
          <figcaption className="mb-3 font-semibold">
            {t("accounts.chartProfit")}
          </figcaption>
          <MonthBars
            data={data}
            series={[profit]}
            label={t("accounts.chartProfit")}
            onMonthChange={onMonthChange}
          />
          <p className="pt-1 text-center text-xs text-muted-foreground">
            {t("accounts.chartHint")}
          </p>
        </figure>
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <section className="surface-panel p-4 sm:p-5">
          <h4 className="mb-4 font-semibold">
            {t("accounts.chartCategories", { month: formatMonth(data.month, locale) })}
          </h4>
          {summary.byCategory.length ? (
            <ul className="space-y-3.5">
              {summary.byCategory.map((row) => (
                <li key={row.category} className="text-sm">
                  <div className="mb-1.5 flex justify-between gap-3">
                    <span>{t(`accounts.category.${row.category}`)}</span>
                    <span className="tabular-nums">
                      <strong>{money(row.amount)}</strong>
                      <span className="text-muted-foreground">
                        {" · "}
                        {Math.round((row.amount / summary.expenses) * 100)}%
                      </span>
                    </span>
                  </div>
                  <div className="h-3 rounded-e bg-muted">
                    <div
                      className="h-full rounded-e bg-chart-3"
                      style={{ width: `${(row.amount / biggest) * 100}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-6 text-sm text-muted-foreground">
              {t("accounts.noExpenses")}
            </p>
          )}
        </section>

        <section className="surface-panel overflow-x-auto p-4 sm:p-5">
          <h4 className="mb-3 font-semibold">{t("accounts.tableTitle", { year })}</h4>
          <table className="w-full min-w-[32rem] text-sm">
            <thead>
              <tr className="border-b border-border/60 text-muted-foreground">
                <th scope="col" className="py-2 text-start font-medium">
                  {t("accounts.month")}
                </th>
                {[income, expected, expenses, profit].map((item) => (
                  <th key={item.key} scope="col" className="py-2 text-end font-medium">
                    {item.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {trend.map((row) => (
                <tr
                  key={row.month}
                  className={cn(
                    "border-b border-border/60 last:border-0",
                    row.month === data.month && "bg-primary/10 font-semibold"
                  )}
                >
                  <th scope="row" className="text-start font-[inherit]">
                    <button
                      type="button"
                      className="w-full rounded px-1 py-2 text-start underline-offset-4 hover:underline focus-visible:outline-2"
                      aria-current={row.month === data.month || undefined}
                      onClick={() => onMonthChange(row.month)}
                    >
                      {formatMonth(row.month, locale, "short")}
                    </button>
                  </th>
                  <td className="text-end tabular-nums">{money(row.income)}</td>
                  <td className="text-end tabular-nums text-muted-foreground">
                    {money(row.expected)}
                  </td>
                  <td className="text-end tabular-nums">{money(row.expenses)}</td>
                  <td
                    className={cn(
                      "text-end tabular-nums",
                      row.profit < 0 && "text-destructive"
                    )}
                  >
                    {money(row.profit)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </section>
  );
}
