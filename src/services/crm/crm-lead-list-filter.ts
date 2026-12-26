import { isAdminRole } from "@/constants/roles";
import { filterLeads, type CrmLeadScopeOpts } from "@/lib/crm/lead-filters";
import { indexLeadSearchText } from "@/lib/crm/lead-search-index";
import { employeeRepository } from "@/repositories";
import {
  crmLeadActivityRepository,
  crmLeadFeedbackRepository,
} from "@/repositories/crm.repository";
import { ensureCatalog } from "@/services/crm/crm-shared";
import { getSessionRole } from "@/stores/session-store";
import type { CrmLead, CrmLeadFilters } from "@/types/crm";

/** Which stored rows the actor is allowed to page through. */
export function leadListMode(
  filters: CrmLeadFilters
): "live" | "deleted" | "withDeleted" {
  if (!isAdminRole(getSessionRole())) return "live";
  if (filters.status === "deleted") return "deleted";
  if (filters.search?.trim() && !filters.status) return "withDeleted";
  return "live";
}

export function includeDeletedLeadMatches(filters: CrmLeadFilters): boolean {
  return leadListMode(filters) === "withDeleted";
}
async function withLostStageIds(
  filters: CrmLeadFilters,
  scope: CrmLeadScopeOpts
): Promise<CrmLeadScopeOpts> {
  const hideLost = !isAdminRole(getSessionRole());
  const needsLostStages =
    hideLost ||
    Boolean(filters.lossReason) || (Boolean(filters.excludeLost) && !filters.stageId);
  if (!needsLostStages) return scope;
  const { stages } = await ensureCatalog();
  return {
    ...scope,
    hideLost,
    lostStageIds: new Set(
      stages.filter((stage) => stage.category === "lost").map((stage) => stage.id)
    ),
  };
}

export async function filterStoredLeads(
  leads: CrmLead[],
  filters: CrmLeadFilters,
  scope: CrmLeadScopeOpts
): Promise<CrmLead[]> {
  const scoped = await withLostStageIds(filters, scope);
  if (!filters.search?.trim()) {
    return filterLeads(leads, filters, {
      ...scoped,
      includeDeletedMatches: includeDeletedLeadMatches(filters),
    });
  }

  const [
    { stages, subStages, feedbackTypes, businessTypes },
    feedback,
    activities,
    employees,
  ] = await Promise.all([
    ensureCatalog(),
    crmLeadFeedbackRepository.findAll(),
    crmLeadActivityRepository.findAll(),
    employeeRepository.findAll(),
  ]);

  const searchTextByLeadId = indexLeadSearchText({
    leads,
    feedback,
    activities,
    feedbackTypes,
    stages,
    subStages,
    businessTypes,
    employees,
  });

  return filterLeads(leads, filters, {
    ...scoped,
    includeDeletedMatches: includeDeletedLeadMatches(filters),
    searchTextByLeadId,
  });
}
