import {
  companyAllowsCategory,
  normalizeCompanyNotifications,
  notificationPolicyKey,
  type CompanyNotificationSettings,
} from "../lib/notification-policy";
import { NOTIFICATION_TEXTS } from "../lib/notification-texts";

type Locale = keyof typeof NOTIFICATION_TEXTS;

const TIME_ZONE = "Africa/Cairo";

function fill(template: string, vars: Record<string, unknown>): string {
  return Object.entries(vars).reduce(
    (text, [key, value]) => text.replaceAll(`{${key}}`, String(value ?? "")),
    template
  );
}

/** Same wording as the in-app bell. Null when the key has no text. */
export function pushText(
  row: { titleKey: string; bodyKey: string; vars?: unknown },
  language: string
): { title: string; body: string } | null {
  const locale: Locale = language === "en" ? "en" : "ar";
  const { texts, actions, kinds, durations } = NOTIFICATION_TEXTS[locale];
  const lookup = (key: string) => {
    const text = (texts as Record<string, unknown>)[key.replace(/^notifications\./, "")];
    return typeof text === "string" ? text : null;
  };
  const title = lookup(row.titleKey);
  const body = lookup(row.bodyKey);
  if (!title || !body) return null;

  const vars: Record<string, unknown> = { ...((row.vars as object) ?? {}) };
  const at = typeof vars.at === "string" ? new Date(vars.at) : null;
  if (at && !Number.isNaN(at.getTime())) {
    vars.at = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
      timeZone: TIME_ZONE,
    }).format(at);
  }
  vars.action = (actions as Record<string, string>)[String(vars.action)] ?? vars.action;
  vars.kind = (kinds as Record<string, string>)[String(vars.kind)] ?? vars.kind;
  const total = Math.max(0, Math.round(Number(vars.minutes) || 0));
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  const duration = hours && minutes ? durations.hm : hours ? durations.h : durations.m;

  const all = { duration: fill(duration, { hours, minutes }), ...vars };
  return { title: fill(title, all), body: fill(body, all) };
}

function minutesOf(hm: string): number {
  const [h = "0", m = "0"] = hm.split(":");
  return Number(h) * 60 + Number(m);
}

function inQuietHours(policy: CompanyNotificationSettings, now: Date): boolean {
  if (!policy.quietHoursEnabled) return false;
  const start = minutesOf(policy.quietHoursStart);
  const end = minutesOf(policy.quietHoursEnd);
  const clock = minutesOf(
    new Intl.DateTimeFormat("en-GB", {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone: TIME_ZONE,
    }).format(now)
  );
  if (start === end) return true;
  return start < end ? clock >= start && clock < end : clock >= start || clock < end;
}

export function companyAllowsPush(
  settings: unknown,
  row: { category: string; priority: string },
  now = new Date()
): boolean {
  const policy = normalizeCompanyNotifications(settings as never);
  if (!policy.push || !companyAllowsCategory(policy, row.category)) return false;
  return !inQuietHours(policy, now) || (row.priority === "urgent" && policy.quietAllowUrgent);
}

export function userAllowsPush(prefs: unknown, category: string): boolean {
  const own = (prefs ?? {}) as Record<string, unknown>;
  return own.push !== false && own[notificationPolicyKey(category)] !== false;
}
