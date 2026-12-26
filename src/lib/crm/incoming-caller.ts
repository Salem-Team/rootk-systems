import {
  CRM_BUDGET_TIERS,
  type CrmBudgetTier,
} from "@/lib/crm/request-budget-presets";

/** Phone tails used to match a ringing number to a CRM client. */
export type IncomingCallerLead = {
  id: string;
  name: string;
  phone: string;
  phoneNormalized?: string | null;
  companyName?: string | null;
  request?: string | null;
  budget?: string | null;
  industry?: string | null;
  feedback?: string | null;
  contacts?: Array<{ phone?: string | null; phoneNormalized?: string | null }>;
};

export type IncomingCallerLabels = {
  rtl: boolean;
  title: string;
  request: string;
  budget: string;
  industry: string;
  feedback: string;
  empty: string;
  open: string;
  hide: string;
};

export type IncomingCallerCard = {
  id: string;
  name: string;
  phone: string;
  company: string;
  request: string;
  budget: string;
  industry: string;
  feedback: string;
};

export type IncomingCallerIndex = {
  rtl: boolean;
  labels: Omit<IncomingCallerLabels, "rtl">;
  byTail: Record<string, IncomingCallerCard>;
};

function digitsOnly(raw: string): string {
  return raw.replace(/\D/g, "");
}

/**
 * Longest key first. Last-9 matches Egyptian mobiles with or without 20 / 0020.
 * Last-10 is an extra key for the same number written a different way.
 */
export function incomingPhoneKeys(raw: string | null | undefined): string[] {
  const digits = digitsOnly(raw ?? "");
  if (digits.length < 7) return [];
  const keys: string[] = [];
  const push = (key: string) => {
    if (key.length >= 7 && !keys.includes(key)) keys.push(key);
  };
  if (digits.length >= 10) push(digits.slice(-10));
  if (digits.length >= 9) push(digits.slice(-9));
  if (digits.length < 9) push(digits);
  return keys;
}

function clip(value: string, max = 180): string {
  const text = value.trim();
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1)}…`;
}

const INDUSTRY_LINE = /^(?:المجال|Industry):\s*/;
const OTHER_LINE = /^(?:المنتج|Products|تفاصيل|Details):\s*/;

/**
 * The request editor writes products, industry and details as labelled lines.
 * Split the industry out; every other word the seller wrote is kept.
 */
export function splitCallerRequest(raw: string): { request: string; industry: string } {
  const lines = raw.split("\n").map((line) => line.trim()).filter(Boolean);
  const isIndustry = (line: string) => INDUSTRY_LINE.test(line);
  return {
    request: lines
      .filter((line) => !isIndustry(line))
      .map((line) => line.replace(OTHER_LINE, ""))
      .join(" - "),
    industry: lines
      .filter(isIndustry)
      .map((line) => line.replace(INDUSTRY_LINE, ""))
      .join(" - "),
  };
}

/** Stored tier codes become their label; anything typed by hand stays as typed. */
export function callerBudget(raw: string, tierLabel: (tier: CrmBudgetTier) => string): string {
  const text = raw.trim();
  const tier = CRM_BUDGET_TIERS.find((code) => code === text);
  return tier ? tierLabel(tier) : text.replace(/^custom:\s*/, "");
}

export function buildIncomingCallerIndex(
  leads: IncomingCallerLead[],
  labels: IncomingCallerLabels,
  displayPhone: (phone: string, normalized?: string | null) => string
): IncomingCallerIndex {
  const byTail: Record<string, IncomingCallerCard> = {};
  for (const lead of leads) {
    const card: IncomingCallerCard = {
      id: lead.id,
      name: lead.name.trim(),
      phone: displayPhone(lead.phone, lead.phoneNormalized),
      company: (lead.companyName ?? "").trim(),
      request: clip(lead.request ?? "") || labels.empty,
      budget: clip(lead.budget ?? "") || labels.empty,
      industry: clip(lead.industry ?? "") || labels.empty,
      feedback: clip(lead.feedback ?? "") || labels.empty,
    };
    const values = [
      lead.phone,
      lead.phoneNormalized,
      ...(lead.contacts ?? []).flatMap((contact) => [
        contact.phone,
        contact.phoneNormalized,
      ]),
    ];
    for (const value of values) {
      for (const key of incomingPhoneKeys(value)) {
        if (!byTail[key]) byTail[key] = card;
      }
    }
  }
  const { rtl, ...texts } = labels;
  return { rtl, labels: texts, byTail };
}

export function matchIncomingCaller(
  index: IncomingCallerIndex,
  rawPhone: string
): IncomingCallerCard | null {
  for (const key of incomingPhoneKeys(rawPhone)) {
    const card = index.byTail[key];
    if (card) return card;
  }
  return null;
}
