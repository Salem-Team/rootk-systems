import { PDF_LOGO_TOKEN } from "@/lib/crm/technical-proposal-print";
import { formatMoney, formatMonth, sumMoney } from "@/lib/finance-schedule";
import {
  billName,
  buildStatement,
  type StatementRow,
  type Translate,
} from "@/lib/finance-statement";
import type { FinanceBill, FinanceOverview } from "@/types/finance";

const NAVY = "#082868";
const GOLD = "#C8962E";
const INCOME = "#0369a1";
const EXPENSE = "#b45309";
const LOSS = "#b91c1c";

const FONTS = [
  { url: "/fonts/noto-sans-arabic.woff2", range: "U+600-6FF,U+750-77F,U+200C-200F,U+FB50-FDFF,U+FE70-FEFC" },
  { url: "/fonts/noto-sans-latin.woff2", range: "U+0-FF,U+2010-2027,U+2030-203A,U+2212" },
];

const escapeHtml = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** The server has no decent Arabic font, so the report carries the system's own. */
async function fontFaces(): Promise<string> {
  const faces = await Promise.all(
    FONTS.map(async ({ url, range }) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error("report-font");
      const bytes = new Uint8Array(await response.arrayBuffer());
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return `@font-face{font-family:"Report";font-weight:400 700;src:url(data:font/woff2;base64,${btoa(binary)}) format("woff2");unicode-range:${range};}`;
    })
  );
  return faces.join("");
}

/** The company's paper: logo band, footer and styles around `body`. */
async function companyPage(
  t: Translate,
  locale: string,
  { title, when, today, body }: { title: string; when: string; today: string; body: string }
): Promise<string> {
  return `<!DOCTYPE html>
<html lang="${locale === "ar" ? "ar" : "en"}" dir="${locale === "ar" ? "rtl" : "ltr"}">
<head><meta charset="utf-8" /><title>${escapeHtml(title)} - ${escapeHtml(when)}</title>
<style>
  ${await fontFaces()}
  @page { size: A4; margin: 0 0 9mm; @bottom-center { content: counter(page) " / " counter(pages); font: 8pt "Report", sans-serif; color: #5c6b82; direction: ltr; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; background: #fff; color: #142033; font: 400 9.5pt/1.55 "Report", Tahoma, sans-serif; }
  .head, .foot { position: fixed; left: 0; right: 0; background: #fff; }
  .head { top: 0; } .foot { bottom: 0; height: 14mm; }
  .band { height: 25mm; background: ${NAVY}; color: #fff; display: flex; align-items: center; gap: 5mm; padding: 0 14mm; }
  .badge { width: 16mm; height: 16mm; border-radius: 50%; background: #fff; display: grid; place-items: center; }
  .badge img { width: 11mm; height: 11mm; }
  .band h1 { margin: 0; font-size: 16pt; line-height: 1.3; }
  .band p { margin: 0; font-size: 9pt; opacity: .85; }
  .band .when { margin-inline-start: auto; text-align: end; }
  .band .when b { display: block; font-size: 13pt; opacity: 1; }
  .accent { height: 1.6mm; background: ${GOLD}; }
  .foot div { margin: 0 14mm; padding-top: 3mm; border-top: .3mm solid #e1e8f2; text-align: center; color: ${NAVY}; font-size: 8pt; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  .frame > thead td { height: 33mm; } .frame > tfoot td { height: 16mm; }
  .content { padding: 0 14mm; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
  .kpi { border: .3mm solid #e1e8f2; border-radius: 2.5mm; background: #f7f9fc; padding: 3mm; }
  .kpi span { display: block; color: #5c6b82; font-size: 8pt; font-weight: 600; }
  .kpi strong { display: block; margin-top: .8mm; color: ${NAVY}; font-size: 11.5pt; white-space: nowrap; }
  .kpi.main { background: ${NAVY}; border-color: ${NAVY}; }
  .kpi.main span { color: #cdd8ec; } .kpi.main strong { color: #fff; }
  .kpi.bad strong, .loss { color: ${LOSS}; }
  h2 { margin: 0 0 1.5mm; color: ${NAVY}; font-size: 11pt; break-after: avoid; }
  h2::before { content: ""; display: inline-block; width: 2.2mm; height: 2.2mm; margin-inline-end: 2mm; border-radius: .6mm; background: ${GOLD}; }
  section { margin-top: 5.5mm; }
  .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 0 7mm; align-items: start; }
  .pair.long { display: block; }
  .list td, .year td, .year th { padding: 1.4mm 1.5mm; border-bottom: .2mm solid #e4eaf3; text-align: start; }
  tr { break-inside: avoid; }
  td small { color: #5c6b82; font-size: 7.5pt; }
  .num { text-align: end !important; white-space: nowrap; font-weight: 600; font-variant-numeric: tabular-nums; }
  .empty { color: #5c6b82; }
  .total td { border-bottom: 0; border-top: .4mm solid ${NAVY}; color: ${NAVY}; font-weight: 700; }
  .year th { background: ${NAVY}; color: #fff; font-size: 8.5pt; }
  .year .now td { background: #eaf0f9; font-weight: 700; }
  .chart, .year { break-inside: avoid; }
  .chart svg { display: block; width: 100%; } .chart text { font: 10px "Report", sans-serif; fill: #5c6b82; }
  .legend { display: flex; justify-content: center; gap: 6mm; font-size: 8.5pt; }
  .legend i { display: inline-block; width: 2.6mm; height: 2.6mm; margin-inline-end: 1.5mm; border-radius: .6mm; }
  .sign { width: 72mm; margin: 10mm 0 0; margin-inline-start: auto; text-align: center; break-inside: avoid; }
  .sign small { color: #5c6b82; }
  .sign b { display: block; margin-top: 2mm; padding-bottom: 2mm; border-bottom: .4mm solid ${NAVY}; color: ${NAVY}; font-size: 16pt; }
  .sign span { display: block; margin-top: 1.5mm; font-weight: 600; }
  .fields td { padding: 2.6mm 1.5mm; border-bottom: .2mm solid #e4eaf3; font-weight: 600; }
  .fields td:first-child { width: 45mm; color: #5c6b82; font-weight: 400; }
  .amount { padding: 5mm; border-radius: 2.5mm; background: ${NAVY}; color: #fff; text-align: center; }
  .amount strong { display: block; font-size: 22pt; line-height: 1.4; }
  .receipt img { display: block; max-width: 100%; max-height: 120mm; margin: 0 auto; border: .3mm solid #e1e8f2; border-radius: 2mm; }
</style></head>
<body>
  <header class="head"><div class="band">
    <div class="badge"><img src="${PDF_LOGO_TOKEN}" alt="ROOTK" /></div>
    <div><h1>${escapeHtml(title)}</h1><p dir="ltr">ROOTK Systems</p></div>
    <p class="when"><b>${escapeHtml(when)}</b>${escapeHtml(t("accounts.report.issued", { date: `\u200e${today}\u200e` }))}</p>
  </div><div class="accent"></div></header>
  <footer class="foot"><div>${escapeHtml(t("accounts.report.company"))}</div></footer>
  <table class="frame"><thead><tr><td></td></tr></thead><tfoot><tr><td></td></tr></tfoot><tbody><tr><td><main class="content">${body}</main></td></tr></tbody></table>
</body></html>`;
}

