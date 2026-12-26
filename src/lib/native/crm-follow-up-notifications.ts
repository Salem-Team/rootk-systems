import type { CrmLead, CrmNextAction } from "@/types/crm";
import {
  FOLLOW_UP_ADVANCE_MS,
  FOLLOW_UP_SCHEDULE_HORIZON_MS,
  isRemindableFollowUpAction,
  reminderFireAt,
  type FollowUpReminderSlot,
} from "@/lib/crm/follow-up-reminder-window";
import { parseMaybe } from "@/lib/crm/date-range";
import { pushIsActive } from "@/lib/native/push-notifications";
import { loadLocalNotifications, type LocalNotificationsPlugin } from "@/lib/native/local-notifications";

/** Android locks a channel's sound at creation, so a sound fix needs a new id. */
const CHANNEL_ID = "crm_follow_ups_v2";
const ID_BASE = 410_000;
const SLOTS: FollowUpReminderSlot[] = ["advance", "due", "hour", "late"];
const ID_COUNT = 80_000 * SLOTS.length;

let permissionAsked = false;
let actionListenerBound = false;

function stableId(leadId: string, slot: FollowUpReminderSlot): number {
  let hash = 0;
  for (let i = 0; i < leadId.length; i += 1) {
    hash = (hash * 31 + leadId.charCodeAt(i)) >>> 0;
  }
  return ID_BASE + (hash % 80_000) * SLOTS.length + SLOTS.indexOf(slot);
}

const ACTION_LABEL: Record<string, { en: string; ar: string }> = {
  call: { en: "Call", ar: "مكالمة" },
  whatsapp: { en: "WhatsApp", ar: "واتساب" },
  email: { en: "Email", ar: "بريد" },
  meeting: { en: "Meeting", ar: "ميتنج" },
  follow_up: { en: "Follow-up", ar: "متابعة" },
  send_proposal: { en: "Send proposal", ar: "إرسال عرض" },
};

function actionLabel(action: CrmNextAction, locale: "en" | "ar"): string {
  return ACTION_LABEL[action]?.[locale] ?? action;
}

function copyFor(
  lead: CrmLead,
  slot: FollowUpReminderSlot,
  locale: "en" | "ar"
): { title: string; body: string } {
  const action = actionLabel(lead.nextAction, locale);
  if (slot === "hour") {
    return {
      title: locale === "ar" ? `${action} بعد ساعة` : `${action} in 1 hour`,
      body: lead.name,
    };
  }
  if (slot === "late") {
    return {
      title: locale === "ar" ? `متأخر: ${action} لسه متعملتش` : `Late: ${action} not done yet`,
      body: lead.name,
    };
  }
  if (slot === "advance") {
    return {
      title: locale === "ar" ? `${action} بعد ربع ساعة` : `${action} in 15 minutes`,
      body: lead.name,
    };
  }
  return {
    title: locale === "ar" ? `ميعاد ${action} دلوقتي` : `${action} now`,
    body: lead.name,
  };
}

async function ensurePermission(plugin: LocalNotificationsPlugin): Promise<boolean> {
  const current = await plugin.checkPermissions();
  if (current.display === "granted") return true;
  if (permissionAsked) return false;
  permissionAsked = true;
  const next = await plugin.requestPermissions();
  return next.display === "granted";
}

async function ensureChannel(plugin: LocalNotificationsPlugin): Promise<void> {
  try {
    await plugin.createChannel({
      id: CHANNEL_ID,
      name: "CRM follow-ups",
      description: "Scheduled follow-up reminders",
      importance: 5,
      visibility: 1,
      vibration: true,
    });
  } catch {
    /* web / older OS */
  }
}

export async function bindCrmFollowUpNotificationActions(
  onOpenLead: (leadId: string) => void
): Promise<() => void> {
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin || actionListenerBound) return () => undefined;
  actionListenerBound = true;
  const handle = await plugin.addListener(
    "localNotificationActionPerformed",
    (event) => {
      const extra = event.notification.extra as { leadId?: string } | undefined;
      const leadId = extra?.leadId?.trim();
      if (leadId) onOpenLead(leadId);
    }
  );
  return () => {
    actionListenerBound = false;
    void handle.remove();
  };
}

/**
 * Schedule OS-level alarms for scheduled follow-ups so the phone still
 * reminds the owner when the app is backgrounded or closed.
 */
export async function syncNativeCrmFollowUpReminders(
  leads: CrmLead[],
  locale: "en" | "ar" = "ar"
): Promise<void> {
  // The server already sends these reminders; keeping both would ring twice.
  if (pushIsActive()) return clearNativeCrmFollowUpReminders();
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin) return;
  if (!(await ensurePermission(plugin))) return;
  await ensureChannel(plugin);

  const pending = await plugin.getPending();
  const ours = pending.notifications.filter((n) => {
    const id = n.id;
    return typeof id === "number" && id >= ID_BASE && id < ID_BASE + ID_COUNT;
  });
  if (ours.length > 0) {
    await plugin.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
  }

  const now = Date.now();
  const horizon = now + FOLLOW_UP_SCHEDULE_HORIZON_MS;
  const notifications: {
    id: number;
    title: string;
    body: string;
    schedule: { at: Date; allowWhileIdle: true };
    channelId: string;
    extra: { leadId: string; slot: FollowUpReminderSlot };
  }[] = [];

  for (const lead of leads) {
    if (
      lead.status !== "active" ||
      !isRemindableFollowUpAction(lead.nextAction) ||
      !lead.nextFollowUpAt
    ) {
      continue;
    }
    const due = parseMaybe(lead.nextFollowUpAt);
    if (!due) continue;
    const dueMs = due.getTime();
    if (dueMs < now - FOLLOW_UP_ADVANCE_MS || dueMs > horizon) continue;

    for (const slot of SLOTS) {
      const at = reminderFireAt(due, slot);
      if (at.getTime() <= now + 5_000) continue;
      if (at.getTime() > horizon) continue;
      const copy = copyFor(lead, slot, locale);
      notifications.push({
        id: stableId(lead.id, slot),
        title: copy.title,
        body: copy.body,
        schedule: { at, allowWhileIdle: true },
        channelId: CHANNEL_ID,
        extra: { leadId: lead.id, slot },
      });
    }
  }

  if (notifications.length === 0) return;
  await plugin.schedule({ notifications });
}

export async function clearNativeCrmFollowUpReminders(): Promise<void> {
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin) return;
  try {
    const pending = await plugin.getPending();
    const ours = pending.notifications.filter((n) => {
      const id = n.id;
      return typeof id === "number" && id >= ID_BASE && id < ID_BASE + ID_COUNT;
    });
    if (ours.length > 0) {
      await plugin.cancel({ notifications: ours.map((n) => ({ id: n.id })) });
    }
  } catch {
    /* ignore */
  }
}
