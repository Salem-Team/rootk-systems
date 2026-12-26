import { api } from "@/api/http";
import { API_ROUTES, toQuery } from "@/api/routes";
import {
  emptyCrmDashboard,
  emptyPaginatedActivities,
  emptyPaginatedLeads,
  ensureCrmDashboard,
  ensureCrmList,
  ensureLeadFeedbackList,
  ensureLeadTimeline,
  ensurePaginatedActivities,
  ensurePaginatedLeads,
  ensureSalesPerformance,
  ensureSalesProfile,
} from "@/lib/crm-normalize";
import { emitCrmUpdated } from "@/lib/events";
import type { ApiResponse } from "@/types";
import type {
  CrmBusinessType,
  CrmDashboard,
  CrmDashboardFilters,
  CrmFeedbackType,
  CrmLead,
  CrmLeadActivity,
  CrmLeadFeedback,
  CrmLeadFilters,
  CrmCall,
  CrmClientRequest,
  CrmPhoneDuplicateGroup,
  CrmCallerCard,
  CrmLeadRing,
  CrmPhoneMatchResult,
  CrmSalesPerformanceRow,
  CrmSalesProfile,
  CrmStage,
  CrmSubStage,
  PaginatedActivities,
  PaginatedLeads,
  TechnicalProposalDocument,
} from "@/types/crm";
import type {
  BulkLeadsInput,
  BusinessTypeInput,
  CreateLeadInput,
  FeedbackTypeInput,
  LeadActivityInput,
  LeadCallInput,
  LeadFeedbackInput,
  StageInput,
  SubStageInput,
  UpdateLeadInput,
} from "@/schemas/crm.schema";

function withData<T>(
  res: ApiResponse<unknown>,
  data: T
): ApiResponse<T> {
  return { ...res, data };
}

/** Notify open CRM views after a successful mutation (API mode). */
function emitIfOk<T>(res: ApiResponse<T>): ApiResponse<T> {
  if (res.success) emitCrmUpdated();
  return res;
}

export async function fetchCrmStages(): Promise<ApiResponse<CrmStage[]>> {
  const res = await api.get(API_ROUTES.crm.stages, []);
  return withData(res, ensureCrmList<CrmStage>(res.data));
}

export async function putCrmStage(
  body: StageInput
): Promise<ApiResponse<CrmStage | null>> {
  return emitIfOk(await api.put(API_ROUTES.crm.stages, body, null));
}

export async function reorderCrmStages(
  ids: string[]
): Promise<ApiResponse<CrmStage[]>> {
  const res = await api.post(API_ROUTES.crm.stagesReorder, { ids }, []);
  return emitIfOk(withData(res, ensureCrmList<CrmStage>(res.data)));
}

export async function deleteCrmStage(
  id: string,
  moveToStageId?: string
): Promise<ApiResponse<{ ok: boolean; leadCount?: number }>> {
  return emitIfOk(
    await api.delete(
      `${API_ROUTES.crm.stageById(id)}${toQuery({ moveToStageId })}`,
      { ok: false }
    )
  );
}

export async function putCrmSubStage(
  body: SubStageInput
): Promise<ApiResponse<CrmSubStage | null>> {
  return emitIfOk(await api.put(API_ROUTES.crm.subStages, body, null));
}

export async function reorderCrmSubStages(
  stageId: string,
  ids: string[]
): Promise<ApiResponse<CrmSubStage[]>> {
  const res = await api.post(
    API_ROUTES.crm.subStagesReorder,
    { stageId, ids },
    []
  );
  return emitIfOk(withData(res, ensureCrmList<CrmSubStage>(res.data)));
}

export async function deleteCrmSubStage(
  id: string
): Promise<ApiResponse<{ ok: boolean; leadCount?: number }>> {
  return emitIfOk(
    await api.delete(API_ROUTES.crm.subStageById(id), { ok: false })
  );
}

export async function fetchCrmFeedbackTypes(): Promise<
  ApiResponse<CrmFeedbackType[]>
> {
  const res = await api.get(API_ROUTES.crm.feedbackTypes, []);
  return withData(res, ensureCrmList<CrmFeedbackType>(res.data));
}

export async function putCrmFeedbackType(
  body: FeedbackTypeInput
): Promise<ApiResponse<CrmFeedbackType | null>> {
  return emitIfOk(await api.put(API_ROUTES.crm.feedbackTypes, body, null));
}

export async function deleteCrmFeedbackType(
  id: string
): Promise<ApiResponse<{ ok: boolean }>> {
  return emitIfOk(
    await api.delete(API_ROUTES.crm.feedbackTypeById(id), { ok: false })
  );
}

export async function fetchCrmBusinessTypes(): Promise<
  ApiResponse<CrmBusinessType[]>
> {
  const res = await api.get(API_ROUTES.crm.businessTypes, []);
  return withData(res, ensureCrmList<CrmBusinessType>(res.data));
}

export async function putCrmBusinessType(
  body: BusinessTypeInput
): Promise<ApiResponse<CrmBusinessType | null>> {
  return emitIfOk(await api.put(API_ROUTES.crm.businessTypes, body, null));
}