export async function financeReportHtml(
  data: FinanceOverview,
  t: Translate,
  locale: string,
  signed: boolean
): Promise<string> {
  const rtl = locale === "ar";
  const { summary, trend, month, today } = data;
  const { income, expenses, assets, liabilities } = buildStatement(data, t);
  const money = (amount: number) => escapeHtml(formatMoney(amount, locale));
  const text = (path: Parameters<Translate>[0], vars?: Parameters<Translate>[1]) =>
    escapeHtml(t(path, vars));
  const signedMoney = (amount: number) =>
    `<span${amount < 0 ? ' class="loss"' : ""}>${money(amount)}</span>`;
  const year = month.slice(0, 4);
  const long = [income, expenses, assets, liabilities].some((rows) => rows.length > 14);

  const list = (title: string, rows: StatementRow[], empty: string) => `
    <section class="list"><h2>${title}</h2><table>
      <tbody>${
        rows
          .map(
            (row) =>
              `<tr><td><bdi>${escapeHtml(row.label)}</bdi>${row.note ? ` <small>${escapeHtml(row.note)}</small>` : ""}</td><td class="num">${money(row.amount)}</td></tr>`
          )
          .join("") || `<tr><td colspan="2" class="empty">${empty}</td></tr>`
      }
      <tr class="total"><td>${text("accounts.total")}</td><td class="num">${money(sumMoney(rows))}</td></tr>
      </tbody></table></section>`;

  const peak = Math.max(1, ...trend.flatMap((row) => [row.income, row.expenses]));
  const slot = 60;
  const plot = 130;
  const bars = trend
    .map((row, index) => {
      const x = (rtl ? 11 - index : index) * slot;
      const bar = (amount: number, offset: number, fill: string) => {
        const height = (amount / peak) * plot;
        return `<rect x="${x + offset}" y="${plot + 6 - height}" width="16" height="${height}" rx="2" fill="${fill}"/>`;
      };
      const [first, second] = rtl ? [31, 13] : [13, 31];
      return `${row.month === month ? `<rect x="${x + 4}" y="0" width="${slot - 8}" height="${plot + 28}" rx="6" fill="#eaf0f9"/>` : ""}
        ${bar(row.income, first, INCOME)}${bar(row.expenses, second, EXPENSE)}
        <text x="${x + slot / 2}" y="${plot + 22}" text-anchor="middle">${escapeHtml(formatMonth(row.month, locale, "short"))}</text>`;
    })
    .join("");

  const kpi = (label: string, value: string, tone = "") =>
    `<article class="kpi ${tone}"><span>${label}</span><strong>${value}</strong></article>`;

  return companyPage(t, locale, {
    title: t("accounts.report.title"),
    when: formatMonth(month, locale),
    today,
    body: `
    <div class="kpis">
      ${kpi(text("accounts.totalIncome"), money(summary.income))}
      ${kpi(text("accounts.totalExpenses"), money(summary.expenses))}
      ${kpi(text("accounts.net"), money(summary.profit), summary.profit < 0 ? "bad" : "")}
      ${kpi(text("accounts.cash"), summary.cash === null ? "—" : money(summary.cash), "main")}
      ${kpi(text("accounts.margin"), summary.margin === null ? "—" : `\u200e${summary.margin}%`)}
      ${kpi(text("accounts.fixed"), money(summary.fixedObligations))}
      ${kpi(text("accounts.report.overdue"), money(summary.overdue), summary.overdue > 0 ? "bad" : "")}
      ${kpi(text("accounts.yearly"), money(summary.yearlyProfit), summary.yearlyProfit < 0 ? "bad" : "")}
    </div>
    <section class="chart"><h2>${text("accounts.chartFlow")} · ${year}</h2>
      <svg viewBox="0 0 ${slot * 12} ${plot + 30}"><line x1="0" x2="${slot * 12}" y1="${plot + 6}" y2="${plot + 6}" stroke="#cfd9e8"/>${bars}</svg>
      <div class="legend"><span><i style="background:${INCOME}"></i>${text("accounts.incomeList")}</span><span><i style="background:${EXPENSE}"></i>${text("accounts.expensesList")}</span></div>
    </section>
    <div class="pair${long ? " long" : ""}">
      ${list(text("accounts.incomeList"), income, text("accounts.noIncome"))}
      ${list(text("accounts.expensesList"), expenses, text("accounts.noExpenses"))}
      ${list(text("accounts.assets"), assets, text("accounts.noAssets"))}
      ${list(text("accounts.liabilities"), liabilities, text("accounts.noLiabilities"))}
    </div>
    <section class="year"><h2>${text("accounts.tableTitle", { year })}</h2><table>
      <thead><tr><th>${text("accounts.month")}</th><th class="num">${text("accounts.incomeList")}</th><th class="num">${text("accounts.expensesList")}</th><th class="num">${text("accounts.net")}</th></tr></thead>
      <tbody>${trend
        .map(
          (row) =>
            `<tr${row.month === month ? ' class="now"' : ""}><td>${escapeHtml(formatMonth(row.month, locale, "short"))}</td><td class="num">${money(row.income)}</td><td class="num">${money(row.expenses)}</td><td class="num">${signedMoney(row.profit)}</td></tr>`
        )
        .join("")}
        <tr class="total"><td>${text("accounts.total")}</td>${(["income", "expenses", "profit"] as const)
          .map(
            (key) =>
              `<td class="num">${signedMoney(sumMoney(trend.map((row) => ({ amount: row[key] }))))}</td>`
          )
          .join("")}</tr>
      </tbody></table></section>
    ${
      signed
        ? `<div class="sign"><small>${text("accounts.report.signature")}</small><b>${text("accounts.report.owner")}</b><span dir="ltr">Owner &amp; CEO</span><small dir="ltr">${today}</small></div>`
        : ""
    }`,
  });
}

