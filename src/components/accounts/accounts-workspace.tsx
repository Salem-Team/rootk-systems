"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileDown, Plus, Redo2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { financeApi } from "@/api/finance.api";
import { AccountDialogs, type AccountDialog } from "@/components/accounts/account-dialogs";
import { AccountsCharts } from "@/components/accounts/accounts-charts";
import { BillsPanel } from "@/components/accounts/bills-panel";
import { CashflowBoard } from "@/components/accounts/cashflow-board";
import { ContractsPanel } from "@/components/accounts/contracts-panel";
import { MonthFilter } from "@/components/accounts/month-filter";
import { ObligationsPanel } from "@/components/accounts/obligations-panel";
import { ErrorState } from "@/components/shared/error-state";
import { PageSkeleton } from "@/components/shared/loading-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { TranslationPath } from "@/i18n";
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney } from "@/lib/finance-schedule";
import { cn } from "@/lib/utils";
import type { ApiResponse } from "@/types";
import type { FinanceChange, FinanceOverview } from "@/types/finance";

/** Runs a save, reports the result and refreshes the page. True when it worked. */
export type RunSave = (save: Promise<ApiResponse<unknown>>) => Promise<boolean>;

export interface AccountsPanelProps {
  data: FinanceOverview;
  run: RunSave;
  open: (dialog: AccountDialog) => void;
}

const TABS = ["overview", "contracts", "obligations", "bills"] as const;

