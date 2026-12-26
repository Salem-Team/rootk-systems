import {
  fetchCrmActivities,
  fetchCrmFeedbackList,
  fetchCrmLead,
  fetchCrmLeadTimeline,
  postCrmLeadActivity,
  postCrmLeadFeedback,
  postCrmQuotationExport,
} from "@/api/crm.api";
import { isApiMode } from "@/lib/env";
import { enrichWithAudit, touchEntity } from "@/lib/entity";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { createId } from "@/lib/id";
import {
  ensureCrmList,
  ensureLeadFeedbackList,
  ensureLeadTimeline,
  ensurePaginatedActivities,
} from "@/lib/crm-normalize";
import { emitCrmUpdated } from "@/lib/events";
import { resolveAccountFullName } from "@/lib/user-display-name";
import { paginateItems } from "@/lib/list-pagination";
import {
  crmLeadActivityRepository,
  crmLeadFeedbackRepository,
  crmLeadRepository,
} from "@/repositories/crm.repository";
import { activityRepository, userRepository } from "@/repositories";
import {
  leadActivitySchema,
  leadFeedbackSchema,
  type LeadActivityInput,
  type LeadFeedbackInput,
} from "@/schemas/crm.schema";
import { fromError, ok } from "@/services/api-result";
import { simulateDelay } from "@/services/fake-api";
import { notifyCrmFeedbackMentions } from "@/services/notify-crm.service";
import { getSessionUserId, useSessionStore } from "@/stores/session-store";
import type { ApiResponse } from "@/types";
import type {
  CrmLeadActivity,
  CrmLeadFeedback,
  PaginatedActivities,
} from "@/types/crm";
import {
  actorEmployeeId,
  assertCap,
  assertLeadAccess,
  findReadableCrmLead,
  resolveCrmOwnerIds,
  ensureCatalog,
  writeHistory,
} from "@/services/crm/crm-shared";
import { clearLocalCrmFollowUpReminders } from "@/services/crm/crm-follow-up-reminders.service";

export async function addCrmLeadActivity(
  leadId: string,
  input: LeadActivityInput
): Promise<ApiResponse<CrmLeadActivity | null>> {
  if (isApiMode()) return postCrmLeadActivity(leadId, input);
  try {
    assertCap("edit");
    await simulateDelay();
    const lead = await crmLeadRepository.findById(leadId);
    if (!lead) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    const parsed = leadActivitySchema.parse(input);
    const actorId = getSessionUserId() || "system";
    const now = parsed.occurredAt ?? new Date().toISOString();
    const row = enrichWithAudit(
      {
        id: createId("crm-act"),
        leadId,
        type: parsed.type,
        title: parsed.title,
        description: parsed.description ?? "",
        actorEmployeeId: actorEmployeeId(),
        occurredAt: now,
      },
      actorId
    );
    await crmLeadActivityRepository.create(row);
    await crmLeadRepository.update(lead.id, touchEntity(lead, actorId, { lastActivityAt: now })
    );
    await writeHistory({
      leadId,
      action: "activity_added",
      actorId,
      actorName: "",
      note: parsed.title,
      previousValue: null,
      newValue: parsed.type,
    });
    emitCrmUpdated();
    return ok(row);
  } catch (error) {
    return fromError(error, null);
  }
}

export async function logCrmQuotationExport(
  leadId: string,
  input: { reference?: string } = {}
): Promise<ApiResponse<{ ok: boolean } | null>> {
  if (isApiMode()) return postCrmQuotationExport(leadId, input);
  try {
    assertCap("edit");
    const lead = await findReadableCrmLead(leadId);
    if (!lead || lead.deletedAt) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    const actorId = getSessionUserId() || "system";
    const actorName = resolveAccountFullName(useSessionStore.getState().user) || "";
    const reference = String(input.reference ?? "").trim().slice(0, 40);
    const now = new Date().toISOString();
    const title = "تصدير كوتشين PDF";
    const description = reference ? `رقم الملف ${reference}` : "تم تصدير الكوتشين PDF";
    await crmLeadActivityRepository.create(
      enrichWithAudit(
        {
          id: createId("crm-act"),
          leadId,
          type: "other" as const,
          title,
          description,
          actorEmployeeId: actorEmployeeId(),
          actorName,
          occurredAt: now,
        },
        actorId
      )
    );
    await crmLeadRepository.update(
      lead.id,
      touchEntity(lead, actorId, { lastActivityAt: now })
    );
    await writeHistory({
      leadId,
      action: "activity_added",
      actorId,
      actorName,
      note: title,
      previousValue: null,
      newValue: reference || "quotation_pdf",
    });
    await activityRepository.create(
      enrichWithAudit(
        {
          id: createId("act"),
          type: "crm_quotation_exported",
          title,
          description: reference
            ? `${actorName || "—"} · ${lead.name} · ${reference}`
            : `${actorName || "—"} · ${lead.name}`,
          employeeId: actorEmployeeId() || lead.ownerEmployeeId || undefined,
          timestamp: now,
        },
        actorId
      )
    );
    emitCrmUpdated();
    return ok({ ok: true });
  } catch (error) {
    return fromError(error, null);
  }
}

