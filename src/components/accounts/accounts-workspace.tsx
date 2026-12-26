"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileDown, Plus } from "lucide-react";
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
import { useTranslation } from "@/hooks/use-translation";
import { formatMoney } from "@/lib/finance-schedule";
import { cn } from "@/lib/utils";
import type { ApiResponse } from "@/types";
import type { FinanceOverview } from "@/types/finance";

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

  const run: RunSave = async (save) => {
    const res = await save;
    if (!res.success) {
      const code = res.error?.code;
      toast.error(
        code === "CONFLICT"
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
    toast.success(t("common.saved"), {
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

  const panel = { data, run, open: setDialog };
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
          <ContractsPanel {...panel} />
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
