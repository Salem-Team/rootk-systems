"use client";

import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useTranslation } from "@/hooks/use-translation";
import { emptyProjectPhase } from "@/lib/work-project";
import { cn } from "@/lib/utils";
import { updateWorkProject } from "@/services/work.service";
import type { ProjectPhaseStatus, WorkProject, WorkProjectPhase } from "@/types/work-project";

const selectClass = cn(
  "h-11 w-full min-w-0 rounded-xl border border-border/80 bg-card px-3 text-base text-foreground sm:h-10 sm:text-sm",
  "hover:border-border focus-visible:border-primary/45 focus-visible:outline-none",
  "focus-visible:ring-[3px] focus-visible:ring-ring/18"
);

/** Add / edit phases on a project the employee belongs to (permission-gated by caller). */
export function EmployeeProjectPhasesEditor({
  project,
  onSaved,
}: {
  project: WorkProject;
  onSaved?: (project: WorkProject) => void;
}) {
  const { t } = useTranslation();
  const [phases, setPhases] = useState<WorkProjectPhase[]>(project.phases);
  const [busy, setBusy] = useState(false);
  const dirty =
    JSON.stringify(phases) !== JSON.stringify(project.phases);

  useEffect(() => {
    setPhases(project.phases);
  }, [project.id, project.phases, project.updatedAt]);

  function patchPhase(id: string, patch: Partial<WorkProjectPhase>) {
    setPhases((current) =>
      current.map((phase) => (phase.id === id ? { ...phase, ...patch } : phase))
    );
  }

  function addPhase() {
    setPhases((current) => [...current, emptyProjectPhase()]);
  }

  function removePhase(id: string) {
    setPhases((current) => {
      const target = current.find((phase) => phase.id === id);
      if (target && target.tasks.length > 0) {
        toast.error(t("workHub.projectsPhaseHasTasks"));
        return current;
      }
      return current.filter((phase) => phase.id !== id);
    });
  }

  async function save() {
    const named = phases.filter((phase) => phase.name.trim());
    if (named.length !== phases.length) {
      toast.error(t("workAdmin.projects.validationPhase"));
      return;
    }
    setBusy(true);
    const res = await updateWorkProject(project.id, {
      name: project.name,
      description: project.description,
      technicalDetails: project.technicalDetails,
      fullDescription: project.fullDescription,
      status: project.status,
      startDate: project.startDate,
      endDate: project.endDate,
      leadId: project.leadId,
      memberIds: project.memberIds,
      phases: named.map((phase) => ({
        ...phase,
        name: phase.name.trim(),
        description: phase.description.trim(),
      })),
    });
    setBusy(false);
    if (!res.success) {
      toast.error(res.message ?? t("common.error"));
      return;
    }
    setPhases(res.data.phases);
    onSaved?.(res.data);
    toast.success(t("workHub.projectsPhasesSaved"));
  }

  return (
    <section className="grid gap-3 rounded-2xl border border-primary/25 bg-primary/[0.03] p-3.5 sm:p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h3 className="text-[13px] font-semibold text-primary">
          {t("workHub.projectsManagePhases")}
        </h3>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-10 touch-manipulation rounded-xl sm:h-9"
            onClick={addPhase}
            disabled={busy}
          >
            <Plus className="h-3.5 w-3.5" />
            {t("workAdmin.projects.addPhase")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-10 touch-manipulation rounded-xl sm:h-9"
            onClick={() => void save()}
            disabled={busy || !dirty}
          >
            {busy ? t("common.loading") : t("workHub.projectsSavePhases")}
          </Button>
        </div>
      </div>

      <ol className="grid gap-2.5">
        {phases.map((phase, index) => (
          <li
            key={phase.id}
            className="grid min-w-0 gap-2 rounded-xl border border-border/70 bg-card p-3 sm:p-3.5"
          >
            <div className="flex items-start gap-2">
              <span className="mt-2.5 w-5 shrink-0 font-mono text-[11px] font-semibold text-primary">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div className="grid min-w-0 flex-1 gap-2">
                <div className="flex items-start gap-1.5">
                  <Input
                    value={phase.name}
                    onChange={(event) =>
                      patchPhase(phase.id, { name: event.target.value })
                    }
                    placeholder={t("workAdmin.projects.phaseName")}
                    className="h-11 min-w-0 flex-1 rounded-xl text-base sm:h-10 sm:text-sm"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11 shrink-0 touch-manipulation rounded-xl text-muted-foreground sm:h-10 sm:w-10"
                    aria-label={t("workAdmin.projects.removePhase")}
                    onClick={() => removePhase(phase.id)}
                    disabled={busy}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_8.5rem]">
                  <label className="flex h-11 min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-input bg-background px-2.5 sm:h-10">
                    <span className="shrink-0 text-[12px] font-bold text-primary">
                      {t("workAdmin.projects.fieldStart")}
                    </span>
                    <input
                      type="date"
                      value={phase.startDate}
                      onChange={(event) =>
                        patchPhase(phase.id, { startDate: event.target.value })
                      }
                      className="h-full w-0 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
                    />
                  </label>
                  <label className="flex h-11 min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-input bg-background px-2.5 sm:h-10">
                    <span className="shrink-0 text-[12px] font-bold text-primary">
                      {t("workAdmin.projects.fieldEnd")}
                    </span>
                    <input
                      type="date"
                      value={phase.endDate}
                      onChange={(event) =>
                        patchPhase(phase.id, { endDate: event.target.value })
                      }
                      className="h-full w-0 min-w-0 flex-1 bg-transparent text-base outline-none sm:text-sm"
                    />
                  </label>
                  <select
                    className={selectClass}
                    value={phase.status}
                    aria-label={t("workAdmin.projects.fieldStatus")}
                    onChange={(event) =>
                      patchPhase(phase.id, {
                        status: event.target.value as ProjectPhaseStatus,
                      })
                    }
                  >
                    <option value="upcoming">
                      {t("workAdmin.projects.phaseUpcoming")}
                    </option>
                    <option value="active">
                      {t("workAdmin.projects.phaseActive")}
                    </option>
                    <option value="done">
                      {t("workAdmin.projects.phaseDone")}
                    </option>
                  </select>
                </div>
                <Textarea
                  value={phase.description}
                  onChange={(event) =>
                    patchPhase(phase.id, { description: event.target.value })
                  }
                  placeholder={t("workAdmin.projects.phaseNotes")}
                  className="min-h-[68px] rounded-xl text-base sm:text-sm"
                />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
