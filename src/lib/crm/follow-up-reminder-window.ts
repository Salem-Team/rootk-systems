/** Keep in sync with backend/src/crm/crm-follow-up-meta.ts */
export const FOLLOW_UP_HOUR_MS = 60 * 60 * 1000;
export const FOLLOW_UP_ADVANCE_MS = 15 * 60 * 1000;
export const FOLLOW_UP_DUE_GRACE_MS = 3 * 60 * 1000;
/** Still not done this long after its time: tell the seller it is late, once. */
export const FOLLOW_UP_LATE_AFTER_MS = 15 * 60 * 1000;
/** After this a missed "late" notice is dropped; the Delay tab still shows it. */
export const FOLLOW_UP_LATE_UNTIL_MS = 75 * 60 * 1000;
/** How far ahead the phone schedules alarms. Beyond this, the next sync picks them up. */
export const FOLLOW_UP_SCHEDULE_HORIZON_MS = 7 * 24 * 60 * 60 * 1000;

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

export function reminderFireAt(
  nextFollowUpAt: Date,
  slot: FollowUpReminderSlot
): Date {
  const offset: Record<FollowUpReminderSlot, number> = {
    hour: -FOLLOW_UP_HOUR_MS,
    advance: -FOLLOW_UP_ADVANCE_MS,
    due: 0,
    late: FOLLOW_UP_LATE_AFTER_MS,
  };
  return new Date(nextFollowUpAt.getTime() + offset[slot]);
}
