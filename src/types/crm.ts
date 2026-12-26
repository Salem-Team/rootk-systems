import type { BaseEntity, PaginatedResult } from "@/types";
import type { CrmContactKind } from "@/lib/crm/contact-identity";

export type { CrmContactKind };

export type CrmLeadContact = {
  kind: CrmContactKind;
  phone: string;
  phoneNormalized: string | null;
  /** Name of an extra number. */
  label?: string | null;
};

export type CrmLeadStatus = "active" | "inactive" | "archived";

/** List filter only — not a stored lead status. Soft-deleted rows, admin-only. */
export type CrmLeadListStatus = CrmLeadStatus | "deleted";

/** Pipeline leads vs Excel cold-call lists (same table, isolated totals). */
export type CrmRecordType = "lead" | "cold_call";

export type CrmLeadSource =
  | "facebook"
  | "instagram"
  | "tiktok"
  | "website"
  | "whatsapp"
  | "referral"
  | "organic"
  | "advertisement"
  | "google"
  | "chatgpt"
  | "other";

export type CrmNextAction =
  | "call"
  | "whatsapp"
  | "email"
  | "meeting"
  | "follow_up"
  | "send_proposal"
  | "none";

export type CrmStageCategory = "open" | "won" | "lost" | "other";

export type CrmActivityType =
  | "call"
  | "whatsapp"
  | "email"
  | "meeting"
  | "note"
  | "stage_change"
  | "assignment"
  | "feedback"
  | "follow_up"
  | "status_change"
  | "created"
  | "other";

/** Meeting channel when logging a CRM meeting activity. */
export type CrmMeetingMode = "online" | "offline";

/** Physical meeting place (offline meetings). */
export type CrmMeetingLocation = "our_company" | "client_company";

export type CrmLeadTag =
  | "hot"
  | "warm"
  | "cold"
  | "vip"
  | "high_budget"
  | "follow_up"
  | "interested";

export type CrmCapability =
  | "view"
  | "create"
  | "edit"
  | "delete"
  | "assign"
  | "manage_stages"
  | "manage_feedback_types"
  | "manage_business_types"
  | "view_dashboard"
  | "view_reports"
  | "view_performance"
  | "view_audit"
  | "export";

export type CrmFollowUpFilter = "today" | "upcoming" | "overdue" | "none";

export type CrmDateRangePreset =
  | "today"
  | "this_week"
  | "last_7_days"
  | "this_month"
  | "all";

export type CrmHistoryAction =
  | "lead_created"
  | "lead_updated"
  | "lead_assigned"
  | "lead_reassigned"
  | "stage_changed"
  | "status_changed"
  | "feedback_added"
  | "feedback_updated"
  | "lead_deleted"
  | "lead_restored"
  | "stage_created"
  | "stage_updated"
  | "stage_deleted"
  | "follow_up_created"
  | "follow_up_completed"
  | "activity_added";

export interface CrmSubStage extends BaseEntity {
  id: string;
  stageId: string;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
}

export interface CrmStage extends BaseEntity {
  id: string;
  name: string;
  description: string;
  color: string;
  sortOrder: number;
  active: boolean;
  conversionProbability: number | null;
  category: CrmStageCategory;
  /** Nested when loaded via stage catalog APIs. */
  subStages?: CrmSubStage[];
}

export interface CrmFeedbackType extends BaseEntity {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
  isLossReason: boolean;
}

/** Company / industry type (مجال عمل العميل). */
export interface CrmBusinessType extends BaseEntity {
  id: string;
  name: string;
  description: string;
  sortOrder: number;
  active: boolean;
}