export async function getCrmLeadTimeline(
  leadId: string
): Promise<ApiResponse<CrmLeadActivity[]>> {
  if (isApiMode()) {
    const leadRes = await fetchCrmLead(leadId);
    if (!leadRes.success || !leadRes.data) {
      return { ...leadRes, data: [] };
    }
    try {
      await assertLeadAccess(leadRes.data);
    } catch (error) {
      return fromError(error, []);
    }
    const res = await fetchCrmLeadTimeline(leadId);
    return { ...res, data: ensureLeadTimeline(res.data) };
  }
  try {
    await simulateDelay();
    assertCap("view");
    const lead = await findReadableCrmLead(leadId);
    if (!lead) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    const items = (await crmLeadActivityRepository.findAll())
      .filter((a) => a.leadId === leadId)
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    return ok(items);
  } catch (error) {
    return fromError(error, []);
  }
}

export async function addCrmLeadFeedback(
  leadId: string,
  input: LeadFeedbackInput
): Promise<ApiResponse<CrmLeadFeedback | null>> {
  if (isApiMode()) return postCrmLeadFeedback(leadId, input);
  try {
    assertCap("edit");
    await simulateDelay();
    const lead = await crmLeadRepository.findById(leadId);
    if (!lead) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    const parsed = leadFeedbackSchema.parse(input);
    const actorId = getSessionUserId() || "system";
    const now = new Date().toISOString();
    const { feedbackTypes: types, stages } = await ensureCatalog();
    const feedbackTypeId =
      parsed.feedbackTypeId ||
      types.find((x) => x.active && x.name.toLowerCase() === "other")?.id ||
      types.find((x) => x.active)?.id ||
      "";
    if (!feedbackTypeId) {
      throw new ValidationError("No feedback type available");
    }
    const callAnswered = parsed.callAnswered ?? true;
    const meetingMode =
      parsed.nextAction === "meeting" ? (parsed.meetingMode ?? null) : null;
    const meetingLocation =
      meetingMode === "offline" ? (parsed.meetingLocation ?? null) : null;
    const mentionedUserIds = (parsed.mentionedUserIds ?? []).filter(
      (id) => id && id !== actorId
    );
    const directory = await userRepository.findAll();
    const nameById = new Map(
      directory.map((user) => [
        user.id,
        resolveAccountFullName(user) || user.email,
      ])
    );
    const mentionedUsers = mentionedUserIds.map((id) => ({
      id,
      name: nameById.get(id) ?? id,
    }));
    const row = enrichWithAudit(
      {
        id: createId("crm-fb"),
        leadId,
        feedbackTypeId,
        customerFeedback: parsed.customerFeedback ?? "",
        callAnswered,
        nextAction: parsed.nextAction ?? "follow_up",
        nextFollowUpAt: parsed.nextFollowUpAt ?? null,
        meetingMode,
        meetingLocation,
        notes: parsed.notes ?? "",
        recordedByEmployeeId: actorEmployeeId() || lead.ownerEmployeeId || null,
        mentionedUserIds,
        mentionedUsers,
      },
      actorId
    );
    await crmLeadFeedbackRepository.create(row);
    if (
      parsed.nextFollowUpAt !== undefined &&
      parsed.nextFollowUpAt !== lead.nextFollowUpAt
    ) {
      clearLocalCrmFollowUpReminders(leadId);
    }
    const nextStageId = parsed.stageId ?? lead.stageId;
    const nextStage = stages.find((s) => s.id === nextStageId);
    const selectedType = types.find((x) => x.id === feedbackTypeId);
    let lossReasonTypeId = lead.lossReasonTypeId;
    if (
      selectedType?.isLossReason &&
      parsed.feedbackTypeId &&
      nextStage?.category === "lost"
    ) {
      lossReasonTypeId = feedbackTypeId;
    }
    if (nextStage?.category === "lost") {
      if (!lossReasonTypeId) {
        throw new ValidationError("Please select a loss reason");
      }
    }
    await crmLeadRepository.update(
      lead.id,
      touchEntity(lead, actorId, {
        nextAction: parsed.nextAction ?? lead.nextAction,
        nextFollowUpAt: parsed.nextFollowUpAt ?? lead.nextFollowUpAt,
        lastActivityAt: now,
        ...(parsed.stageId ? { stageId: parsed.stageId } : {}),
        ...(parsed.tags ? { tags: parsed.tags } : {}),
        ...(lossReasonTypeId !== lead.lossReasonTypeId
          ? { lossReasonTypeId }
          : {}),
        ...(nextStage?.category === "lost" ? { convertedAt: null } : {}),
        ...(nextStage?.category === "won"
          ? { convertedAt: new Date().toISOString() }
          : {}),
      })
    );
    const callLabel = callAnswered ? "answered" : "no_answer";
    const activity = enrichWithAudit(
      {
        id: createId("crm-act"),
        leadId,
        type: "feedback" as const,
        title: `Feedback: ${callLabel}`,
        description: parsed.customerFeedback || "",
        actorEmployeeId: actorEmployeeId(),
        occurredAt: now,
      },
      actorId
    );
    await crmLeadActivityRepository.create(activity);
    await writeHistory({
      leadId,
      action: "feedback_added",
      actorId,
      actorName: "",
      note: callLabel,
      previousValue: null,
      newValue: parsed.stageId ?? feedbackTypeId,
    });
    await notifyCrmFeedbackMentions({
      leadId,
      leadName: lead.name,
      feedbackId: row.id,
      actorId,
      recipientIds: mentionedUserIds,
    });
    emitCrmUpdated();
    return ok(row);
  } catch (error) {
    return fromError(error, null);
  }
}

