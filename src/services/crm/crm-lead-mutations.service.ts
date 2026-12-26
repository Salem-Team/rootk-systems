import { patchCrmLead, postCrmLead } from "@/api/crm.api";
import { isApiMode } from "@/lib/env";
import { enrichWithAudit, touchEntity } from "@/lib/entity";
import {
  ContactIdentityError,
  detectContactKind,
  resolveCrmContact,
} from "@/lib/crm/contact-identity";
import { canonicalContactKeys, cleanContactLabel } from "@/lib/crm/lead-contacts";
import { canonicalPhoneOrNull } from "@/lib/phone-normalize";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import { createId } from "@/lib/id";
import { canCrm, mustOwnCreatedCrmLead } from "@/lib/crm-policies";
import {
  describeRequestBudgetChange,
  requestBudgetChange,
} from "@/lib/crm/request-budget-change";
import { emitCrmUpdated } from "@/lib/events";
import { resolveAccountFullName } from "@/lib/user-display-name";
import { activityRepository } from "@/repositories/activity.repository";
import {
  crmLeadActivityRepository,
  crmLeadRepository,
} from "@/repositories/crm.repository";
import {
  createLeadSchema,
  updateLeadSchema,
  type CreateLeadInput,
  type UpdateLeadInput,
} from "@/schemas/crm.schema";
import { fromError, ok } from "@/services/api-result";
import { simulateDelay } from "@/services/fake-api";
import {
  authPermissionSet,
  getSessionRole,
  getSessionUserId,
  useSessionStore,
} from "@/stores/session-store";
import type { ApiResponse } from "@/types";
import type { CrmLead } from "@/types/crm";
import {
  actorEmployeeId,
  assertCap,
  assertLeadAccess,
  resolveCrmOwnerIds,
  ensureCatalog,
  writeHistory,
} from "@/services/crm/crm-shared";
import { clearLocalCrmFollowUpReminders } from "@/services/crm/crm-follow-up-reminders.service";
import { notifyCrmLeadAssigned } from "@/services/notify-crm.service";

function leadCanonicalKeys(lead: CrmLead): string[] {
  return canonicalContactKeys([
    {
      phoneNormalized:
        lead.phoneNormalized ?? canonicalPhoneOrNull(lead.phone),
    },
    ...(lead.contacts ?? []),
  ]);
}

function resolvePayloadContacts(
  parsed: {
    phone: string;
    contactKind?: unknown;
    contacts?: Array<{ phone: string; kind?: unknown; label?: unknown }>;
  },
  previous?: CrmLead
) {
  if (parsed.contacts && parsed.contacts.length > 0) {
    const rows = parsed.contacts.map((row, index) => {
      const resolved = resolveLeadContact(
        row.phone,
        row.kind,
        index === 0
          ? previous
            ? { phone: previous.phone, phoneNormalized: previous.phoneNormalized }
            : undefined
          : undefined
      );
      const label = index === 0 ? null : cleanContactLabel(row.label);
      return label ? { ...resolved, label } : resolved;
    });
    const keys = canonicalContactKeys(rows);
    if (keys.length !== new Set(keys).size) {
      throw new ValidationError("Duplicate contact on the same lead", {
        code: "INVALID_CONTACT",
      });
    }
    return { primary: rows[0]!, extras: rows.slice(1) };
  }
  const primary = resolveLeadContact(
    parsed.phone,
    parsed.contactKind,
    previous
      ? { phone: previous.phone, phoneNormalized: previous.phoneNormalized }
      : undefined
  );
  return { primary, extras: previous?.contacts ?? [] };
}

async function throwIfContactTaken(
  keys: string[],
  opts?: { excludeLeadId?: string; recordType?: "lead" | "cold_call" }
) {
  if (keys.length === 0) return;
  const recordType = opts?.recordType ?? "lead";
  const clash = (await crmLeadRepository.findAll()).find((lead) => {
    if (opts?.excludeLeadId && lead.id === opts.excludeLeadId) return false;
    if ((lead.recordType ?? "lead") !== recordType) return false;
    const existingKeys = leadCanonicalKeys(lead);
    return keys.some((key) => existingKeys.includes(key));
  });
  if (clash) await throwPhoneDuplicate(clash);
}

function resolveLeadContact(
  raw: string,
  kind?: unknown,
  previous?: { phone: string; phoneNormalized?: string | null }
) {
  try {
    return resolveCrmContact({
      raw,
      kind,
      previousPhone: previous?.phone,
      previousNormalized: previous?.phoneNormalized,
    });
  } catch (error) {
    if (error instanceof ContactIdentityError) {
      throw new ValidationError(error.message, {
        code:
          error.code === "invalid_handle" ? "INVALID_CONTACT" : "INVALID_PHONE",
      });
    }
    throw error;
  }
}