export interface CrmLead extends BaseEntity {
  id: string;
  name: string;
  phone: string;
  /** E.164, `h:{kind}:{handle}`, or null when the display value could not be canonicalized. */
  phoneNormalized?: string | null;
  /** Inferred from `phone` / `phoneNormalized` when omitted (legacy rows). */
  contactKind?: CrmContactKind;
  /** Additional phones / usernames besides the primary `phone` field. */
  contacts?: CrmLeadContact[];
  email: string;
  companyName: string;
  /** Free-text company location / city / address. */
  companyLocation: string;
  businessTypeId: string | null;
  source: CrmLeadSource;
  ownerEmployeeId: string | null;
  stageId: string;
  subStageId: string | null;
  status: CrmLeadStatus;
  /** Defaults to `lead` for legacy local/demo rows. */
  recordType?: CrmRecordType;
  tags: CrmLeadTag[];
  nextAction: CrmNextAction;
  nextFollowUpAt: string | null;
  lastActivityAt: string | null;
  lossReasonTypeId: string | null;
  notes: string;
  /** What the customer asked for / product interest. */
  request: string;
  /** Free-text budget (e.g. "50 ألف", "تحت التفاوض"). */
  budget: string;
  convertedAt: string | null;
}

export interface CrmLeadActivity extends BaseEntity {
  id: string;
  leadId: string;
  type: CrmActivityType;
  title: string;
  description: string;
  actorEmployeeId: string | null;
  /** Resolved display name of the person who logged the event. */
  actorName?: string;
  /** Lead display name when the feed includes soft-deleted leads. */
  leadName?: string;
  occurredAt: string;
  /** Present when type is meeting. */
  meetingMode?: CrmMeetingMode | null;
  /** Venue for offline meetings. */
  meetingLocation?: CrmMeetingLocation | null;
}

export interface CrmLeadFeedback extends BaseEntity {
  id: string;
  leadId: string;
  feedbackTypeId: string;
  customerFeedback: string;
  /** true = answered (Active Call), false = no answer (Inactive). */
  callAnswered: boolean;
  nextAction: CrmNextAction;
  nextFollowUpAt: string | null;
  /** Present when a meeting was logged with this feedback. */
  meetingMode: CrmMeetingMode | null;
  /** Offline venue; null when online or no meeting. */
  meetingLocation: CrmMeetingLocation | null;
  notes: string;
  recordedByEmployeeId: string | null;
  /** Resolved display name of the person who recorded the note. */
  recordedByName?: string;
  mentionedUserIds?: string[];
  mentionedUsers?: { id: string; name: string }[];
}

export type CrmClientRequestKind =
  | "price_exception"
  | "technical_proposal"
  | "contract";

export type CrmClientRequestStatus = "open" | "answered";

export interface TechnicalProposalSection {
  id: string;
  title: string;
  intro: string;
  bullets: string[];
}

export interface TechnicalProposalDocument {
  title: string;
  subtitle: string;
  intro: string;
  sections: TechnicalProposalSection[];
  noteTitle: string;
  note: string;
  /** Shared sequential file number for this client's annex and contract, e.g. RK-0007. */
  reference?: string;
}

export interface CrmClientRequestReply extends BaseEntity {
  id: string;
  requestId: string;
  body: string;
  authorEmployeeId: string;
  fromManagement: boolean;
}

export interface CrmClientRequest extends BaseEntity {
  id: string;
  leadId: string;
  leadName: string;
  leadPhone: string;
  kind: CrmClientRequestKind;
  status: CrmClientRequestStatus;
  message: string;
  listedPrice: string;
  requestedPrice: string;
  requestedByEmployeeId: string;
  replies: CrmClientRequestReply[];
  proposal?: TechnicalProposalDocument | null;
}

export interface CrmLeadHistoryEvent extends BaseEntity {
  id: string;
  leadId: string | null;
  action: CrmHistoryAction | string;
  actorId: string;
  actorName: string;
  note: string;
  previousValue: string | null;
  newValue: string | null;
}

