import { useCallback } from "react";
import {
  ensureCrmDashboard,
  ensureCrmList,
  ensurePaginatedActivities,
  ensurePaginatedLeads,
  ensureSalesPerformance,
} from "@/lib/crm-normalize";
import type { ListPageSize } from "@/lib/list-pagination";
import { getWorkforceEmployees } from "@/services/employees.service";
import {
  getCrmActivities,
  getCrmBusinessTypes,
  getCrmDashboard,
  getCrmFeedbackList,
  getCrmFeedbackTypes,
  getCrmLeadCounts,
  getCrmLeads,
  getCrmPerformance,
  getCrmStages,
} from "@/services/crm.service";
import type { Employee } from "@/types";
import type {
  CrmBusinessType,
  CrmDashboard,
  CrmDashboardFilters,
  CrmFeedbackType,
  CrmLead,
  CrmLeadFeedback,
  CrmLeadFilters,
  CrmSalesPerformanceRow,
  CrmStage,
  PaginatedActivities,
  PaginatedLeads,
} from "@/types/crm";

export type CrmLeadStageCountsState = {
  total: number;
  byStage: Record<string, number>;
};

interface UseCrmHubLoadersArgs {
  canViewDashboard: boolean;
  canViewPerformance: boolean;
  dashFilters: CrmDashboardFilters;
  leadFilters: CrmLeadFilters;
  overviewOwnerEmployeeId?: string;
  setStages: (v: CrmStage[]) => void;
  setFeedbackTypes: (v: CrmFeedbackType[]) => void;
  setBusinessTypes: (v: CrmBusinessType[]) => void;
  setEmployees: (v: Employee[]) => void;
  setDashboard: (v: CrmDashboard | null) => void;
  setLeadsPage: (v: PaginatedLeads | null) => void;
  setPipelineLeads: (v: CrmLead[]) => void;
  setLeadStageCounts: (v: CrmLeadStageCountsState | null) => void;
  setDelayCount: (v: number) => void;
  activityPage: number;
  activityPageSize: ListPageSize;
  setActivitiesPage: (v: PaginatedActivities) => void;
  setActivityLeads: (v: CrmLead[]) => void;
  setFeedback: (v: CrmLeadFeedback[]) => void;
  setPerformance: (v: CrmSalesPerformanceRow[]) => void;
}

/** Per-tab data loaders for the CRM hub page, kept separate to bound hook size. */
export function useCrmHubLoaders({
  canViewDashboard,
  canViewPerformance,
  dashFilters,
  leadFilters,
  overviewOwnerEmployeeId,
  setStages,
  setFeedbackTypes,
  setBusinessTypes,
  setEmployees,
  setDashboard,
  setLeadsPage,
  setPipelineLeads,
  setLeadStageCounts,
  setDelayCount,
  activityPage,
  activityPageSize,
  setActivitiesPage,
  setActivityLeads,
  setFeedback,
  setPerformance,
}: UseCrmHubLoadersArgs) {
  const loadCore = useCallback(async () => {
    const [stageRes, typeRes, btRes, empRes] = await Promise.all([
      getCrmStages(),
      getCrmFeedbackTypes(),
      getCrmBusinessTypes(),
      getWorkforceEmployees(),
    ]);
    if (stageRes.success) setStages(ensureCrmList(stageRes.data));
    if (typeRes.success) setFeedbackTypes(ensureCrmList(typeRes.data));
    if (btRes.success) setBusinessTypes(ensureCrmList(btRes.data));
    if (empRes.success) {
      setEmployees(Array.isArray(empRes.data) ? empRes.data : []);
    }
  }, [setStages, setFeedbackTypes, setBusinessTypes, setEmployees]);

  const loadDashboard = useCallback(async () => {
    if (!canViewDashboard) return;
    const res = await getCrmDashboard(dashFilters);
    if (res.success) setDashboard(ensureCrmDashboard(res.data));
    else setDashboard(ensureCrmDashboard(null));
  }, [canViewDashboard, dashFilters, setDashboard]);

  const loadLeads = useCallback(async () => {
    const res = await getCrmLeads({
      ...leadFilters,
      recordType: leadFilters.recordType ?? "lead",
    });
    if (res.success) setLeadsPage(ensurePaginatedLeads(res.data));
    else setLeadsPage(ensurePaginatedLeads(null));
  }, [leadFilters, setLeadsPage]);

  const loadLeadCounts = useCallback(async () => {
    const res = await getCrmLeadCounts({
      status: "active",
      ownerEmployeeId: overviewOwnerEmployeeId,
      recordType: leadFilters.recordType ?? "lead",
    });
    if (res.success && res.data) {
      setLeadStageCounts({
        total: res.data.total,
        byStage: res.data.byStage ?? {},
      });
    } else {
      setLeadStageCounts(null);
    }
  }, [overviewOwnerEmployeeId, leadFilters.recordType, setLeadStageCounts]);

  const loadDelayCount = useCallback(async () => {
    const res = await getCrmLeadCounts({
      status: "active",
      followUp: "overdue",
      recordType: "lead",
    });
    if (res.success && res.data) setDelayCount(res.data.total);
    else setDelayCount(0);
  }, [setDelayCount]);

  const loadPipeline = useCallback(async () => {
    const res = await getCrmLeads({
      page: 1,
      pageSize: 500,
      status: "active",
      sort: "updatedAt",
      order: "desc",
      recordType: "lead",
    });
    if (res.success) {
      setPipelineLeads(ensurePaginatedLeads(res.data).items);
    } else {
      setPipelineLeads([]);
    }
  }, [setPipelineLeads]);

  const loadActivities = useCallback(async () => {
    const [actRes, leadsRes] = await Promise.all([
      getCrmActivities(activityPage, activityPageSize),
      getCrmLeads({ page: 1, pageSize: 100, recordType: "lead" }),
    ]);
    if (actRes.success) {
      setActivitiesPage(ensurePaginatedActivities(actRes.data));
    } else {
      setActivitiesPage(ensurePaginatedActivities(null));
    }
    if (leadsRes.success) {
      setActivityLeads(ensurePaginatedLeads(leadsRes.data).items);
    } else {
      setActivityLeads([]);
    }
  }, [
    activityPage,
    activityPageSize,
    setActivitiesPage,
    setActivityLeads,
  ]);

  const loadFeedback = useCallback(async () => {
    const [fbRes, leadsRes] = await Promise.all([
      getCrmFeedbackList(),
      getCrmLeads({ page: 1, pageSize: 100, recordType: "lead" }),
    ]);
    if (fbRes.success) setFeedback(ensureCrmList(fbRes.data));
    else setFeedback([]);
    if (leadsRes.success) {
      setActivityLeads(ensurePaginatedLeads(leadsRes.data).items);
    }
  }, [setFeedback, setActivityLeads]);

  const loadPerformance = useCallback(async () => {
    if (!canViewPerformance) return;
    const res = await getCrmPerformance();
    if (res.success) setPerformance(ensureSalesPerformance(res.data));
    else setPerformance([]);
  }, [canViewPerformance, setPerformance]);

  return {
    loadCore,
    loadDashboard,
    loadLeads,
    loadLeadCounts,
    loadDelayCount,
    loadPipeline,
    loadActivities,
    loadFeedback,
    loadPerformance,
  };
}
