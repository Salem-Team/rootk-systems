import {
  deleteCrmLead,
  fetchCrmLead,
  fetchCrmLeadCounts,
  fetchCrmLeads,
  postCrmBulkLeads,
  postCrmLeadRestore,
  type CrmLeadStageCounts,
} from "@/api/crm.api";
import { isApiMode } from "@/lib/env";
import { isAdminRole } from "@/constants/roles";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { filterStoredLeads, leadListMode } from "@/services/crm/crm-lead-list-filter";
import { appendLossReasonNote } from "@/lib/crm/loss-reason";
import { ensurePaginatedLeads } from "@/lib/crm-normalize";
import { emitCrmUpdated } from "@/lib/events";
import { crmLeadRepository } from "@/repositories/crm.repository";
import {
  bulkLeadsSchema,
  type BulkLeadsInput,
} from "@/schemas/crm.schema";
import { fromError, ok } from "@/services/api-result";
import { simulateDelay } from "@/services/fake-api";
import { getSessionRole, getSessionUserId } from "@/stores/session-store";
import type { ApiResponse } from "@/types";
import type { CrmLead, CrmLeadFilters, PaginatedLeads } from "@/types/crm";
import {
  assertCap,
  assertLeadAccess,
  crmLeadFilterScope,
  ensureCatalog,
  findReadableCrmLead,
  scopeCrmFiltersToActor,
  writeHistory,
} from "@/services/crm/crm-shared";
import { updateCrmLead } from "@/services/crm/crm-lead-mutations.service";

export { createCrmLead, updateCrmLead } from "@/services/crm/crm-lead-mutations.service";

export async function getCrmLeadCounts(
  filters: Pick<
    CrmLeadFilters,
    | "status"
    | "source"
    | "ownerEmployeeId"
    | "search"
    | "tag"
    | "followUp"
    | "recordType"
  > = {}
): Promise<ApiResponse<CrmLeadStageCounts>> {
  const scoped = scopeCrmFiltersToActor(filters);
  if (isApiMode()) {
    return fetchCrmLeadCounts(scoped);
  }
  try {
    await simulateDelay();
    assertCap("view");
    await ensureCatalog();
    const withType = {
      ...scoped,
      status: scoped.status ?? "active",
      recordType: scoped.recordType ?? "lead",
    };
    const all = await crmLeadRepository.findForList(leadListMode(withType));
    const filtered = await filterStoredLeads(
      all,
      withType,
      await crmLeadFilterScope()
    );
    const byStage: Record<string, number> = {};
    for (const lead of filtered) {
      byStage[lead.stageId] = (byStage[lead.stageId] ?? 0) + 1;
    }
    return ok({ total: filtered.length, byStage });
  } catch (error) {
    return fromError(error, { total: 0, byStage: {} });
  }
}

/** Every matching lead. The API caps a page at 100, so one large request silently truncates. */
export async function getAllCrmLeads(
  filters: Omit<CrmLeadFilters, "page" | "pageSize"> = {}
): Promise<ApiResponse<CrmLead[]>> {
  // Rows can shift between pages while people edit, so key by id.
  const byId = new Map<string, CrmLead>();
  for (let page = 1; ; page += 1) {
    const res = await getCrmLeads({ ...filters, page, pageSize: 100 });
    if (!res.success) return { ...res, data: [] };
    for (const lead of res.data.items) byId.set(lead.id, lead);
    if (page >= res.data.totalPages) return { ...res, data: [...byId.values()] };
  }
}

export async function getCrmLeads(
  filters: CrmLeadFilters = {}
): Promise<ApiResponse<PaginatedLeads>> {
  const scoped = scopeCrmFiltersToActor(filters);
  if (isApiMode()) {
    const res = await fetchCrmLeads(scoped);
    return { ...res, data: ensurePaginatedLeads(res.data) };
  }
  try {
    await simulateDelay();
    assertCap("view");
    await ensureCatalog();
    const all = await crmLeadRepository.findForList(leadListMode(scoped));
    let filtered = await filterStoredLeads(all, scoped, await crmLeadFilterScope());
    const sort = filters.sort ?? "updatedAt";
    const order = filters.order ?? "desc";
    filtered = [...filtered].sort((a, b) => {
      const av = String(a[sort] ?? "");
      const bv = String(b[sort] ?? "");
      return order === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
    });
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? 20));
    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    return ok({
      items: filtered.slice(start, start + pageSize),
      total,
      page,
      pageSize,
      totalPages,
    });
  } catch (error) {
    return fromError(error, {
      items: [],
      total: 0,
      page: 1,
      pageSize: 20,
      totalPages: 1,
    });
  }
}

