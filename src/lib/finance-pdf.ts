import { financeApi } from "@/api/finance.api";
import { API_ROUTES } from "@/api/routes";
import { billHtml, voucherNumber } from "@/lib/finance-report";
import type { Translate } from "@/lib/finance-statement";
import { getHttpClient } from "@/lib/http-client";
import type { FinanceBill } from "@/types/finance";

export function renderPdf(html: string, fileName: string): Promise<Blob> {
  return getHttpClient().requestBlob(API_ROUTES.crm.documentsPdf, {
    method: "POST",
    body: { html, fileName },
    headers: { Accept: "application/pdf" },
  });
}

export const billFileName = (bill: FinanceBill) => `${voucherNumber(bill)}.pdf`;

/** The bill's photo, small enough for the page. A PDF attachment stays a separate file. */
async function billPhoto(bill: FinanceBill): Promise<string | null> {
  if (!bill.fileName) return null;
  const file = await financeApi.billFile(bill.id);
  if (!file.type.startsWith("image/")) return null;
  // A photo type this browser cannot read still opens from its own button.
  const image = await createImageBitmap(file).catch(() => null);
  if (!image) return null;
  const scale = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

export async function billPage(
  bill: FinanceBill,
  t: Translate,
  locale: string,
  today: string
): Promise<string> {
  return billHtml(bill, t, locale, today, await billPhoto(bill));
}
