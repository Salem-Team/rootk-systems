import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { CrmLossReasonPayload } from "@/components/crm/crm-loss-reason-dialog";
import { isAdminRole } from "@/constants/roles";
import { useTranslation } from "@/hooks/use-translation";
import { CRM_UPDATED_EVENT } from "@/lib/events";
import { formatMaybeDateTime } from "@/lib/crm/format";
import { appendLossReasonNote } from "@/lib/crm/loss-reason";
import { ensureLeadFeedbackList, ensureLeadTimeline } from "@/lib/crm-normalize";
import {
  addCrmLeadActivity,
  getCrmFeedbackList,
  getCrmLead,
  getCrmLeadTimeline,
  restoreCrmLead,
  updateCrmLead,
} from "@/services/crm.service";
import { useSessionStore } from "@/stores/session-store";
import type { Employee } from "@/types";
import type {
  CrmActivityType,
  CrmFeedbackType,
  CrmLead,
  CrmLeadActivity,
  CrmLeadFeedback,
  CrmStage,
} from "@/types/crm";

interface UseCrmLeadSheetArgs {
  leadId: string | null;
  open: boolean;
  initialTab?: string;
  stages: CrmStage[];
  employees: Employee[];
  feedbackTypes: CrmFeedbackType[];
  onChanged?: () => void;
  /** The lead stopped being visible to this user, e.g. an employee just marked it lost. */
  onHidden?: () => void;
}