export interface CrmLeadFilters {
  search?: string;
  stageId?: string;
  subStageId?: string;
  status?: CrmLeadListStatus | "";
  source?: CrmLeadSource | "";
  ownerEmployeeId?: string;
  tag?: CrmLeadTag | "";
  followUp?: CrmFollowUpFilter | "";
  /** Defaults to `lead` so cold calls stay out of pipeline totals. */
  recordType?: CrmRecordType;
  /** Drop lost-stage rows so the list matches "total clients". */
  excludeLost?: boolean;
  /** `any` = every lost client. Otherwise a loss-reason feedback type id. */
  lossReason?: string;
  dateFrom?: string;
  dateTo?: string;
  range?: CrmDateRangePreset;
  page?: number;
  pageSize?: number;
  sort?: "createdAt" | "updatedAt" | "name" | "nextFollowUpAt" | "lastActivityAt";
  order?: "asc" | "desc";
}

export type PaginatedLeads = PaginatedResult<CrmLead>;
export type PaginatedActivities = PaginatedResult<CrmLeadActivity>;

export interface CrmStageCard {
  id: string;
  name: string;
  color: string;
  category: CrmStageCategory;
  count: number;
  percent: number;
  trendPercent: number;
}

export interface CrmKpis {
  totalLeads: number;
  newLeads: number;
  activeLeads: number;
  converted: number;
  conversionRate: number;
}

export interface CrmChartPoint {
  key: string;
  label: string;
  value: number;
  color?: string;
}

export interface CrmTrendPoint {
  date: string;
  value: number;
}

export interface CrmAttentionItem {
  id: string;
  severity: "critical" | "warning" | "info";
  kind:
    | "overdue_followups"
    | "no_next_action"
    | "inactive_leads"
    | "sales_attention";
  title: string;
  count: number;
  hrefFilter?: Partial<CrmLeadFilters>;
  ownerEmployeeId?: string;
}

export interface CrmInsight {
  id: string;
  text: string;
}

export interface CrmDashboard {
  kpis: CrmKpis;
  stageCards: CrmStageCard[];
  leadsByStage: CrmChartPoint[];
  leadsTrend: CrmTrendPoint[];
  conversionTrend: CrmTrendPoint[];
  feedbackReasons: CrmChartPoint[];
  salesPerformance: CrmSalesPerformanceRow[];
  interactionBreakdown: CrmInteractionBreakdown;
  needsAttention: CrmAttentionItem[];
  insights: CrmInsight[];
}

export interface CrmCallMeetingBucket {
  activeCalls: number;
  inactiveCalls: number;
  meetings: number;
  meetingsOnline: number;
  meetingsOffline: number;
  meetingsOurCompany: number;
  meetingsClientCompany: number;
}

export interface CrmDayInteractionRow extends CrmCallMeetingBucket {
  date: string;
  label: string;
}

export interface CrmHourInteractionRow extends CrmCallMeetingBucket {
  hour: number;
  label: string;
}

export interface CrmClientCallRow {
  leadId: string;
  leadName: string;
  companyName: string;
  phone: string;
  phoneNormalized: string | null;
  ownerEmployeeId: string | null;
  ownerEmployeeName: string;
  /** yyyy-MM-dd for this row's day. */
  date: string;
  /** Contacts (calls + meetings) on `date`. */
  contactsThatDay: number;
  /** Lifetime contacts for this client. */
  contactsTotal: number;
  activeCalls: number;
  inactiveCalls: number;
  meetings: number;
  meetingsOnline: number;
  meetingsOffline: number;
  meetingsOurCompany: number;
  meetingsClientCompany: number;
}

/** Single feedback/call row for drill-down popups in Performance/Reports. */
export interface CrmInteractionCallDetail {
  id: string;
  leadId: string;
  leadName: string;
  companyName: string;
  /** yyyy-MM-dd */
  date: string;
  createdAt: string;
  callAnswered: boolean;
  customerFeedback: string;
  notes: string;
  nextAction: CrmNextAction | string;
  meetingMode: CrmMeetingMode | null;
  meetingLocation: CrmMeetingLocation | null;
  recordedByEmployeeId: string | null;
  recordedByEmployeeName: string;
  ownerEmployeeId: string | null;
  feedbackTypeId: string;
}

