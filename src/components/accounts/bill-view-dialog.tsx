"use client";

import { useEffect, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslation } from "@/hooks/use-translation";
import {
  PDF_LOGO_TOKEN,
  rootkLogoDataUrl,
  savePdfBlob,
} from "@/lib/crm/technical-proposal-print";
import { billFileName, billPage, renderPdf } from "@/lib/finance-pdf";
import { billName } from "@/lib/finance-statement";
import type { FinanceBill } from "@/types/finance";

/** A4 at 96dpi, the size the page is laid out for. */
const PAGE = { width: 794, height: 1123 };

export function BillViewDialog({
  bill,
  today,
  onClose,
}: {
  bill: FinanceBill;
  today: string;
  onClose: () => void;
}) {
  const { t, locale } = useTranslation();
  const [html, setHtml] = useState("");
  const [pdf, setPdf] = useState<Blob | null>(null);
  const [failed, setFailed] = useState(false);
  const [scale, setScale] = useState(0);
  // State, not a ref: the dialog draws its content after this component mounts.
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);

  // The PDF is made as soon as the bill opens: phones only share a file on a fresh tap.
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const [page, logo] = await Promise.all([
          billPage(bill, t, locale, today),
          rootkLogoDataUrl(),
        ]);
        if (!mounted) return;
        setHtml(page.replaceAll(PDF_LOGO_TOKEN, logo));
        const blob = await renderPdf(page, billFileName(bill));
        if (mounted) setPdf(blob);
      } catch {
        if (mounted) setFailed(true);
      }
    })();
    return () => {
      mounted = false;
    };
    // The dialog shows one bill in one language; `t` changes identity on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bill.id, locale]);

  useEffect(() => {
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) =>
      setScale(entry.contentRect.width / PAGE.width)
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, [frame]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl" aria-describedby={undefined}>
        <DialogHeader>
          <DialogTitle>{billName(bill, t)}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div
            ref={setFrame}
            dir="ltr"
            className="overflow-hidden rounded-lg border border-border bg-white"
            style={{ height: PAGE.height * scale || undefined }}
          >
            {html ? (
              <iframe
                title={billName(bill, t)}
                srcDoc={html}
                sandbox=""
                className="origin-top-left border-0"
                style={{ ...PAGE, transform: `scale(${scale})` }}
              />
            ) : null}
          </div>
          {failed ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
              {t("accounts.voucher.failed")}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button
            disabled={!pdf}
            onClick={() => {
              if (!pdf) return;
              savePdfBlob(pdf, billFileName(bill)).catch(() =>
                toast.error(t("accounts.voucher.failed"))
              );
            }}
          >
            {pdf || failed ? (
              <Download className="h-4 w-4" />
            ) : (
              <Loader2 className="h-4 w-4 animate-spin" />
            )}
            {t("accounts.voucher.download")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
