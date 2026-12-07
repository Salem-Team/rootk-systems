"use client";

import { useMemo } from "react";
import { EmptyState } from "@/components/shared/empty-state";
import { ListPagination } from "@/components/shared/list-pagination";
import { TableSkeleton } from "@/components/shared/loading-state";
import { BidiBlocks } from "@/components/shared/bidi-text";
import { LtrNum } from "@/components/shared/ltr-num";
import { useTranslation } from "@/hooks/use-translation";
import { formatIsoDateTime } from "@/lib/format-time";
import { ensureCrmList } from "@/lib/crm-normalize";
import { formatStageChangeDescription } from "@/lib/crm/stage-change-label";
import type { ListPageSize } from "@/lib/list-pagination";
import { cn } from "@/lib/utils";
import type { Employee } from "@/types";
import type {
  CrmLead,
  CrmLeadActivity,
  CrmStage,
  PaginatedActivities,
} from "@/types/crm";

interface CrmActivitiesPanelProps {
  page: PaginatedActivities;
  leads: CrmLead[];
  employees: Employee[];
  stages?: CrmStage[];
  loading?: boolean;
  onLeadClick?: (leadId: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: ListPageSize) => void;
  className?: string;
}

function formatWhen(iso: string): string {
  return formatIsoDateTime(iso, "en", "d MMM yyyy · h:mm a");
}

/** Recent CRM activities feed — append-only history with server pagination. */
export function CrmActivitiesPanel({
  page,
  leads: leadsProp,
  employees: employeesProp,
  stages: stagesProp = [],
  loading = false,
  onLeadClick,
  onPageChange,
  onPageSizeChange,
  className,
}: CrmActivitiesPanelProps) {
  const { t } = useTranslation();
  const activities = ensureCrmList<CrmLeadActivity>(page.items);
  const leads = ensureCrmList<CrmLead>(leadsProp);
  const employees = ensureCrmList<Employee>(employeesProp);
  const stages = ensureCrmList<CrmStage>(stagesProp);
  const leadMap = useMemo(
    () => new Map(leads.map((l) => [l.id, l])),
    [leads]
  );
  const employeeMap = useMemo(
    () => new Map(employees.map((e) => [e.id, e.name])),
    [employees]
  );
  const stageNameById = useMemo(
    () => new Map(stages.map((s) => [s.id, s.name])),
    [stages]
  );

  if (loading) return <TableSkeleton rows={5} />;

  const from = page.total === 0 ? 0 : (page.page - 1) * page.pageSize + 1;
  const to = Math.min(page.page * page.pageSize, page.total);

  return (
    <section className={cn("surface-panel", className)}>
      <div className="panel-header">
        <h2 className="text-sm font-semibold tracking-tight">
          {t("crm.activities.title")}
        </h2>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {t("crm.activities.description")}
        </p>
      </div>

      {page.total === 0 ? (
        <div className="p-6">
          <EmptyState
            title={t("crm.empty.activities")}
            description={t("crm.empty.activitiesDesc")}
          />
        </div>
      ) : (
        <>
          <ul className="divide-y divide-border/60">
            {activities.map((item) => {
              const lead = leadMap.get(item.leadId);
              const leadLabel = lead?.name ?? item.leadName;
              const actor =
                item.actorName ||
                (item.actorEmployeeId
                  ? employeeMap.get(item.actorEmployeeId)
                  : null);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    disabled={!onLeadClick}
                    onClick={() => onLeadClick?.(item.leadId)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 px-3 py-3 text-start sm:px-4",
                      onLeadClick
                        ? "transition-colors hover:bg-muted/45 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                        : "cursor-default"
                    )}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-[13px] font-semibold">{item.title}</p>
                      <LtrNum className="shrink-0 font-mono text-[10px] text-muted-foreground">
                        {formatWhen(item.occurredAt)}
                      </LtrNum>
                    </div>
                    {item.description ? (
                      <BidiBlocks
                        text={
                          item.type === "stage_change"
                            ? formatStageChangeDescription(
                                item.description,
                                stageNameById,
                                (fromLabel, toLabel) =>
                                  t("crm.activityType.stageFromTo", {
                                    from: fromLabel,
                                    to: toLabel,
                                  })
                              )
                            : item.description
                        }
                        className="text-[12px] text-muted-foreground"
                      />
                    ) : null}
                    <p className="text-[11px] text-muted-foreground/80">
                      {actor ? (
                        <>
                          {t("crm.activities.by")} {actor}
                          {" · "}
                        </>
                      ) : null}
                      {leadLabel ? (
                        <>
                          {t("crm.activities.onLead")} {leadLabel}
                        </>
                      ) : (
                        item.type
                      )}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="border-t border-border/60 p-3 sm:p-4">
            <ListPagination
              page={page.page}
              totalPages={page.totalPages}
              total={page.total}
              from={from}
              to={to}
              pageSize={page.pageSize as ListPageSize}
              onPageChange={onPageChange}
              onPageSizeChange={onPageSizeChange}
            />
          </div>
        </>
      )}
    </section>
  );
}