async function throwPhoneDuplicate(existing: CrmLead): Promise<never> {
  const allowed = await resolveCrmOwnerIds();
  const visible =
    allowed === null ||
    Boolean(existing.ownerEmployeeId && allowed.includes(existing.ownerEmployeeId));
  if (!visible) {
    throw new ConflictError("A lead with this phone number already exists", {
      code: "PHONE_DUPLICATE",
      existingLead: null,
      ownedByOther: true,
    });
  }
  throw new ConflictError("A lead with this phone number already exists", {
    code: "PHONE_DUPLICATE",
    existingLead: {
      id: existing.id,
      name: existing.name,
      phone: existing.phone,
      phoneNormalized: existing.phoneNormalized ?? canonicalPhoneOrNull(existing.phone),
      ownerEmployeeId: existing.ownerEmployeeId,
      stageId: existing.stageId,
    },
  });
}

export async function createCrmLead(
  input: CreateLeadInput
): Promise<ApiResponse<CrmLead | null>> {
  if (isApiMode()) return postCrmLead(input);
  try {
    assertCap("create");
    await simulateDelay();
    const parsed = createLeadSchema.parse(input);
    const { primary, extras } = resolvePayloadContacts(parsed);
    const phoneNormalized = primary.phoneNormalized;
    if (!phoneNormalized) {
      throw new ValidationError("Not a valid phone number", {
        code: "INVALID_PHONE",
      });
    }
    await throwIfContactTaken(canonicalContactKeys([primary, ...extras]), {
      recordType: parsed.recordType ?? "lead",
    });
    const { stages, subStages } = await ensureCatalog();
    if (!stages.some((s) => s.id === parsed.stageId)) {
      throw new ValidationError("Please select a valid stage");
    }
    const subStageId = parsed.subStageId ?? null;
    if (subStageId) {
      const sub = subStages.find((s) => s.id === subStageId);
      if (!sub || sub.stageId !== parsed.stageId) {
        throw new ValidationError("Please select a valid sub-stage");
      }
    }
    const actorId = getSessionUserId() || "system";
    const empId = actorEmployeeId()?.trim() || null;
    let ownerEmployeeId = parsed.ownerEmployeeId ?? empId;
    if (mustOwnCreatedCrmLead(getSessionRole(), authPermissionSet())) {
      if (!empId) {
        throw new ForbiddenError("You can only create leads assigned to you");
      }
      ownerEmployeeId = empId;
    } else if (ownerEmployeeId) {
      const allowed = await resolveCrmOwnerIds();
      if (allowed !== null && !allowed.includes(ownerEmployeeId)) {
        throw new ForbiddenError("You can only assign leads to people in your team");
      }
    }
    const now = new Date().toISOString();
    const row = enrichWithAudit(
      {
        id: createId("crm-lead"),
        name: parsed.name,
        phone: primary.phone,
        phoneNormalized,
        contactKind: primary.kind,
        contacts: extras,
        email: parsed.email ?? "",
        companyName: parsed.companyName ?? "",
        businessTypeId: parsed.businessTypeId ?? null,
        source: parsed.source,
        ownerEmployeeId: ownerEmployeeId ?? null,
        stageId: parsed.stageId,
        subStageId,
        status: parsed.status ?? "active",
        recordType: parsed.recordType ?? "lead",
        tags: parsed.tags ?? [],
        nextAction: parsed.nextAction ?? "none",
        nextFollowUpAt: parsed.nextFollowUpAt ?? null,
        lastActivityAt: now,
        lossReasonTypeId: null,
        notes: parsed.notes ?? "",
        request: parsed.request ?? "",
        budget: parsed.budget ?? "",
        companyLocation: parsed.companyLocation ?? "",
        convertedAt: null,
      },
      actorId
    );
    await crmLeadRepository.create(row);
    const activity = enrichWithAudit(
      {
        id: createId("crm-act"),
        leadId: row.id,
        type: "created" as const,
        title: "Lead created",
        description: `${row.name} added to CRM`,
        actorEmployeeId: empId,
        occurredAt: now,
      },
      actorId
    );
    await crmLeadActivityRepository.create(activity);
    await writeHistory({
      leadId: row.id,
      action: "lead_created",
      actorId,
      actorName: "",
      note: "Lead created",
      previousValue: null,
      newValue: row.name,
    });
    if (ownerEmployeeId) {
      const stageName =
        stages.find((s) => s.id === row.stageId)?.name ?? undefined;
      void notifyCrmLeadAssigned({
        leadId: row.id,
        leadName: row.name,
        phone: row.phone,
        companyName: row.companyName,
        stageName,
        ownerEmployeeId,
        actorId,
        actorEmployeeId: empId,
      });
    }
    emitCrmUpdated();
    return ok(row);
  } catch (error) {
    return fromError(error, null);
  }
}