export function useCrmLeadSheet({
  leadId,
  open,
  initialTab = "overview",
  stages,
  employees,
  feedbackTypes,
  onChanged,
  onHidden,
}: UseCrmLeadSheetArgs) {
  const { t } = useTranslation();
  const isAdmin = useSessionStore((s) => isAdminRole(s.role));
  const [lead, setLead] = useState<CrmLead | null>(null);
  const [timeline, setTimeline] = useState<CrmLeadActivity[]>([]);
  const [feedback, setFeedback] = useState<CrmLeadFeedback[]>([]);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState("overview");
  const [activityOpen, setActivityOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [followOpen, setFollowOpen] = useState(false);
  const [lossReasonOpen, setLossReasonOpen] = useState(false);
  const [pendingLostStageId, setPendingLostStageId] = useState<string | null>(
    null
  );
  const [actType, setActType] = useState<CrmActivityType>("note");
  const [actTitle, setActTitle] = useState("");
  const [actDesc, setActDesc] = useState("");
  const [followAt, setFollowAt] = useState("");
  const [saving, setSaving] = useState(false);

  const safeStages = useMemo(
    () => (Array.isArray(stages) ? stages : []),
    [stages]
  );
  const safeEmployees = useMemo(
    () => (Array.isArray(employees) ? employees : []),
    [employees]
  );
  const safeFeedbackTypes = useMemo(
    () => (Array.isArray(feedbackTypes) ? feedbackTypes : []),
    [feedbackTypes]
  );
  const lossReasons = useMemo(
    () => safeFeedbackTypes.filter((ft) => ft.active && ft.isLossReason),
    [safeFeedbackTypes]
  );
  const stageMap = useMemo(
    () => new Map(safeStages.map((s) => [s.id, s])),
    [safeStages]
  );
  const employeeMap = useMemo(
    () => new Map(safeEmployees.map((e) => [e.id, e.name])),
    [safeEmployees]
  );
  const feedbackTypeMap = useMemo(
    () => new Map(safeFeedbackTypes.map((f) => [f.id, f.name])),
    [safeFeedbackTypes]
  );

  const reload = useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    const [leadRes, tlRes, fbRes] = await Promise.all([
      getCrmLead(leadId),
      getCrmLeadTimeline(leadId),
      getCrmFeedbackList({ leadId }),
    ]);
    if (leadRes.success) setLead(leadRes.data);
    if (tlRes.success) {
      setTimeline(ensureLeadTimeline(tlRes.data));
    } else {
      setTimeline([]);
    }
    if (fbRes.success) {
      setFeedback(ensureLeadFeedbackList(fbRes.data));
    } else {
      setFeedback([]);
    }
    setLoading(false);
  }, [leadId]);

  useEffect(() => {
    if (open && leadId) {
      setTab(initialTab || "overview");
      void reload();
    } else if (!open) {
      setLead(null);
      setTimeline([]);
      setFeedback([]);
      setLossReasonOpen(false);
      setPendingLostStageId(null);
    }
  }, [open, leadId, reload, initialTab]);

  useEffect(() => {
    if (!open || !leadId) return;
    const onUpdate = () => {
      void getCrmLeadTimeline(leadId).then((res) => {
        if (res.success) setTimeline(ensureLeadTimeline(res.data));
      });
    };
    window.addEventListener(CRM_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(CRM_UPDATED_EVENT, onUpdate);
  }, [open, leadId]);

  const stage = lead ? stageMap.get(lead.stageId) : undefined;
  const pendingLostStage = pendingLostStageId
    ? stageMap.get(pendingLostStageId)
    : undefined;
  const lossReasonName = lead?.lossReasonTypeId
    ? (feedbackTypeMap.get(lead.lossReasonTypeId) ?? null)
    : null;
  const ownerName = lead?.ownerEmployeeId
    ? (employeeMap.get(lead.ownerEmployeeId) ?? t("crm.leads.unassigned"))
    : t("crm.leads.unassigned");

  function refreshAfterChange(stageId?: string) {
    const lost = stageId && stageMap.get(stageId)?.category === "lost";
    if (lost && !isAdmin) onHidden?.();
    else void reload();
    onChanged?.();
  }

  async function applyStageChange(
    stageId: string,
    payload?: CrmLossReasonPayload
  ) {
    if (!lead) return;
    setSaving(true);
    const reasonName = payload
      ? (feedbackTypeMap.get(payload.lossReasonTypeId) ?? "Lost")
      : "";
    const nextNotes =
      payload && reasonName
        ? appendLossReasonNote(lead.notes ?? "", reasonName, payload.details)
        : undefined;
    const res = await updateCrmLead(lead.id, {
      stageId,
      ...(payload ? { lossReasonTypeId: payload.lossReasonTypeId } : {}),
      ...(nextNotes !== undefined ? { notes: nextNotes } : {}),
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.message ?? t("crm.errors.saveFailed"));
      return;
    }
    toast.success(t("crm.toast.leadUpdated"));
    setLossReasonOpen(false);
    setPendingLostStageId(null);
    refreshAfterChange(stageId);
  }

  async function changeStage(stageId: string) {
    if (!lead || stageId === lead.stageId) return;
    const next = stageMap.get(stageId);
    if (!next) return;
    if (next.category === "lost") {
      setPendingLostStageId(stageId);
      setLossReasonOpen(true);
      return;
    }
    await applyStageChange(stageId);
  }

  async function confirmLossReason(payload: CrmLossReasonPayload) {
    if (!pendingLostStageId) return;
    await applyStageChange(pendingLostStageId, payload);
  }

  async function restore() {
    if (!lead) return;
    setSaving(true);
    const res = await restoreCrmLead(lead.id);
    setSaving(false);
    if (!res.success) {
      toast.error(res.message ?? t("crm.errors.saveFailed"));
      return;
    }
    toast.success(t("crm.toast.leadRestored"));
    void reload();
    onChanged?.();
  }

  async function saveActivity() {
    if (!lead || !actTitle.trim()) return;
    setSaving(true);
    const res = await addCrmLeadActivity(lead.id, {
      type: actType,
      title: actTitle.trim(),
      description: actDesc,
    });
    setSaving(false);
    if (!res.success) {
      toast.error(res.message ?? t("crm.errors.saveFailed"));
      return;
    }
    toast.success(t("crm.toast.activityAdded"));
    setActivityOpen(false);
    setActTitle("");
    setActDesc("");
    void reload();
    onChanged?.();
  }

  async function saveFollowUp() {
    if (!lead || !followAt) return;
    setSaving(true);
    const iso = new Date(followAt).toISOString();
    const res = await updateCrmLead(lead.id, {
      nextFollowUpAt: iso,
      nextAction: lead.nextAction === "none" ? "follow_up" : lead.nextAction,
    });
    if (res.success) {
      await addCrmLeadActivity(lead.id, {
        type: "follow_up",
        title: t("crm.actions.scheduleFollowUp"),
        description: formatMaybeDateTime(iso),
      });
    }
    setSaving(false);
    if (!res.success) {
      toast.error(res.message ?? t("crm.errors.saveFailed"));
      return;
    }
    toast.success(t("crm.toast.leadUpdated"));
    setFollowOpen(false);
    void reload();
    onChanged?.();
  }

  return {
    t,
    lead,
    timeline,
    feedback,
    loading,
    tab,
    setTab,
    activityOpen,
    setActivityOpen,
    feedbackOpen,
    setFeedbackOpen,
    followOpen,
    setFollowOpen,
    lossReasonOpen,
    setLossReasonOpen,
    pendingLostStage,
    pendingLostStageId,
    setPendingLostStageId,
    lossReasons,
    lossReasonName,
    actType,
    setActType,
    actTitle,
    setActTitle,
    actDesc,
    setActDesc,
    followAt,
    setFollowAt,
    saving,
    safeStages,
    feedbackTypeMap,
    reload,
    stage,
    isAdmin,
    ownerName,
    changeStage,
    confirmLossReason,
    restore,
    refreshAfterChange,
    saveActivity,
    saveFollowUp,
  };
}