export interface CrmInteractionBreakdown {
  totals: CrmCallMeetingBucket;
  byDay: CrmDayInteractionRow[];
  byHour: CrmHourInteractionRow[];
  byClient: CrmClientCallRow[];
  /** Filtered call/feedback rows for the same period (popup drill-down). */
  calls: CrmInteractionCallDetail[];
}

export interface CrmSalesPerformanceRow {
  employeeId: string;
  employeeName: string;
  leads: number;
  active: number;
  won: number;
  lost: number;
  conversionRate: number;
  followUps: number;
  overdue: number;
  withoutNextAction: number;
  inactive: number;
  /** Feedback calls marked answered (رد). */
  activeCalls: number;
  /** Feedback calls marked no-answer (مردش). */
  inactiveCalls: number;
  meetings: number;
  meetingsOnline: number;
  meetingsOffline: number;
  needsAttention: boolean;
}

export interface CrmSalesProfileLead {
  id: string;
  name: string;
  companyName: string;
  phone: string;
  phoneNormalized?: string | null;
  source: CrmLeadSource;
  status: CrmLeadStatus;
  stageId: string;
  stageName: string;
  stageColor: string;
  stageCategory: CrmStageCategory;
  nextFollowUpAt: string | null;
  ownerEmployeeId: string | null;
}

export type CrmSalesProfileCardKey =
  | "total"
  | "active"
  | "won"
  | "lost"
  | "conversion"
  | "pendingFollowUps"
  | "stage";

export interface CrmSalesProfile {
  employeeId: string;
  employeeName: string;
  overview: {
    totalLeads: number;
    activeLeads: number;
    won: number;
    lost: number;
    conversionRate: number;
    pendingFollowUps: number;
  };
  pipeline: CrmStageCard[];
  leads: CrmSalesProfileLead[];
  recentActivities: CrmLeadActivity[];
  feedback: CrmLeadFeedback[];
}

export interface CrmDashboardFilters {
  dateFrom?: string;
  dateTo?: string;
  range?: CrmDateRangePreset;
  /** Optional hour-of-day filter (0–23). */
  hour?: number;
  ownerEmployeeId?: string;
  source?: CrmLeadSource | "";
  stageId?: string;
  status?: CrmLeadStatus | "";
}

export type CrmCallDirection = "incoming" | "outgoing";
export type CrmCallStatus =
  | "answered"
  | "missed"
  | "rejected"
  | "failed"
  | "unknown";
export type CrmCallSource = "manual" | "web" | "android" | "ios";

export interface CrmCall {
  id: string;
  leadId: string;
  employeeId: string | null;
  phoneNumber: string;
  phoneNormalized: string | null;
  direction: CrmCallDirection;
  status: CrmCallStatus;
  startedAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  source: CrmCallSource;
  externalCallId: string | null;
  notes: string;
  activityId: string | null;
  feedbackId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CrmDuplicateLeadSummary {
  id: string;
  name: string;
  phone: string;
  phoneNormalized: string | null;
  ownerEmployeeId: string | null;
  stageId: string;
}

export interface CrmPhoneMatchResult {
  lead: CrmLead | null;
  ownedByOther: boolean;
}

/** A client rang this phone. Stored natively until the server has it. */
export interface CrmLeadRing {
  id: string;
  leadId: string;
  phone: string;
  /** Epoch milliseconds. */
  at: number;
  status: "answered" | "missed" | "unknown";
}

/** What a seller needs while this client is ringing. */
export interface CrmCallerCard {
  lead: CrmLead;
  businessType: string;
  lastFeedback: { text: string; at: string } | null;
}

export interface CrmPhoneDuplicateGroup {
  phoneNormalized: string;
  count: number;
  leads: CrmDuplicateLeadSummary[];
}
