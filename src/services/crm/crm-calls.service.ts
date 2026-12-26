import {
  fetchCrmCallerCards,
  fetchCrmLeadMatch,
  fetchCrmPhoneDuplicates,
  postCrmLeadCall,
  postCrmLeadRing,
} from "@/api/crm.api";
import { isApiMode } from "@/lib/env";
import { canonicalPhoneOrNull } from "@/lib/phone-normalize";
import { NotFoundError, ValidationError } from "@/lib/errors";
import { leadCallSchema, type LeadCallInput } from "@/schemas/crm.schema";
import { fromError, ok } from "@/services/api-result";
import { simulateDelay } from "@/services/fake-api";
import {
  crmBusinessTypeRepository,
  crmFeedbackTypeRepository,
  crmLeadFeedbackRepository,
  crmLeadRepository,
} from "@/repositories/crm.repository";
import type { ApiResponse } from "@/types";
import type {
  CrmCall,
  CrmCallerCard,
  CrmLead,
  CrmLeadRing,
  CrmPhoneDuplicateGroup,
  CrmPhoneMatchResult,
} from "@/types/crm";
import { assertCap, assertLeadAccess, resolveCrmOwnerIds } from "@/services/crm/crm-shared";
import { getWorkEmployeeId, useSessionStore } from "@/stores/session-store";
import { resolveAccountFullName } from "@/lib/user-display-name";
import { addCrmLeadActivity, addCrmLeadFeedback } from "@/services/crm/crm-activities.service";

const localCallsByExternalId = new Map<string, CrmCall>();

function ownerVisible(lead: CrmLead, allowed: string[] | null): boolean {
  if (allowed === null) return true;
  return Boolean(lead.ownerEmployeeId && allowed.includes(lead.ownerEmployeeId));
}

function leadOwnsCanonical(lead: CrmLead, canonical: string): boolean {
  if (canonicalPhoneOrNull(lead.phoneNormalized || lead.phone) === canonical) return true;
  return (lead.contacts ?? []).some(
    (contact) => canonicalPhoneOrNull(contact.phoneNormalized || contact.phone) === canonical
  );
}

export async function matchCrmLeadByPhone(
  phone: string
): Promise<ApiResponse<CrmPhoneMatchResult | null>> {
  if (isApiMode()) return fetchCrmLeadMatch(phone);
  try {
    assertCap("view");
    await simulateDelay();
    const canonical = canonicalPhoneOrNull(phone);
    if (!canonical) throw new ValidationError("Not a valid phone number");
    const all = await crmLeadRepository.findAll();
    const allowed = await resolveCrmOwnerIds();
    const matches = all.filter((lead) => leadOwnsCanonical(lead, canonical));
    const visible = matches.find((lead) => ownerVisible(lead, allowed));
    if (visible) return ok({ lead: visible, ownedByOther: false });
    if (matches.length > 0) return ok({ lead: null, ownedByOther: true });
    return ok({ lead: null, ownedByOther: false });
  } catch (error) {
    return fromError(error, null);
  }
}