export async function deleteCrmBusinessType(
  id: string
): Promise<ApiResponse<{ ok: boolean }>> {
  return emitIfOk(
    await api.delete(API_ROUTES.crm.businessTypeById(id), { ok: false })
  );
}

export async function fetchCrmLeads(
  filters: CrmLeadFilters = {}
): Promise<ApiResponse<PaginatedLeads>> {
  const res = await api.get(
    `${API_ROUTES.crm.leads}${toQuery({
      search: filters.search,
      stageId: filters.stageId,
      subStageId: filters.subStageId,
      status: filters.status || undefined,
      source: filters.source || undefined,
      ownerEmployeeId: filters.ownerEmployeeId,
      tag: filters.tag || undefined,
      followUp: filters.followUp || undefined,
      recordType: filters.recordType || "lead",
      excludeLost: filters.excludeLost ? "1" : undefined,
      lossReason: filters.lossReason || undefined,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      range: filters.range,
      page: filters.page,
      pageSize: filters.pageSize,
      sort: filters.sort,
      order: filters.order,
    })}`,
    emptyPaginatedLeads(filters.page, filters.pageSize)
  );
  return withData(res, ensurePaginatedLeads(res.data));
}

export type CrmLeadStageCounts = {
  total: number;
  byStage: Record<string, number>;
};

export async function fetchCrmLeadCounts(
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
  const empty: CrmLeadStageCounts = { total: 0, byStage: {} };
  const res = await api.get(
    `${API_ROUTES.crm.leadsCounts}${toQuery({
      search: filters.search,
      status: filters.status || "active",
      source: filters.source || undefined,
      ownerEmployeeId: filters.ownerEmployeeId,
      tag: filters.tag || undefined,
      followUp: filters.followUp || undefined,
      recordType: filters.recordType || "lead",
    })}`,
    empty
  );
  const raw = (res.data ?? empty) as CrmLeadStageCounts;
  return withData(res, {
    total: Number(raw.total) || 0,
    byStage:
      raw.byStage && typeof raw.byStage === "object" ? raw.byStage : {},
  });
}

export async function fetchCrmLead(
  id: string
): Promise<ApiResponse<CrmLead | null>> {
  return api.get(API_ROUTES.crm.leadById(id), null);
}

export async function postCrmLead(
  body: CreateLeadInput
): Promise<ApiResponse<CrmLead | null>> {
  return emitIfOk(await api.post(API_ROUTES.crm.leads, body, null));
}

export async function patchCrmLead(
  id: string,
  body: UpdateLeadInput
): Promise<ApiResponse<CrmLead | null>> {
  return emitIfOk(await api.patch(API_ROUTES.crm.leadById(id), body, null));
}

export async function deleteCrmLead(
  id: string
): Promise<ApiResponse<{ ok: boolean }>> {
  return emitIfOk(
    await api.delete(API_ROUTES.crm.leadById(id), { ok: false })
  );
}

export async function postCrmLeadRestore(
  id: string
): Promise<ApiResponse<CrmLead | null>> {
  return emitIfOk(await api.post(API_ROUTES.crm.leadRestore(id), {}, null));
}

export async function postCrmBulkLeads(
  body: BulkLeadsInput
): Promise<ApiResponse<{ updated: number }>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadsBulk, body, { updated: 0 })
  );
}

export type CrmLeadsImportResult = {
  created: number;
  failed: number;
  total: number;
  results: Array<{ row: number; ok: boolean; id?: string; message?: string }>;
};

export async function postCrmLeadsImport(
  rows: Array<Record<string, unknown>>,
  opts?: { recordType?: "lead" | "cold_call" }
): Promise<ApiResponse<CrmLeadsImportResult | null>> {
  return emitIfOk(
    await api.post(
      API_ROUTES.crm.leadsImport,
      { rows, recordType: opts?.recordType ?? "lead" },
      null
    )
  );
}

export async function fetchCrmLeadsExport(
  filters: CrmLeadFilters = {}
): Promise<ApiResponse<Array<Record<string, string>>>> {
  return api.get(
    `${API_ROUTES.crm.leadsExport}${toQuery(filters as Record<string, string | undefined>)}`,
    []
  );
}

export async function postCrmLeadActivity(
  leadId: string,
  body: LeadActivityInput
): Promise<ApiResponse<CrmLeadActivity | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadActivities(leadId), body, null)
  );
}

export async function postCrmQuotationExport(
  leadId: string,
  body: { reference?: string }
): Promise<ApiResponse<{ ok: boolean } | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadQuotationExport(leadId), body, null)
  );
}

export async function fetchCrmLeadTimeline(
  leadId: string
): Promise<ApiResponse<CrmLeadActivity[]>> {
  const res = await api.get(API_ROUTES.crm.leadTimeline(leadId), []);
  return withData(res, ensureLeadTimeline(res.data));
}

export async function postCrmLeadFeedback(
  leadId: string,
  body: LeadFeedbackInput
): Promise<ApiResponse<CrmLeadFeedback | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadFeedback(leadId), body, null)
  );
}

