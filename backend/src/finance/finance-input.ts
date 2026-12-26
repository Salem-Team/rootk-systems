import { BadRequestException } from "@nestjs/common";
import { cairoDate } from "./finance-summary";

export type Body = Record<string, unknown>;

export function readText(value: unknown, field: string, max = 160): string {
  const text = String(value ?? "").trim();
  if (!text) throw new BadRequestException(`${field} is required`);
  return text.slice(0, max);
}

export function readAmount(value: unknown, allowZero = false): number {
  const amount = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(amount) || amount > 1e11 || amount < (allowZero ? 0 : 0.01)) {
    throw new BadRequestException("Invalid amount");
  }
  return Math.round(amount * 100) / 100;
}

export function readDate(value: unknown): Date {
  const text = String(value ?? "");
  const date = new Date(`${text}T00:00:00.000Z`);
  // The round trip rejects days that do not exist, such as 2026-02-31.
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(text) ||
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== text
  ) {
    throw new BadRequestException("Invalid date");
  }
  return date;
}

export function readMonth(value: unknown): string {
  const text = String(value ?? "");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) {
    throw new BadRequestException("Invalid month");
  }
  return text;
}

export function readDueDay(value: unknown): number {
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 31) {
    throw new BadRequestException("Invalid due day");
  }
  return Number(value);
}

export const EXPENSE_CATEGORIES = [
  "salaries",
  "rent",
  "software",
  "marketing",
  "equipment",
  "transport",
  "taxes",
  "other",
];

export function readCategory(value: unknown): string {
  const text = String(value ?? "other");
  if (!EXPENSE_CATEGORIES.includes(text)) {
    throw new BadRequestException("Invalid category");
  }
  return text;
}

/**
 * Empty `paidOn` = unpaid. A payment moves the cash the moment it is recorded, even with an
 * older date, unless the admin says the last cash count already included it.
 */
export function readPayment(body: Body, now = new Date()) {
  if (!body.paidOn) return { paidAt: null, cashAt: null };
  const day = readDate(body.paidOn).toISOString().slice(0, 10);
  const today = cairoDate(now);
  if (day > today) throw new BadRequestException("Payment date is in the future");
  return {
    paidAt: day === today ? now : new Date(`${day}T10:00:00.000Z`),
    cashAt: body.alreadyInCash === true ? null : now,
  };
}
