"use client";

import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTranslation } from "@/hooks/use-translation";
import { formatMonth, shiftMonth } from "@/lib/finance-schedule";

export function MonthFilter({
  month,
  today,
  onChange,
}: {
  month: string;
  today: string;
  onChange: (month: string) => void;
}) {
  const { t, locale } = useTranslation();
  const [open, setOpen] = useState(false);
  const [year, setYear] = useState(Number(month.slice(0, 4)));
  const currentMonth = today.slice(0, 7);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
  }

  const arrow = (label: string, onClick: () => void, next: boolean) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="shrink-0"
      aria-label={label}
      onClick={onClick}
    >
      {next ? (
        <ChevronRight className="h-4 w-4 rtl:rotate-180" />
      ) : (
        <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
      )}
    </Button>
  );

  return (
    <div
      role="group"
      aria-label={t("accounts.monthFilter")}
      className="flex items-center justify-between gap-1 rounded-xl border border-border/70 bg-card p-1 shadow-sm"
    >
      {arrow(t("payroll.prevMonth"), () => onChange(shiftMonth(month, -1)), false)}
      <Popover
        open={open}
        onOpenChange={(next) => {
          if (next) setYear(Number(month.slice(0, 4)));
          setOpen(next);
        }}
      >
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" className="min-w-36 flex-1 font-semibold">
            <CalendarDays className="h-4 w-4" />
            {formatMonth(month, locale)}
          </Button>
        </PopoverTrigger>
        <PopoverContent>
          <div className="mb-2 flex items-center justify-between">
            {arrow(t("accounts.prevYear"), () => setYear(year - 1), false)}
            <span className="font-semibold">{year}</span>
            {arrow(t("accounts.nextYear"), () => setYear(year + 1), true)}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 12 }, (_, index) => {
              const value = `${year}-${String(index + 1).padStart(2, "0")}`;
              return (
                <Button
                  key={value}
                  type="button"
                  variant={
                    value === month
                      ? "default"
                      : value === currentMonth
                        ? "outline"
                        : "ghost"
                  }
                  className="h-10"
                  aria-pressed={value === month}
                  onClick={() => pick(value)}
                >
                  {formatMonth(value, locale, "short")}
                </Button>
              );
            })}
          </div>
          <Button
            type="button"
            variant="secondary"
            className="mt-3 w-full"
            disabled={month === currentMonth}
            onClick={() => pick(currentMonth)}
          >
            {t("accounts.thisMonth")}
          </Button>
        </PopoverContent>
      </Popover>
      {arrow(t("payroll.nextMonth"), () => onChange(shiftMonth(month, 1)), true)}
    </div>
  );
}
