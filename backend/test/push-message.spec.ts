import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { companyAllowsPush, pushText, userAllowsPush } from "../src/notifications/push-message";
import { PushService } from "../src/notifications/push.service";

describe("push wording", () => {
  it("matches the bell, in the reader's language", () => {
    const row = {
      titleKey: "notifications.crmFollowUpDueTitle",
      bodyKey: "notifications.crmFollowUpAdvanceBody",
      vars: { name: "كريم", action: "whatsapp", at: "2026-12-22T12:53:00.000Z" },
    };
    const ar = pushText(row, "ar")!;
    assert.equal(ar.title, "ميعاد واتساب دلوقتي");
    assert.match(ar.body, /كريم.*2:53/);
    assert.match(pushText(row, "en")!.title, /WhatsApp/);
  });

  it("fills lateness and skips unknown keys", () => {
    const late = { titleKey: "notifications.lateCheckInTitle", bodyKey: "notifications.lateCheckInBody" };
    assert.match(pushText({ ...late, vars: { name: "منى", minutes: 75 } }, "ar")!.body, /1س 15د/);
    assert.equal(pushText({ titleKey: "x", bodyKey: "y" }, "ar"), null);
  });
});

describe("push rules", () => {
  const work = { category: "work", priority: "normal" };
  it("respects quiet hours in Cairo and the personal switches", () => {
    const quiet = { quietHoursEnabled: true };
    const night = new Date("2026-12-22T21:30:00Z");
    assert.equal(companyAllowsPush(quiet, work, night), false);
    assert.equal(companyAllowsPush(quiet, { ...work, priority: "urgent" }, night), true);
    assert.equal(companyAllowsPush(quiet, work, new Date("2026-12-22T10:00:00Z")), true);
    assert.equal(companyAllowsPush({ push: false }, work), false);
    assert.equal(userAllowsPush({ push: false }, "work"), false);
    assert.equal(userAllowsPush({ leaveUpdates: false }, "leave"), false);
    assert.equal(userAllowsPush(null, "leave"), true);
  });
});

describe("push delivery", () => {
  it("sends to every phone, drops removed ones, and never throws", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const file = join(mkdtempSync(join(tmpdir(), "push-")), "account.json");
    writeFileSync(file, JSON.stringify({
      project_id: "demo", client_email: "a@demo",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    }));
    process.env.FIREBASE_SERVICE_ACCOUNT_FILE = file;
    const deleted: string[] = [];
    let where: any;
    const push = new PushService({
      companySettings: { findUnique: async () => null },
      pushDevice: {
        findMany: async (q: any) => {
          where = q.where.user;
          return ["alive", "gone"].map((token) => ({ token, user: { preferences: null } }));
        },
        deleteMany: async (q: any) => deleted.push(q.where.token),
      },
    } as never);
    const sent: any[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: any) => {
      if (String(url).includes("oauth2")) return Response.json({ access_token: "t", expires_in: 3600 });
      const { message } = JSON.parse(init.body);
      sent.push(message);
      return message.token === "gone"
        ? new Response('{"errorCode":"UNREGISTERED"}', { status: 404 })
        : Response.json({});
    }) as never;
    const row = {
      id: "n1", companyId: "c", category: "work", priority: "normal", audience: "admin",
      titleKey: "notifications.taskAssignedTitle", bodyKey: "notifications.taskAssignedBody",
      vars: {}, recipientIds: ["u1"], actorId: "boss", href: "/tasks", entityType: null, entityId: null,
    };
    try {
      await push.deliver(row as never);
      assert.deepEqual(where.id, { in: ["u1"], not: "boss" });
      assert.deepEqual(sent.map((m) => m.token), ["alive", "gone"]);
      assert.equal(sent[0].android.notification.channel_id, "rootk_alerts");
      assert.deepEqual(deleted, ["gone"]);
      globalThis.fetch = (async () => { throw new Error("offline"); }) as never;
      await push.deliver(row as never);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});