export async function fetchCrmDashboard(
  filters: CrmDashboardFilters = {}
): Promise<ApiResponse<CrmDashboard>> {
  const res = await api.get(
    `${API_ROUTES.crm.dashboard}${toQuery({
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      range: filters.range,
      hour:
        filters.hour === undefined || filters.hour === null
          ? undefined
          : String(filters.hour),
      ownerEmployeeId: filters.ownerEmployeeId,
      source: filters.source || undefined,
      stageId: filters.stageId,
      status: filters.status || undefined,
    })}`,
    emptyCrmDashboard()
  );
  return withData(res, ensureCrmDashboard(res.data));
}

export async function fetchCrmPerformance(): Promise<
  ApiResponse<CrmSalesPerformanceRow[]>
> {
  const res = await api.get(API_ROUTES.crm.performance, []);
  return withData(res, ensureSalesPerformance(res.data));
}

export async function fetchCrmSalesProfile(
  employeeId: string
): Promise<ApiResponse<CrmSalesProfile | null>> {
  const res = await api.get(
    API_ROUTES.crm.performanceByEmployee(employeeId),
    null
  );
  return withData(res, ensureSalesProfile(res.data));
}

export async function fetchCrmFeedbackList(
  filters: {
    leadId?: string;
    feedbackTypeId?: string;
    pageSize?: number;
  } = {}
): Promise<ApiResponse<CrmLeadFeedback[]>> {
  const res = await api.get(
    `${API_ROUTES.crm.feedback}${toQuery({
      leadId: filters.leadId,
      feedbackTypeId: filters.feedbackTypeId,
      page: 1,
      pageSize: filters.pageSize ?? 100,
    })}`,
    []
  );
  return withData(res, ensureLeadFeedbackList(res.data));
}

export async function fetchCrmActivities(
  page = 1,
  pageSize = 20
): Promise<ApiResponse<PaginatedActivities>> {
  const res = await api.get(
    `${API_ROUTES.crm.activities}${toQuery({ page, pageSize })}`,
    emptyPaginatedActivities(page, pageSize)
  );
  return withData(res, ensurePaginatedActivities(res.data));
}

export async function fetchCrmCallerCards(
  phone?: string
): Promise<ApiResponse<CrmCallerCard[]>> {
  return api.getList(`${API_ROUTES.crm.callerCards}${toQuery({ phone })}`);
}

export async function fetchCrmLeadMatch(
  phone: string
): Promise<ApiResponse<CrmPhoneMatchResult | null>> {
  return api.get(
    `${API_ROUTES.crm.leadMatch}${toQuery({ phone })}`,
    null
  );
}

export async function fetchCrmPhoneDuplicates(): Promise<
  ApiResponse<CrmPhoneDuplicateGroup[]>
> {
  const res = await api.get(API_ROUTES.crm.leadDuplicates, []);
  return withData(res, ensureCrmList<CrmPhoneDuplicateGroup>(res.data));
}

export async function postCrmLeadCall(
  leadId: string,
  body: LeadCallInput
): Promise<ApiResponse<CrmCall | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadCalls(leadId), body, null)
  );
}

export async function postCrmLeadRing(
  ring: CrmLeadRing
): Promise<ApiResponse<{ ok: boolean } | null>> {
  return emitIfOk(
    await api.post(
      API_ROUTES.crm.leadRings(ring.leadId),
      {
        externalCallId: ring.id,
        phoneNumber: ring.phone,
        startedAt: new Date(ring.at).toISOString(),
        status: ring.status,
      },
      null
    )
  );
}

export async function fetchCrmClientRequests(query?: {
  leadId?: string;
  status?: string;
}): Promise<ApiResponse<CrmClientRequest[]>> {
  const res = await api.getList<CrmClientRequest>(
    `${API_ROUTES.crm.clientRequests}${toQuery({
      leadId: query?.leadId,
      status: query?.status,
    })}`,
    []
  );
  return withData(
    res,
    ensureCrmList<CrmClientRequest>(res.data).map((row) => ({
      ...row,
      replies: Array.isArray(row.replies) ? row.replies : [],
      proposal: row.proposal ?? null,
    }))
  );
}

export async function postCrmClientRequest(
  leadId: string,
  body: {
    kind: string;
    message: string;
    listedPrice?: string;
    requestedPrice?: string;
    document?: TechnicalProposalDocument;
  }
): Promise<ApiResponse<CrmClientRequest | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.leadClientRequests(leadId), body, null)
  );
}

export async function postCrmClientRequestReply(
  requestId: string,
  body: { body: string; document?: TechnicalProposalDocument }
): Promise<ApiResponse<CrmClientRequest | null>> {
  return emitIfOk(
    await api.post(API_ROUTES.crm.clientRequestReplies(requestId), body, null)
  );
}

export async function putCrmClientRequestProposal(
  requestId: string,
  body: TechnicalProposalDocument
): Promise<ApiResponse<CrmClientRequest | null>> {
  return emitIfOk(
    await api.put(API_ROUTES.crm.clientRequestProposal(requestId), body, null)
  );
}
