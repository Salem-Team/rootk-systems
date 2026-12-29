import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import {
  callFollowUpPatch,
  dueReminderSlots,
  FOLLOW_UP_REMINDER_SLOTS_KEY,
  isRemindableFollowUpAction,
} from "../src/crm/crm-follow-up-meta";
import { CrmCallsService } from "../src/crm/crm-calls.service";
import { CrmSharedService } from "../src/crm/crm-shared.service";

describe("logging a call", () => {
  it("keeps the planned follow-up when no new date is given", () => {
    assert.deepEqual(callFollowUpPatch({}, "none", null), {});
    assert.deepEqual(callFollowUpPatch({}, "none", undefined), {});
  });

  it("replaces the follow-up and re-arms reminders when a date is given", () => {
    const at = new Date("2027-01-03T10:00:00Z");
    const meta = { [FOLLOW_UP_REMINDER_SLOTS_KEY]: { old: { due: true } }, keep: 1 };
    assert.deepEqual(callFollowUpPatch(meta, "follow_up", at), {
      nextAction: "follow_up",
      nextFollowUpAt: at,
      metadata: { keep: 1 },
    });
  });

  it("does not write follow-up fields to the lead from recordCall", async () => {
    let leadData: Record<string, unknown> = {};
    const row = (extra = {}) => ({ id: "x", createdAt: new Date(), updatedAt: new Date(), ...extra });
    const tx = {
      crmCall: { create: async () => row(), update: async () => row(), findUniqueOrThrow: async () => row() },
      crmLeadFeedback: { create: async () => row() },
      crmLeadActivity: { create: async () => row() },
      crmLead: {
        update: async (a: { data: Record<string, unknown> }) => { leadData = a.data; },
        updateMany: async () => ({ count: 0 }),
      },
    };
    const prisma = {
      crmFeedbackType: { findFirst: async () => ({ id: "ft" }) },
      activityEvent: { create: async () => row() },
      $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx),
    };
    const shared = {
      requireLead: async () => ({ id: "l", name: "L", phone: "+201000000000", phoneNormalized: null, ownerEmployeeId: null, metadata: {} }),
      assertCanEditLead: async () => undefined,
      ensureDefaultFeedbackTypes: async () => undefined,
      writeHistory: async () => undefined,
      actorName: async () => "A",
    };
    const service = new CrmCallsService(prisma as never, shared as never);
    await service
      .recordCall("c", { userId: "u", role: "admin" } as never, "l", {
        status: "unknown",
        nextAction: "none",
        nextFollowUpAt: null,
      })
      .catch((e) => {
        if (!Object.keys(leadData).length) throw e;
      });
    assert.ok(leadData.lastActivityAt);
    assert.ok(!("nextFollowUpAt" in leadData));
    assert.ok(!("nextAction" in leadData));
  });
});

describe("reminders", () => {
  it("cover every action except none", () => {
    for (const action of ["call", "whatsapp", "email", "meeting", "follow_up", "send_proposal"]) {
      assert.ok(isRemindableFollowUpAction(action), action);
    }
    assert.ok(!isRemindableFollowUpAction("none"));
  });
});

describe("follow-up reminders", () => {
  const due = new Date("2027-01-03T12:00:00Z");
  const at = (minutes: number) => dueReminderSlots(due, new Date(due.getTime() + minutes * 60_000));

  it("reminds an hour before, 15 minutes before, on time, then says late", () => {
    assert.deepEqual(at(-61), []);
    assert.deepEqual(at(-60), ["hour"]);
    assert.deepEqual(at(-40), []);
    assert.deepEqual(at(-15), ["advance"]);
    assert.deepEqual(at(0), ["due"]);
    assert.deepEqual(at(10), []);
    assert.deepEqual(at(15), ["late"]);
    assert.deepEqual(at(76), []);
  });
});

describe("a client rings a seller", () => {
  const setup = (create: () => Promise<unknown>) => {
    const seen: Record<string, Record<string, unknown>> = {};
    const tx = {
      crmCall: { create: (a: { data: Record<string, unknown> }) => { seen.call = a.data; return create(); }, update: async () => ({}) },
      crmLeadActivity: { create: async (a: { data: Record<string, unknown> }) => { seen.activity = a.data; return { id: "a" }; } },
      crmLead: { update: async (a: { data: Record<string, unknown> }) => { seen.lead = a.data; } },
    };
    const service = new CrmCallsService(
      { $transaction: async (fn: (t: typeof tx) => unknown) => fn(tx) } as never,
      {
        requireLead: async () => ({ id: "l", phone: "+201000000000", lastActivityAt: null }),
        actorName: async () => "Mona",
      } as never
    );
    const ring = (status: string) =>
      service.recordRing("c", { userId: "u", employeeId: "e" } as never, "l", { externalCallId: "ring-1", status });
    return { seen, ring };
  };

  it("names the seller and never counts as the seller's own activity", async () => {
    const { seen, ring } = setup(async () => ({ id: "x" }));
    await ring("missed");
    assert.equal(seen.activity.title, "العميل رن على Mona");
    assert.equal(seen.activity.description, "لم يتم الرد");
    assert.equal(seen.activity.actorEmployeeId, undefined);
    assert.equal(seen.call.direction, "incoming");
    assert.equal(seen.lead, undefined);
  });

  it("accepts the same ring twice without a second entry", async () => {
    const { seen, ring } = setup(async () => {
      throw new Prisma.PrismaClientKnownRequestError("dup", { code: "P2002", clientVersion: "x" });
    });
    assert.deepEqual(await ring("answered"), { ok: true });
    assert.equal(seen.activity, undefined);
  });
});

describe("working a late lead", () => {
  const closes = async (type: string) => {
    const closed: { where: { nextFollowUpAt: { lte: Date } }; data: unknown }[] = [];
    const prisma = {
      crmLeadActivity: { create: async () => ({ occurredAt: new Date() }) },
      crmLead: {
        update: async () => ({}),
        updateMany: async (a: (typeof closed)[number]) => { closed.push(a); },
      },
    };
    await new CrmSharedService(prisma as never, {} as never).writeLeadActivity("c", {
      leadId: "l",
      type: type as never,
      title: "t",
      actorId: "u",
    });
    return closed;
  };

  it("closes only a passed date, for any follow-up action", async () => {
    for (const type of ["whatsapp", "note", "feedback", "stage_change"]) {
      const [close] = await closes(type);
      assert.ok(close.where.nextFollowUpAt.lte <= new Date());
      assert.deepEqual(close.data, { nextFollowUpAt: null, nextAction: "none" });
    }
  });

  it("creating or reassigning a lead leaves it late", async () => {
    assert.equal((await closes("created")).length, 0);
    assert.equal((await closes("assignment")).length, 0);
  });
});
