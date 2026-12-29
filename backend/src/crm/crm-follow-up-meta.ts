import type { CrmNextAction, Prisma } from "@prisma/client";

/** Legacy single-shot marker. Treated as the "due" slot for that timestamp. */
export const FOLLOW_UP_REMINDER_META_KEY = "followUpReminderSentFor";
export const FOLLOW_UP_REMINDER_SLOTS_KEY = "followUpReminderSlots";

/** First reminder, then a second one closer to the follow-up. */
export const FOLLOW_UP_HOUR_MS = 60 * 60 * 1000;
export const FOLLOW_UP_ADVANCE_MS = 15 * 60 * 1000;
/**
 * If the 60s poller misses the exact minute, still send the "now" reminder.
 * Kept short so a late tick does not pretend the meeting is starting hours later.
 */
export const FOLLOW_UP_DUE_GRACE_MS = 3 * 60 * 1000;

/** Still not done this long after its time: tell the seller it is late, once. */
export const FOLLOW_UP_LATE_AFTER_MS = 15 * 60 * 1000;
/** After this a missed "late" notice is dropped; the Delay tab still shows it. */
export const FOLLOW_UP_LATE_UNTIL_MS = 75 * 60 * 1000;

/** Every next action except "none": a scheduled date always deserves a reminder. */
export const FOLLOW_UP_REMINDER_ACTIONS = [
  "call",
  "whatsapp",
  "email",
  "meeting",
  "follow_up",
  "send_proposal",
] as const;

export type FollowUpReminderSlot = "hour" | "advance" | "due" | "late";

export function isRemindableFollowUpAction(action: string): boolean {
  return (FOLLOW_UP_REMINDER_ACTIONS as readonly string[]).includes(action);
}

/** Which one-shot reminders are due right now. The slots never overlap. */
export function dueReminderSlots(
  nextFollowUpAt: Date,
  now: Date
): FollowUpReminderSlot[] {
  const due = nextFollowUpAt.getTime();
  const clock = now.getTime();
  const slots: FollowUpReminderSlot[] = [];
  const hourMark = due - FOLLOW_UP_HOUR_MS;
  // Tight on purpose: a follow-up set for 40 minutes from now is not "in an hour".
  if (clock >= hourMark && clock - hourMark <= FOLLOW_UP_DUE_GRACE_MS) slots.push("hour");
  if (clock >= due - FOLLOW_UP_ADVANCE_MS && clock < due) slots.push("advance");
  if (clock >= due && clock - due <= FOLLOW_UP_DUE_GRACE_MS) slots.push("due");
  const late = clock - due;
  if (late >= FOLLOW_UP_LATE_AFTER_MS && late <= FOLLOW_UP_LATE_UNTIL_MS) slots.push("late");
  return slots;
}

export function asLeadMetadata(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return { ...(raw as Record<string, unknown>) };
  }
  return {};
}

/** Logging a call without a new date keeps the follow-up already planned on the lead. */
export function callFollowUpPatch(
  leadMetadata: unknown,
  nextAction: CrmNextAction,
  nextFollowUpAt: Date | null | undefined
): Prisma.CrmLeadUpdateInput {
  return {
    ...(nextAction !== "none" ? { nextAction } : {}),
    ...(nextFollowUpAt
      ? { nextFollowUpAt, metadata: clearFollowUpReminderMeta(leadMetadata) }
      : {}),
  };
}

/** Working a late lead closes its passed date, so it leaves the Delay tab. Future dates stay. */
export async function closeLateFollowUp(
  db: Pick<Prisma.TransactionClient, "crmLead">,
  leadId: string
): Promise<void> {
  await db.crmLead.updateMany({
    where: { id: leadId, nextFollowUpAt: { lte: new Date() } },
    data: { nextFollowUpAt: null, nextAction: "none" },
  });
}

export function clearFollowUpReminderMeta(raw: unknown): Prisma.InputJsonValue {
  const meta = asLeadMetadata(raw);
  delete meta[FOLLOW_UP_REMINDER_META_KEY];
  delete meta[FOLLOW_UP_REMINDER_SLOTS_KEY];
  return meta as Prisma.InputJsonValue;
}

function slotsFor(
  raw: unknown
): Record<string, Partial<Record<FollowUpReminderSlot, true>>> {
  const meta = asLeadMetadata(raw);
  const slots = meta[FOLLOW_UP_REMINDER_SLOTS_KEY];
  if (!slots || typeof slots !== "object" || Array.isArray(slots)) return {};
  return slots as Record<string, Partial<Record<FollowUpReminderSlot, true>>>;
}

export function hasFollowUpReminderSlot(
  raw: unknown,
  followUpAt: Date,
  slot: FollowUpReminderSlot
): boolean {
  const iso = followUpAt.toISOString();
  if (slot === "due" && asLeadMetadata(raw)[FOLLOW_UP_REMINDER_META_KEY] === iso) {
    return true;
  }
  return slotsFor(raw)[iso]?.[slot] === true;
}

export function markFollowUpReminderSlot(
  raw: unknown,
  followUpAt: Date,
  slot: FollowUpReminderSlot
): Prisma.InputJsonValue {
  const meta = asLeadMetadata(raw);
  const iso = followUpAt.toISOString();
  const current = slotsFor(raw)[iso] ?? {};
  meta[FOLLOW_UP_REMINDER_SLOTS_KEY] = {
    [iso]: { ...current, [slot]: true },
  };
  return meta as Prisma.InputJsonValue;
}