export async function getCrmFeedbackList(
  filters: { leadId?: string; feedbackTypeId?: string } = {}
): Promise<ApiResponse<CrmLeadFeedback[]>> {
  if (isApiMode()) {
    const res = await fetchCrmFeedbackList(filters);
    return { ...res, data: ensureLeadFeedbackList(res.data) };
  }
  try {
    await simulateDelay();
    assertCap("view");
    if (filters.leadId) {
      const lead = await findReadableCrmLead(filters.leadId);
      if (!lead) return ok([]);
      await assertLeadAccess(lead);
      const items = (await crmLeadFeedbackRepository.findAll())
        .filter((row) => row.leadId === filters.leadId)
        .filter((row) =>
          filters.feedbackTypeId
            ? row.feedbackTypeId === filters.feedbackTypeId
            : true
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return ok(items);
    }
    let items = await crmLeadFeedbackRepository.findAll();
    const allowed = await resolveCrmOwnerIds();
    if (allowed !== null) {
      const leads = await crmLeadRepository.findAll();
      const visible = new Set(
        leads
          .filter((l) => l.ownerEmployeeId && allowed.includes(l.ownerEmployeeId))
          .map((l) => l.id)
      );
      items = items.filter((f) => visible.has(f.leadId));
    }
    if (filters.leadId) items = items.filter((f) => f.leadId === filters.leadId);
    if (filters.feedbackTypeId) {
      items = items.filter((f) => f.feedbackTypeId === filters.feedbackTypeId);
    }
    return ok(items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  } catch (error) {
    return fromError(error, []);
  }
}

export async function getCrmActivities(
  page = 1,
  pageSize = 20
): Promise<ApiResponse<PaginatedActivities>> {
  if (isApiMode()) {
    const res = await fetchCrmActivities(page, pageSize);
    return { ...res, data: ensurePaginatedActivities(res.data) };
  }
  try {
    await simulateDelay();
    assertCap("view");
    let items = await crmLeadActivityRepository.findAll();
    const leads = await crmLeadRepository.findAll();
    const leadNameById = new Map(leads.map((l) => [l.id, l.name]));
    const allowed = await resolveCrmOwnerIds();
    if (allowed !== null) {
      // Keep soft-deleted leads in the feed — activities are append-only history.
      const visible = new Set(
        leads
          .filter((l) => l.ownerEmployeeId && allowed.includes(l.ownerEmployeeId))
          .map((l) => l.id)
      );
      items = items.filter((a) => visible.has(a.leadId));
    }
    const sorted = items
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
      .map((a) => ({
        ...a,
        leadName: leadNameById.get(a.leadId) ?? a.leadName,
      }));
    return ok(paginateItems(sorted, page, pageSize));
  } catch (error) {
    return fromError(error, ensurePaginatedActivities(null));
  }
}
