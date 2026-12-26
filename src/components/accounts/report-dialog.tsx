"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { API_ROUTES } from "@/api/routes";
import { FormDialog } from "@/components/accounts/form-dialog";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/hooks/use-translation";
import { isMobileClient, savePdfBlob } from "@/lib/crm/technical-proposal-print";
import { financeReportHtml } from "@/lib/finance-report";
import { formatMonth } from "@/lib/finance-schedule";
import { getHttpClient } from "@/lib/http-client";
import type { FinanceOverview } from "@/types/finance";

export function ReportDialog({
  data,
  onClose,
}: {
  data: FinanceOverview;
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const [ready, setReady] = useState<Blob | null>(null);
  const fileName = `ROOTK-accounts-${data.month}.pdf`;

  async function save(blob: Blob) {
    try {
      return (await savePdfBlob(blob, fileName)) !== "cancelled";
    } catch {
      toast.error(t("accounts.report.failed"));
      return false;
    }
  }

  async function submit(form: FormData) {
    try {
      const html = await financeReportHtml(data, t, locale, form.has("signed"));
      const blob = await getHttpClient().requestBlob(API_ROUTES.crm.documentsPdf, {
        method: "POST",
        body: { html, fileName },
        headers: { Accept: "application/pdf" },
      });
      // Phones only open the share sheet from a fresh tap, so they get a save button.
      if (isMobileClient()) {
        setReady(blob);
        return false;
      }
      return await save(blob);
    } catch {
      toast.error(t("accounts.report.failed"));
      return false;
    }
  }

  return (
    <FormDialog
      title={t("accounts.report.export")}
      description={t("accounts.report.hint", { month: formatMonth(data.month, locale) })}
      submitLabel={t("accounts.report.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
        <input
          type="checkbox"
          name="signed"
          defaultChecked
          onChange={() => setReady(null)}
          className="mt-1 h-4 w-4 accent-primary"
        />
        <span>
          <span className="block font-medium">{t("accounts.report.addSignature")}</span>
          <span className="text-muted-foreground">
            {t("accounts.report.owner")} · <bdi>Owner & CEO</bdi>
          </span>
        </span>
      </label>
      {ready ? (
        <Button
          type="button"
          size="lg"
          onClick={async () => {
            if (await save(ready)) onClose();
          }}
        >
          <Download className="h-4 w-4" />
          {t("accounts.report.save")}
        </Button>
      ) : null}
    </FormDialog>
  );
}