export async function getCrmLead(
  id: string
): Promise<ApiResponse<CrmLead | null>> {
  if (isApiMode()) {
    const res = await fetchCrmLead(id);
    if (res.data) {
      try {
        await assertLeadAccess(res.data);
      } catch (error) {
        return fromError(error, null);
      }
    }
    return res;
  }
  try {
    await simulateDelay();
    assertCap("view");
    const lead = await findReadableCrmLead(id);
    if (!lead) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    return ok(lead);
  } catch (error) {
    return fromError(error, null);
  }
}

export async function removeCrmLead(
  id: string
): Promise<ApiResponse<{ ok: boolean }>> {
  if (isApiMode()) return deleteCrmLead(id);
  try {
    assertCap("delete");
    await simulateDelay();
    const existing = await crmLeadRepository.findById(id);
    if (!existing) throw new NotFoundError("Lead not found");
    await assertLeadAccess(existing);
    await crmLeadRepository.delete(id);
    await writeHistory({
      leadId: id,
      action: "lead_deleted",
      actorId: getSessionUserId() || "system",
      actorName: "",
      note: "Lead deleted",
      previousValue: existing.name,
      newValue: null,
    });
    emitCrmUpdated();
    return ok({ ok: true });
  } catch (error) {
    return fromError(error, { ok: false });
  }
}

/** Admin-only: bring a deleted or lost lead back as an active lead. */
export async function restoreCrmLead(
  id: string
): Promise<ApiResponse<CrmLead | null>> {
  if (isApiMode()) return postCrmLeadRestore(id);
  try {
    if (!isAdminRole(getSessionRole())) {
      throw new ForbiddenError("Only an admin can restore leads");
    }
    const lead = await findReadableCrmLead(id);
    if (!lead) throw new NotFoundError("Lead not found");
    const { stages } = await ensureCatalog();
    const stage = stages.find((s) => s.id === lead.stageId);
    const target =
      stage && stage.category !== "lost"
        ? stage
        : [...stages]
            .sort((a, b) => a.sortOrder - b.sortOrder)
            .find((s) => s.active && s.category === "open");
    if (!target) throw new ValidationError("No open stage to restore to");
    const restored = await crmLeadRepository.restore(id);
    if (!restored) throw new NotFoundError("Lead not found");
    const row = await crmLeadRepository.update(id, {
      ...restored,
      status: "active",
      ...(target === stage
        ? {}
        : { stageId: target.id, subStageId: null, lossReasonTypeId: null }),
    });
    await writeHistory({
      leadId: id,
      action: "lead_restored",
      actorId: getSessionUserId() || "system",
      actorName: "",
      note: "Lead restored",
      previousValue: lead.deletedAt ? "deleted" : (stage?.name ?? null),
      newValue: target.name,
    });
    emitCrmUpdated();
    return ok(row);
  } catch (error) {
    return fromError(error, null);
  }
}

export async function bulkUpdateCrmLeads(
  input: BulkLeadsInput
): Promise<ApiResponse<{ updated: number }>> {
  if (isApiMode()) return postCrmBulkLeads(input);
  try {
    assertCap("edit");
    await simulateDelay();
    const parsed = bulkLeadsSchema.parse(input);
    if (parsed.action === "assign") assertCap("assign");
    let updated = 0;
    for (const id of parsed.ids) {
      if (parsed.action === "assign") {
        const res = await updateCrmLead(id, {
          ownerEmployeeId: parsed.value || null,
        });
        if (res.success) updated++;
      } else if (parsed.action === "change_stage") {
        const existing = await crmLeadRepository.findById(id);
        if (!existing) continue;
        const reasonName =
          (await ensureCatalog()).feedbackTypes.find(
            (ft) => ft.id === parsed.lossReasonTypeId
          )?.name ?? "Lost";
        const nextNotes = appendLossReasonNote(
          existing.notes ?? "",
          reasonName,
          parsed.lossReasonDetails ?? ""
        );
        const res = await updateCrmLead(id, {
          stageId: parsed.value,
          ...(parsed.lossReasonTypeId
            ? { lossReasonTypeId: parsed.lossReasonTypeId }
            : {}),
          ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
        });
        if (res.success) updated++;
      } else if (parsed.action === "change_status") {
        const res = await updateCrmLead(id, {
          status: (parsed.value as CrmLead["status"]) ?? "active",
        });
        if (res.success) updated++;
      } else if (parsed.action === "archive") {
        const res = await updateCrmLead(id, { status: "archived" });
        if (res.success) updated++;
      } else if (parsed.action === "delete") {
        const res = await removeCrmLead(id);
        if (res.success) updated++;
      }
    }
    emitCrmUpdated();
    return ok({ updated });
  } catch (error) {
    return fromError(error, { updated: 0 });
  }
}