export async function updateCrmLead(
  id: string,
  input: UpdateLeadInput
): Promise<ApiResponse<CrmLead | null>> {
  if (isApiMode()) return patchCrmLead(id, input);
  try {
    assertCap("edit");
    await simulateDelay();
    const existing = await crmLeadRepository.findById(id);
    if (!existing) throw new NotFoundError("Lead not found");
    await assertLeadAccess(existing);
    const parsed = updateLeadSchema.parse(input);
    if (
      parsed.name !== undefined &&
      !parsed.name.trim() &&
      existing.recordType !== "cold_call"
    ) {
      throw new ValidationError("Name is required");
    }
    const actorId = getSessionUserId() || "system";
    const empId = actorEmployeeId();
    const { stages, subStages } = await ensureCatalog();

    let nextPhone = existing.phone;
    let nextPhoneNormalized = existing.phoneNormalized ?? canonicalPhoneOrNull(existing.phone);
    let nextContactKind =
      existing.contactKind ??
      detectContactKind(existing.phone, existing.phoneNormalized);
    let nextContacts = existing.contacts ?? [];
    if (
      parsed.phone !== undefined ||
      parsed.contactKind !== undefined ||
      parsed.contacts !== undefined
    ) {
      const resolved = resolvePayloadContacts(
        {
          phone: parsed.phone ?? existing.phone,
          contactKind: parsed.contactKind,
          contacts: parsed.contacts,
        },
        existing
      );
      await throwIfContactTaken(
        canonicalContactKeys([resolved.primary, ...resolved.extras]),
        {
          excludeLeadId: existing.id,
          recordType: existing.recordType ?? "lead",
        }
      );
      nextPhone = resolved.primary.phone;
      nextPhoneNormalized = resolved.primary.phoneNormalized;
      nextContactKind = resolved.primary.kind;
      if (parsed.contacts !== undefined) nextContacts = resolved.extras;
    }

    if (parsed.ownerEmployeeId !== undefined && parsed.ownerEmployeeId !== existing.ownerEmployeeId) {
      if (!canCrm(getSessionRole(), "assign", authPermissionSet())) {
        throw new ForbiddenError("You cannot reassign leads");
      }
      if (parsed.ownerEmployeeId) {
        const allowed = await resolveCrmOwnerIds();
        if (allowed !== null && !allowed.includes(parsed.ownerEmployeeId)) {
          throw new ForbiddenError("You can only assign leads to people in your team");
        }
      }
    }

    let convertedAt = existing.convertedAt;
    const lossReasonTypeId =
      parsed.lossReasonTypeId !== undefined
        ? parsed.lossReasonTypeId
        : existing.lossReasonTypeId;

    const nextStageId = parsed.stageId ?? existing.stageId;
    let nextSubStageId =
      parsed.subStageId !== undefined
        ? parsed.subStageId
        : existing.subStageId;

    let movedToLost = false;
    if (parsed.stageId && parsed.stageId !== existing.stageId) {
      const nextStage = stages.find((s) => s.id === parsed.stageId);
      const prevStage = stages.find((s) => s.id === existing.stageId);
      if (!nextStage) throw new ValidationError("Please select a valid stage");
      if (nextStage.category === "won") {
        convertedAt = new Date().toISOString();
      }
      if (nextStage.category === "lost") {
        if (!lossReasonTypeId) {
          throw new ValidationError("Please select a loss reason");
        }
        convertedAt = null;
        movedToLost = true;
      }
      if (
        nextSubStageId &&
        !subStages.some(
          (s) => s.id === nextSubStageId && s.stageId === nextStageId
        )
      ) {
        nextSubStageId = null;
      }
      const activity = enrichWithAudit(
        {
          id: createId("crm-act"),
          leadId: id,
          type: "stage_change" as const,
          title: "Stage changed",
          description: `${prevStage?.name ?? "—"} → ${nextStage.name}`,
          actorEmployeeId: empId,
          occurredAt: new Date().toISOString(),
        },
        actorId
      );
      await crmLeadActivityRepository.create(activity);
      await writeHistory({
        leadId: id,
        action: "stage_changed",
        actorId,
        actorName: "",
        note: "Stage changed",
        previousValue: prevStage?.name ?? existing.stageId,
        newValue: nextStage.name,
      });
    }

    if (nextSubStageId) {
      const sub = subStages.find((s) => s.id === nextSubStageId);
      if (!sub || sub.stageId !== nextStageId) {
        throw new ValidationError("Please select a valid sub-stage");
      }
    }

    if (
      parsed.ownerEmployeeId !== undefined &&
      parsed.ownerEmployeeId !== existing.ownerEmployeeId
    ) {
      await writeHistory({
        leadId: id,
        action: existing.ownerEmployeeId ? "lead_reassigned" : "lead_assigned",
        actorId,
        actorName: "",
        note: "Assignment changed",
        previousValue: existing.ownerEmployeeId,
        newValue: parsed.ownerEmployeeId,
      });
      const activity = enrichWithAudit(
        {
          id: createId("crm-act"),
          leadId: id,
          type: "assignment" as const,
          title: "Assignment changed",
          description: "Lead owner updated",
          actorEmployeeId: empId,
          occurredAt: new Date().toISOString(),
        },
        actorId
      );
      await crmLeadActivityRepository.create(activity);
    }

    const updated = touchEntity(existing, actorId, {
      ...parsed,
      phone: nextPhone,
      phoneNormalized: nextPhoneNormalized ?? existing.phoneNormalized,
      contactKind: nextContactKind,
      contacts: nextContacts,
      stageId: nextStageId,
      subStageId: nextSubStageId,
      email: parsed.email ?? existing.email,
      companyName: parsed.companyName ?? existing.companyName,
      tags: parsed.tags ?? existing.tags,
      convertedAt,
      lossReasonTypeId,
      ...(movedToLost && !parsed.nextFollowUpAt
        ? { nextAction: "none" as const, nextFollowUpAt: null }
        : {}),
      lastActivityAt: new Date().toISOString(),
    });
    if (
      parsed.nextFollowUpAt !== undefined &&
      parsed.nextFollowUpAt !== existing.nextFollowUpAt
    ) {
      clearLocalCrmFollowUpReminders(id);
    }
    await crmLeadRepository.update(updated.id, updated);
    const budgetChange = requestBudgetChange({
      previousRequest: existing.request ?? "",
      previousBudget: existing.budget ?? "",
      nextRequest: parsed.request,
      nextBudget: parsed.budget,
      requestTouched: parsed.request !== undefined,
      budgetTouched: parsed.budget !== undefined,
    });
    if (budgetChange) {
      const detail = describeRequestBudgetChange(budgetChange);
      const actorName =
        resolveAccountFullName(useSessionStore.getState().user) || "";
      const occurredAt = new Date().toISOString();
      await writeHistory({
        leadId: id,
        action: "lead_updated",
        actorId,
        actorName,
        note: detail.title,
        previousValue: detail.previousValue,
        newValue: detail.newValue,
      });
      await crmLeadActivityRepository.create(
        enrichWithAudit(
          {
            id: createId("crm-act"),
            leadId: id,
            type: "other" as const,
            title: detail.title,
            description: detail.description,
            actorEmployeeId: empId,
            occurredAt,
          },
          actorId
        )
      );
      await activityRepository.create(
        enrichWithAudit(
          {
            id: createId("act"),
            type: "crm_lead_updated",
            title: `CRM ${detail.title.charAt(0).toLowerCase()}${detail.title.slice(1)}`,
            description: `${updated.name}\n${detail.description}`,
            employeeId: updated.ownerEmployeeId ?? undefined,
            timestamp: occurredAt,
          },
          actorId
        )
      );
    }
    if (
      parsed.ownerEmployeeId !== undefined &&
      parsed.ownerEmployeeId &&
      parsed.ownerEmployeeId !== existing.ownerEmployeeId
    ) {
      const stageName =
        stages.find((s) => s.id === updated.stageId)?.name ?? undefined;
      void notifyCrmLeadAssigned({
        leadId: updated.id,
        leadName: updated.name,
        phone: updated.phone,
        companyName: updated.companyName,
        stageName,
        ownerEmployeeId: parsed.ownerEmployeeId,
        actorId,
        actorEmployeeId: empId,
      });
    }
    emitCrmUpdated();
    return ok(updated);
  } catch (error) {
    return fromError(error, null);
  }
}