/** One expense on the company's paper, with the photo of its bill when there is one. */
export function billHtml(
  bill: FinanceBill,
  t: Translate,
  locale: string,
  today: string,
  photo: string | null
): Promise<string> {
  const ltr = (value: string) => `\u200e${value}\u200e`;
  const fields: [string, string][] = [
    [t("accounts.voucher.item"), billName(bill, t)],
    [t("accounts.categoryLabel"), t(`accounts.category.${bill.category}`)],
    bill.obligationId
      ? [t("accounts.month"), formatMonth(bill.billDate.slice(0, 7), locale)]
      : [t("accounts.billDate"), ltr(bill.billDate)],
    [
      t("accounts.voucher.status"),
      bill.paidOn ? `${t("accounts.paid")} · ${ltr(bill.paidOn)}` : t("accounts.unpay"),
    ],
  ];
  if (bill.deductMonth) {
    fields.push([t("accounts.advance.month"), formatMonth(bill.deductMonth, locale)]);
  }
  if (bill.fileName) fields.push([t("accounts.voucher.attached"), bill.fileName]);
  return companyPage(t, locale, {
    title: t("accounts.voucher.title"),
    when: ltr(voucherNumber(bill)),
    today,
    body: `
    <div class="amount">${escapeHtml(t("accounts.voucher.amount"))}<strong>${escapeHtml(formatMoney(bill.amount, locale))}</strong></div>
    <section><table class="fields"><tbody>${fields
      .map(
        ([label, value]) =>
          `<tr><td>${escapeHtml(label)}</td><td><bdi>${escapeHtml(value)}</bdi></td></tr>`
      )
      .join("")}</tbody></table></section>
    ${photo ? `<section class="receipt"><h2>${escapeHtml(t("accounts.voucher.photo"))}</h2><img src="${photo}" alt="" /></section>` : ""}`,
  });
}

export const voucherNumber = (bill: FinanceBill) =>
  `ROOTK-${bill.id.slice(-6).toUpperCase()}`;
