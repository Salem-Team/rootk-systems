import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hideLostLeads } from "../src/crm/crm-access";
import { CrmLeadsService } from "../src/crm/crm-leads.service";
import { buildLeadWhere } from "../src/crm/crm-leads-query";
import { CrmSharedService } from "../src/crm/crm-shared.service";

const admin = { userId: "a", role: "admin", employeeId: "a" } as const;
const sales = { userId: "s", role: "employee", employeeId: "s" } as const;
const HIDE = { stage: { is: { category: "lost" } } };

const STAGES = [
  { id: "new", name: "New Lead", category: "open" },
  { id: "won", name: "Won", category: "won" },
  { id: "lost", name: "Lost", category: "lost" },
];

function setup(lead: Record<string, unknown>, duplicate: unknown = null) {
  const writes: Record<string, unknown>[] = [];
  const row = {
    id: "l", name: "L", phone: "+201000000000", phoneNormalized: "+201000000000",
    metadata: {}, recordType: "lead", deletedAt: null, ownerEmployeeId: "s",
    tags: [], createdAt: new Date(), updatedAt: new Date(), ...lead,
  };
  const prisma = {
    crmStage: {
      findFirst: async ({ where }: { where: { id?: string } }) =>
        where.id ? (STAGES.find((s) => s.id === where.id) ?? null) : STAGES[0],
    },
    crmLead: {
      findFirst: async () => duplicate,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        return { ...row, ...data };
      },
    },
    activityEvent: { create: async () => ({}) },
    activity: { create: async () => ({}) },
  };
  const shared = {
    requireLead: async () => row,
    writeHistory: async () => undefined,
    actorName: async () => "A",
  };
  return {
    writes,
    service: new CrmLeadsService(prisma as never, shared as never, {} as never),
  };
}

describe("lost lead visibility", () => {
  const shared = new CrmSharedService({} as never, {} as never);

  it("hides lost leads from everyone but admins", () => {
    assert.deepEqual(hideLostLeads(admin), {});
    assert.deepEqual(hideLostLeads(sales), { NOT: HIDE });
  });

  it("survives an employee asking for lost leads explicitly", () => {
    for (const query of [{ lossReason: "any" }, { stageId: "lost" }, { search: "x" }]) {
      const where = buildLeadWhere(shared, "c", sales, query, ["s"]);
      assert.deepEqual(where.NOT, HIDE);
      assert.deepEqual(where.ownerEmployeeId, { in: ["s"] });
    }
    assert.equal(buildLeadWhere(shared, "c", admin, { lossReason: "any" }, null).NOT, undefined);
  });
});

describe("restoring a lead", () => {
  it("is admin-only", async () => {
    const { service, writes } = setup({ stageId: "lost" });
    await assert.rejects(service.restoreLead("c", sales, "l"), /Only an admin/);
    assert.equal(writes.length, 0);
  });

  it("moves a lost lead to the first open stage", async () => {
    const { service, writes } = setup({ stageId: "lost" });
    await service.restoreLead("c", admin, "l");
    assert.equal(writes[0]!.stageId, "new");
    assert.equal(writes[0]!.lossReasonTypeId, null);
    assert.equal(writes[0]!.status, "active");
  });

  it("undeletes and keeps the stage", async () => {
    const { service, writes } = setup({ stageId: "won", deletedAt: new Date() });
    await service.restoreLead("c", admin, "l");
    assert.equal(writes[0]!.deletedAt, null);
    assert.equal(writes[0]!.isArchived, false);
    assert.ok(!("stageId" in writes[0]!));
  });

  it("refuses when the phone now belongs to another lead", async () => {
    const { service, writes } = setup(
      { stageId: "new", deletedAt: new Date() },
      { id: "other", name: "O", phone: "+201000000000", phoneNormalized: "+201000000000", ownerEmployeeId: "s", stageId: "new" }
    );
    await assert.rejects(service.restoreLead("c", admin, "l"));
    assert.equal(writes.length, 0);
  });

  it("refuses a lead that is neither deleted nor lost", async () => {
    const { service } = setup({ stageId: "new" });
    await assert.rejects(service.restoreLead("c", admin, "l"), /not deleted or lost/);
  });
});
