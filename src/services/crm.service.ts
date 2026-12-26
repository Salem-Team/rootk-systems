export {
  getCrmStages,
  upsertCrmStage,
  reorderCrmStageList,
  removeCrmStage,
  upsertCrmSubStage,
  reorderCrmSubStageList,
  removeCrmSubStage,
  getCrmFeedbackTypes,
  upsertCrmFeedbackType,
  removeCrmFeedbackType,
} from "@/services/crm/crm-stages.service";

export {
  getCrmBusinessTypes,
  upsertCrmBusinessType,
  removeCrmBusinessType,
} from "@/services/crm/crm-business-types.service";

export {
  getAllCrmLeads,
  getCrmLeads,
  getCrmLeadCounts,
  getCrmLead,
  createCrmLead,
  updateCrmLead,
  removeCrmLead,
  restoreCrmLead,
  bulkUpdateCrmLeads,
} from "@/services/crm/crm-leads.service";

export {
  importCrmLeads,
  exportCrmLeadRows,
} from "@/services/crm/crm-leads-io.service";

export {
  addCrmLeadActivity,
  logCrmQuotationExport,
  getCrmLeadTimeline,
  addCrmLeadFeedback,
  getCrmFeedbackList,
  getCrmActivities,
} from "@/services/crm/crm-activities.service";

export {
  recordCrmLeadCall,
  matchCrmLeadByPhone,
  getCrmPhoneDuplicates,
} from "@/services/crm/crm-calls.service";

export {
  getCrmDashboard,
  getCrmPerformance,
  getCrmSalesProfile,
} from "@/services/crm/crm-dashboard.service";

export {
  getWebsiteAutoLead,
  updateWebsiteAutoLead,
} from "@/services/crm/crm-website-auto-lead.service";
export type { WebsiteAutoLeadConfig } from "@/services/crm/crm-website-auto-lead.service";