/** Callable clients with their industry and last feedback; one client when `phone` is given. */
export async function getCrmCallerCards(
  phone?: string
): Promise<ApiResponse<CrmCallerCard[]>> {
  if (isApiMode()) return fetchCrmCallerCards(phone);
  try {
    assertCap("view");
    const canonical = phone ? canonicalPhoneOrNull(phone) : null;
    if (phone && !canonical) return ok([]);
    const [leads, feedback, feedbackTypes, businessTypes, allowed] = await Promise.all([
      crmLeadRepository.findAll(),
      crmLeadFeedbackRepository.findAll(),
      crmFeedbackTypeRepository.findAll(),
      crmBusinessTypeRepository.findAll(),
      resolveCrmOwnerIds(),
    ]);
    return ok(
      leads
        .filter(
          (lead) =>
            lead.status !== "archived" &&
            ownerVisible(lead, allowed) &&
            (!canonical || leadOwnsCanonical(lead, canonical))
        )
        .map((lead) => {
          const last = feedback
            .filter((row) => row.leadId === lead.id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
          return {
            lead,
            businessType:
              businessTypes.find((type) => type.id === lead.businessTypeId)?.name ?? "",
            lastFeedback: last
              ? {
                  text:
                    last.customerFeedback.trim() ||
                    (feedbackTypes.find((type) => type.id === last.feedbackTypeId)?.name ?? ""),
                  at: last.createdAt,
                }
              : null,
          };
        })
    );
  } catch (error) {
    return fromError(error, []);
  }
}

export async function getCrmPhoneDuplicates(): Promise<ApiResponse<CrmPhoneDuplicateGroup[]>> {
  if (isApiMode()) return fetchCrmPhoneDuplicates();
  try {
    assertCap("view");
    await simulateDelay();
    const all = await crmLeadRepository.findAll();
    const allowed = await resolveCrmOwnerIds();
    const visible = all.filter((lead) => ownerVisible(lead, allowed));
    const groups = new Map<string, CrmLead[]>();
    for (const lead of visible) {
      const key = lead.phoneNormalized || canonicalPhoneOrNull(lead.phone);
      if (!key) continue;
      const list = groups.get(key) ?? [];
      list.push(lead);
      groups.set(key, list);
    }
    const result: CrmPhoneDuplicateGroup[] = [...groups.entries()]
      .filter(([, leads]) => leads.length > 1)
      .map(([phoneNormalized, leads]) => ({
        phoneNormalized,
        count: leads.length,
        leads: leads.map((lead) => ({
          id: lead.id,
          name: lead.name,
          phone: lead.phone,
          phoneNormalized: lead.phoneNormalized ?? null,
          ownerEmployeeId: lead.ownerEmployeeId,
          stageId: lead.stageId,
        })),
      }));
    return ok(result);
  } catch (error) {
    return fromError(error, []);
  }
}

export async function recordCrmLeadCall(
  leadId: string,
  input: LeadCallInput
): Promise<ApiResponse<CrmCall | null>> {
  if (isApiMode()) return postCrmLeadCall(leadId, input);
  try {
    assertCap("edit");
    await simulateDelay();
    const lead = await crmLeadRepository.findById(leadId);
    if (!lead) throw new NotFoundError("Lead not found");
    await assertLeadAccess(lead);
    const parsed = leadCallSchema.parse(input);
    if (parsed.externalCallId) {
      const replay = localCallsByExternalId.get(parsed.externalCallId);
      if (replay) return ok(replay);
    }
    const answered = parsed.status === "answered";
    await addCrmLeadFeedback(leadId, {
      callAnswered: answered,
      notes: parsed.notes ?? "",
      customerFeedback: parsed.notes ?? "",
      nextAction:
        parsed.nextAction && parsed.nextAction !== "none"
          ? parsed.nextAction
          : lead.nextAction,
      nextFollowUpAt: parsed.nextFollowUpAt ?? lead.nextFollowUpAt,
    });
    const now = new Date().toISOString();
    const recorded: CrmCall = {
      id: parsed.externalCallId ?? `local-call-${now}`,
      leadId,
      employeeId: getWorkEmployeeId() || null,
      phoneNumber: parsed.phoneNumber ?? lead.phone,
      phoneNormalized: lead.phoneNormalized ?? canonicalPhoneOrNull(lead.phone),
      direction: parsed.direction ?? "outgoing",
      status: parsed.status,
      startedAt: parsed.startedAt ?? now,
      endedAt: parsed.endedAt ?? now,
      durationSeconds: parsed.durationSeconds ?? null,
      source: parsed.source ?? "web",
      externalCallId: parsed.externalCallId ?? null,
      notes: parsed.notes ?? "",
      activityId: null,
      feedbackId: null,
      createdAt: now,
      updatedAt: now,
    };
    if (recorded.externalCallId) {
      localCallsByExternalId.set(recorded.externalCallId, recorded);
    }
    return ok(recorded);
  } catch (error) {
    return fromError(error, null);
  }
}

/** Put "the client rang <seller>" on the client's timeline. Safe to send twice. */
export async function recordCrmLeadRing(
  ring: CrmLeadRing
): Promise<ApiResponse<{ ok: boolean } | null>> {
  if (isApiMode()) return postCrmLeadRing(ring);
  const seller = resolveAccountFullName(useSessionStore.getState().user) || "";
  const saved = await addCrmLeadActivity(ring.leadId, {
    type: "call",
    title: `العميل رن على ${seller}`,
    description:
      ring.status === "answered" ? "تم الرد" : ring.status === "missed" ? "لم يتم الرد" : "",
    occurredAt: new Date(ring.at).toISOString(),
  });
  return { ...saved, data: { ok: saved.success } };
}

export function duplicateFromError(error: {
  code?: string;
  details?: unknown;
}): { existingLead?: CrmPhoneMatchResult["lead"]; ownedByOther?: boolean } | null {
  const details = error.details;
  if (!details || typeof details !== "object") return null;
  const row = details as {
    code?: string;
    existingLead?: CrmLead | null;
    ownedByOther?: boolean;
  };
  if (row.code !== "PHONE_DUPLICATE" && !row.existingLead && !row.ownedByOther) {
    return null;
  }
  return {
    existingLead: row.existingLead ?? undefined,
    ownedByOther: Boolean(row.ownedByOther),
  };
}