export function AccountsWorkspace() {
  const { t, dir, locale } = useTranslation();
  const [data, setData] = useState<FinanceOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [month, setMonth] = useState<string>();
  const [dialog, setDialog] = useState<AccountDialog | null>(null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latest.current;
    const res = await financeApi.overview(month);
    // Fast month switching: only the newest answer may draw.
    if (request !== latest.current) return null;
    const next = res.success ? res.data : null;
    if (next) setData(next);
    setFailed(!next);
    return next;
  }, [month]);

  useEffect(() => {
    void load();
  }, [load]);

  const describe = (change: FinanceChange) =>
    [
      t(`accounts.changes.${change.kind.replace(".", "_")}` as TranslationPath),
      change.label,
      change.amount === null ? "" : formatMoney(change.amount, locale),
    ]
      .filter(Boolean)
      .join(" · ");

  const stepping = useRef(false);
  async function step(way: "undo" | "redo") {
    const change = data?.[way];
    if (stepping.current || dialog) return;
    if (!change) {
      toast.message(t(`accounts.changes.${way}Empty`));
      return;
    }
    stepping.current = true;
    try {
      await run(
        financeApi.step(change.id, way),
        `${t(`accounts.changes.${way}Done`)}: ${describe(change)}`
      );
    } finally {
      stepping.current = false;
    }
  }

  const onKey = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKey.current = (event) => {
    // `code` is the physical key, so it works on an Arabic keyboard too.
    if (event.code !== "KeyZ" || !(event.metaKey || event.ctrlKey) || event.repeat) return;
    const target = event.target as HTMLElement;
    // Inside a form, the shortcut belongs to the text being typed.
    if (target.closest("input, textarea, select, [contenteditable=true], [role=dialog]")) {
      return;
    }
    event.preventDefault();
    void step(event.shiftKey ? "redo" : "undo");
  };
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKey.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  const run = async (save: Promise<ApiResponse<unknown>>, message?: string) => {
    const res = await save;
    if (!res.success) {
      const code = res.error?.code;
      const reason = res.message;
      toast.error(
        reason === "NOT_ENOUGH_CASH"
          ? t("accounts.errors.notEnoughCash", {
              amount: formatMoney(data?.summary.cash ?? 0, locale),
            })
          : reason === "CASH_NOT_RECORDED"
            ? t("accounts.errors.cashNotRecorded")
            : code === "CONFLICT"
          ? t("accounts.errors.conflict")
          : code === "NOT_FOUND"
            ? t("accounts.errors.notFound")
            : code === "VALIDATION_ERROR"
              ? t("accounts.errors.validation")
              : t("accounts.errors.failed")
      );
      // The page was out of date: show what is really saved.
      if (code === "CONFLICT" || code === "NOT_FOUND") await load();
      return false;
    }
    const before = data?.summary.cash;
    const after = (await load())?.summary.cash;
    toast.success(message ?? t("common.saved"), {
      description:
        typeof after === "number" && after !== before
          ? t("accounts.cashNow", { amount: formatMoney(after, locale) })
          : undefined,
    });
    return true;
  };

  if (!data) {
    return failed ? (
      <ErrorState
        title={t("accounts.loadFailed")}
        actionLabel={t("common.tryAgain")}
        onAction={() => void load()}
      />
    ) : (
      <PageSkeleton />
    );
  }

  // Payments come out of the company's cash, so it has to be known first.
  const open = (next: AccountDialog) => {
    const pays = ["payObligation", "payBill", "advance"].includes(next.kind);
    if (pays && data.summary.cash === null) {
      toast.message(t("accounts.errors.cashNotRecorded"));
      setDialog({ kind: "cash" });
      return;
    }
    setDialog(next);
  };

  const panel = { data, run, open };
  const shown = month ?? data.month;

  return (
    <div className="cashflow">
      <PageHeader
        title={t("accounts.title")}
        mobileActionsClassName="[&_button]:min-w-11"
        actions={
          <>
            <MonthFilter month={shown} today={data.today} onChange={setMonth} />
            <Button
              size="lg"
              variant="outline"
              disabled={shown !== data.month}
              onClick={() => setDialog({ kind: "report" })}
            >
              <FileDown className="h-4 w-4" />
              {t("accounts.report.export")}
            </Button>
            <Button size="lg" onClick={() => setDialog({ kind: "bill" })}>
              <Plus className="h-4 w-4" />
              {t("accounts.addBill")}
            </Button>
          </>
        }
      />
      {failed ? (
        <ErrorState
          className="mb-4 py-6"
          title={t("accounts.loadFailed")}
          actionLabel={t("common.tryAgain")}
          onAction={() => void load()}
        />
      ) : null}
      {data.undo || data.redo ? (
        <div className="mb-4 flex flex-wrap items-center gap-2 text-sm">
          {data.undo ? (
            <p className="min-w-0 flex-1 basis-48 truncate text-muted-foreground">
              {t("accounts.changes.last")}: {describe(data.undo)}
            </p>
          ) : null}
          {(["undo", "redo"] as const).map((way) => {
            const change = data[way];
            const Icon = way === "undo" ? Undo2 : Redo2;
            return change ? (
              <Button
                key={way}
                size="sm"
                variant="outline"
                className="max-sm:h-10"
                title={describe(change)}
                aria-label={`${t(`accounts.changes.${way}`)} ${describe(change)}`}
                onClick={() => void step(way)}
              >
                <Icon className="h-4 w-4" />
                {t(`accounts.changes.${way}`)}
                <kbd dir="ltr" className="text-xs text-muted-foreground max-sm:hidden">
                  {way === "undo" ? "⌘Z" : "⇧⌘Z"}
                </kbd>
              </Button>
            ) : null;
          })}
        </div>
      ) : null}
      <Tabs
        defaultValue="overview"
        dir={dir}
        aria-busy={shown !== data.month}
        className={cn(
          "transition-opacity",
          shown !== data.month && "pointer-events-none opacity-60"
        )}
      >
        <TabsList>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(`accounts.tabs.${tab}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="overview" className="space-y-5">
          <CashflowBoard {...panel} />
          <AccountsCharts data={data} onMonthChange={setMonth} />
        </TabsContent>
        <TabsContent value="contracts">
          <ContractsPanel {...panel} onMonthChange={setMonth} />
        </TabsContent>
        <TabsContent value="obligations">
          <ObligationsPanel {...panel} />
        </TabsContent>
        <TabsContent value="bills">
          <BillsPanel {...panel} />
        </TabsContent>
      </Tabs>
      {dialog ? (
        <AccountDialogs
          dialog={dialog}
          data={data}
          run={run}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}
