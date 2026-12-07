"use client";

import type { Dispatch, SetStateAction } from "react";
import { format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { CrmLeadContactList } from "@/components/crm/crm-lead-contact-list";
import { CrmLeadRowActions } from "@/components/crm/crm-lead-row-actions";
import { BidiText } from "@/components/shared/bidi-text";
import { EmptyState } from "@/components/shared/empty-state";
import { TableSkeleton } from "@/components/shared/loading-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableBody,
  DataTableCell,
  DataTableHead,
  DataTableHeader,
  DataTableHeaderRow,
  DataTableRow,
} from "@/components/ui/data-table";
import { useTranslation } from "@/hooks/use-translation";
import {
  formatBudgetCompact,
  formatRequestCompact,
  type CrmRequestProduct,
} from "@/lib/crm/request-budget-presets";
import { LtrNum } from "@/components/shared/ltr-num";
import { cn } from "@/lib/utils";
import type { CrmLead, CrmLeadFilters, CrmStage, PaginatedLeads } from "@/types/crm";

function formatMaybeDate(value: string | null): string {
  if (!value) return "—";
  try {
    return format(parseISO(value), "d MMM yyyy");
  } catch {
    return value;
  }
}

interface CrmLeadsTableProps {
  loading: boolean;
  page: PaginatedLeads;
  filters: CrmLeadFilters;
  stageMap: Map<string, CrmStage>;
  employeeMap: Map<string, string>;
  lossReasonNames?: Map<string, string>;
  selected: Set<string>;
  allSelected: boolean;
  someSelected?: boolean;
  hasActiveFilters: boolean;
  onAddLead?: () => void;
  onRowClick: (lead: CrmLead) => void;
  onViewHistory?: (lead: CrmLead) => void;
  onAddAction?: (lead: CrmLead) => void;
  onToggleAll: () => void;
  onToggleOne: (id: string) => void;
  onClearFilters: () => void;
  onFiltersChange: Dispatch<SetStateAction<CrmLeadFilters>>;
}

/** Leads data table body with selection checkboxes and pagination footer. */
export function CrmLeadsTable({
  loading,
  page,
  stageMap,
  employeeMap,
  lossReasonNames,
  selected,
  allSelected,
  someSelected = false,
  hasActiveFilters,
  onAddLead,
  onRowClick,
  onViewHistory,
  onAddAction,
  onToggleAll,
  onToggleOne,
  onClearFilters,
  onFiltersChange,
}: CrmLeadsTableProps) {
  const { t } = useTranslation();
  const items = page.items;
  const reasonById = lossReasonNames ?? new Map<string, string>();
  function lossReasonLabel(lead: CrmLead): string | null {
    const stage = stageMap.get(lead.stageId);
    if (stage?.category !== "lost") return null;
    if (!lead.lossReasonTypeId) return t("crm.filters.lossReasonUnknown");
    return reasonById.get(lead.lossReasonTypeId) ?? t("crm.filters.lossReasonUnknown");
  }
  const openHistory = onViewHistory ?? onRowClick;

  function productLabel(id: CrmRequestProduct) {
    return t(`crm.requestBudget.products.${id}`);
  }

  function requestPreview(raw: string | undefined) {
    return formatRequestCompact(raw ?? "", productLabel);
  }

  function budgetPreview(raw: string | undefined) {
    return formatBudgetCompact(raw ?? "");
  }

  /** Fixed columns so request text cannot paint over the phone. */
  const col = {
    check: "w-9",
    lead: "min-w-0",
    phone: "w-[10.25rem] px-2",
    request: "min-w-0",
    budget: "hidden w-[4.5rem] xl:table-cell",
    source: "hidden w-[7.25rem] xl:table-cell",
    sales: "hidden w-[8rem] 2xl:table-cell",
    stage: "w-[7.5rem]",
    activity: "hidden w-[7.25rem] 2xl:table-cell",
    follow: "hidden w-[7.25rem] 2xl:table-cell",
    status: "hidden w-[5.5rem] 2xl:table-cell",
    actions: "w-[7.5rem] px-1.5",
  };

  function SelectAllCheckbox({ className }: { className?: string }) {
    return (
      <input
        type="checkbox"
        checked={allSelected}
        ref={(el) => {
          if (el) el.indeterminate = someSelected;
        }}
        onChange={onToggleAll}
        onClick={(e) => e.stopPropagation()}
        aria-label={
          allSelected ? t("crm.actions.deselectAll") : t("crm.actions.selectAll")
        }
        className={className ?? "h-3.5 w-3.5 accent-primary"}
      />
    );
  }

  // Keep showing current rows while soft-refreshing — never flash a skeleton over real data.
  if (loading && items.length === 0) {
    return (
      <div className="p-3">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="p-6">
        <EmptyState
          title={t("crm.empty.leads")}
          description={t("crm.empty.leadsDesc")}
          actionLabel={
            hasActiveFilters
              ? t("crm.actions.clearFilters")
              : onAddLead
                ? t("crm.actions.addLead")
                : undefined
          }
          onAction={
            hasActiveFilters ? onClearFilters : onAddLead ? onAddLead : undefined
          }
        />
      </div>
    );
  }

  return (
    <>
      <div className="flex items-center gap-2.5 border-b border-border/50 px-3 py-2.5 lg:hidden">
        <SelectAllCheckbox className="h-4 w-4 accent-primary" />
        <button
          type="button"
          className="min-w-0 flex-1 touch-manipulation text-start text-[13px] font-medium text-foreground"
          onClick={onToggleAll}
        >
          {allSelected
            ? t("crm.actions.deselectAll")
            : t("crm.actions.selectAll")}
        </button>
        {selected.size > 0 ? (
          <span className="shrink-0 rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
            {t("crm.actions.selected", { count: String(selected.size) })}
          </span>
        ) : null}
      </div>

      <ul className="grid gap-2.5 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">
        {items.map((lead) => {
          const stage = stageMap.get(lead.stageId);
          const ownerLabel = lead.ownerEmployeeId
            ? (employeeMap.get(lead.ownerEmployeeId) ??
              t("crm.leads.unassigned"))
            : t("crm.leads.unassigned");
          return (
            <li key={lead.id} className="min-w-0">
              <article
                className={cn(
                  "flex min-w-0 cursor-pointer gap-2.5 rounded-2xl border border-border/60 bg-card px-3 py-3.5",
                  "shadow-[0_1px_0_rgba(255,255,255,0.04)_inset] transition-[background-color,border-color,transform]",
                  "touch-manipulation active:scale-[0.995] active:bg-muted/35",
                  selected.has(lead.id) && "border-primary/35 bg-primary/[0.04]"
                )}
                onClick={() => onRowClick(lead)}
              >
                <div
                  className="flex min-h-11 min-w-10 shrink-0 items-start justify-center pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(lead.id)}
                    onChange={() => onToggleOne(lead.id)}
                    aria-label={lead.name.trim() || lead.phone}
                    className="mt-1 h-5 w-5 accent-primary"
                  />
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[15px] font-semibold leading-snug tracking-tight">
                        <BidiText text={lead.name.trim() || lead.phone} />
                      </p>
                      {lead.companyName ? (
                        <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
                          <BidiText text={lead.companyName} />
                        </p>
                      ) : null}
                      <div
                        className="mt-1.5 min-w-0 max-w-full overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <CrmLeadContactList
                          lead={lead}
                          compact
                          className="text-[13px]"
                        />
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className="max-w-[7rem] shrink-0 truncate rounded-full border-border/70 px-2.5 py-1 text-[10px] font-semibold"
                      style={
                        stage?.color
                          ? {
                              borderColor: `${stage.color}55`,
                              color: stage.color,
                            }
                          : undefined
                      }
                    >
                      {stage?.name ?? "—"}
                    </Badge>
                  </div>
                  {lossReasonLabel(lead) ? (
                    <p className="mt-1.5 truncate text-[11px] font-medium text-destructive">
                      {lossReasonLabel(lead)}
                    </p>
                  ) : null}

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex max-w-full truncate rounded-lg bg-muted/55 px-2 py-1 text-[11px] text-muted-foreground">
                      {t(`crm.source.${lead.source}`)}
                    </span>
                    <span className="inline-flex max-w-[9rem] truncate rounded-lg bg-muted/55 px-2 py-1 text-[11px] text-muted-foreground">
                      {ownerLabel}
                    </span>
                    {lead.nextFollowUpAt ? (
                      <LtrNum className="inline-flex rounded-lg bg-amber-500/10 px-2 py-1 text-[11px] font-medium tabular-nums text-amber-700 dark:text-amber-300">
                        {formatMaybeDate(lead.nextFollowUpAt)}
                      </LtrNum>
                    ) : null}
                  </div>

                  {(lead.request || lead.budget) ? (
                    <div className="mt-2.5 flex min-w-0 items-start gap-2 rounded-xl bg-muted/40 px-2.5 py-2">
                      {lead.budget ? (
                        <LtrNum className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-primary">
                          {budgetPreview(lead.budget) || "—"}
                        </LtrNum>
                      ) : null}
                      {lead.request ? (
                        <p className="min-w-0 flex-1 line-clamp-2 text-[12px] leading-snug text-muted-foreground">
                          <BidiText text={requestPreview(lead.request)} />
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  <div
                    className="mt-3 flex items-center justify-between gap-2 border-t border-border/40 pt-2.5"
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => e.stopPropagation()}
                  >
                    <span
                      className={cn(
                        "truncate text-[11px] font-semibold",
                        lead.deletedAt
                          ? "text-rose-600 dark:text-rose-400"
                          : lead.status === "active"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-muted-foreground"
                      )}
                    >
                      {lead.deletedAt
                        ? t("crm.status.deleted")
                        : t(`crm.status.${lead.status}`)}
                    </span>
                    <CrmLeadRowActions
                      lead={lead}
                      onViewHistory={openHistory}
                      onAddAction={onAddAction}
                      density="comfortable"
                    />
                  </div>
                </div>
              </article>
            </li>
          );
        })}
      </ul>

      <div className="hidden min-w-0 overflow-hidden lg:block">
      <DataTable className="table-fixed min-w-0 sm:min-w-0 md:min-w-0 lg:min-w-0">
        <DataTableHeader>
          <DataTableHeaderRow>
            <DataTableHead className={col.check}>
              <SelectAllCheckbox />
            </DataTableHead>
            <DataTableHead className={col.lead}>{t("crm.leads.colLead")}</DataTableHead>
            <DataTableHead className={cn(col.phone, "whitespace-nowrap")}>
              {t("crm.leads.colPhone")}
            </DataTableHead>
            <DataTableHead className={col.request}>{t("crm.leads.colRequest")}</DataTableHead>
            <DataTableHead className={col.budget}>{t("crm.leads.colBudget")}</DataTableHead>
            <DataTableHead className={col.source}>{t("crm.leads.colSource")}</DataTableHead>
            <DataTableHead className={col.sales}>{t("crm.leads.colSales")}</DataTableHead>
            <DataTableHead className={col.stage}>{t("crm.leads.colStage")}</DataTableHead>
            <DataTableHead className={col.activity}>{t("crm.leads.colLastActivity")}</DataTableHead>
            <DataTableHead className={col.follow}>{t("crm.leads.colNextFollowUp")}</DataTableHead>
            <DataTableHead className={col.status}>{t("crm.leads.colStatus")}</DataTableHead>
            <DataTableHead className={cn(col.actions, "text-end")}>
              {t("crm.leads.colActions")}
            </DataTableHead>
          </DataTableHeaderRow>
        </DataTableHeader>
        <DataTableBody>
          {items.map((lead) => {
            const stage = stageMap.get(lead.stageId);
            const subStage = (stage?.subStages ?? []).find(
              (s) => s.id === lead.subStageId
            );
            return (
              <DataTableRow
                key={lead.id}
                className="cursor-pointer"
                onClick={() => onRowClick(lead)}
              >
                <DataTableCell
                  className={col.check}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    checked={selected.has(lead.id)}
                    onChange={() => onToggleOne(lead.id)}
                    onClick={(e) => e.stopPropagation()}
                    aria-label={lead.name.trim() || lead.phone}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                </DataTableCell>
                <DataTableCell className={cn(col.lead, "overflow-hidden")}>
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-semibold">
                      <BidiText
                        className="block truncate"
                        text={lead.name.trim() || lead.phone}
                      />
                    </p>
                    {lead.companyName ? (
                      <p className="truncate text-[11px] text-muted-foreground">
                        <BidiText className="block truncate" text={lead.companyName} />
                      </p>
                    ) : null}
                  </div>
                </DataTableCell>
                <DataTableCell
                  className={cn(col.phone, "overflow-hidden")}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <CrmLeadContactList
                    lead={lead}
                    compact
                    className="max-w-full"
                  />
                </DataTableCell>
                <DataTableCell className={cn(col.request, "overflow-hidden")}>
                  {lead.request ? (
                    <span className="block min-w-0" title={lead.request}>
                      <BidiText
                        className="block truncate text-[12px] leading-snug text-muted-foreground"
                        text={requestPreview(lead.request)}
                      />
                    </span>
                  ) : (
                    <span className="text-[12px] text-muted-foreground/50">—</span>
                  )}
                </DataTableCell>
                <DataTableCell className={cn(col.budget, "overflow-hidden")}>
                  {lead.budget ? (
                    <LtrNum
                      className="inline-flex rounded-md bg-primary/10 px-1.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums tracking-tight text-primary"
                      title={lead.budget}
                    >
                      {budgetPreview(lead.budget) || "—"}
                    </LtrNum>
                  ) : (
                    <span className="text-[12px] text-muted-foreground/50">—</span>
                  )}
                </DataTableCell>
                <DataTableCell className={cn(col.source, "overflow-hidden text-[12px]")}>
                  <span className="block truncate" title={t(`crm.source.${lead.source}`)}>
                    {t(`crm.source.${lead.source}`)}
                  </span>
                </DataTableCell>
                <DataTableCell className={cn(col.sales, "overflow-hidden text-[12px]")}>
                  <span className="block truncate">
                    {lead.ownerEmployeeId
                      ? (employeeMap.get(lead.ownerEmployeeId) ??
                        t("crm.leads.unassigned"))
                      : t("crm.leads.unassigned")}
                  </span>
                </DataTableCell>
                <DataTableCell className={cn(col.stage, "overflow-hidden")}>
                  <div className="min-w-0">
                    <Badge
                      variant="outline"
                      className="block max-w-full truncate border-border/70 font-normal"
                      style={
                        stage?.color
                          ? {
                              borderColor: `${stage.color}55`,
                              color: stage.color,
                            }
                          : undefined
                      }
                    >
                      {stage?.name ?? "—"}
                    </Badge>
                    {subStage ? (
                      <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                        {subStage.name}
                      </p>
                    ) : null}
                    {lossReasonLabel(lead) ? (
                      <p className="mt-0.5 max-w-full truncate text-[11px] font-medium text-destructive">
                        {lossReasonLabel(lead)}
                      </p>
                    ) : null}
                  </div>
                </DataTableCell>
                <DataTableCell className={cn(col.activity, "overflow-hidden text-[12px] text-muted-foreground")}>
                  <LtrNum className="block truncate">{formatMaybeDate(lead.lastActivityAt)}</LtrNum>
                </DataTableCell>
                <DataTableCell className={cn(col.follow, "overflow-hidden text-[12px] text-muted-foreground")}>
                  <LtrNum className="block truncate">{formatMaybeDate(lead.nextFollowUpAt)}</LtrNum>
                </DataTableCell>
                <DataTableCell className={cn(col.status, "overflow-hidden")}>
                  <span className={cn("block truncate text-[12px]", lead.deletedAt && "font-medium text-rose-600 dark:text-rose-400")}>
                    {lead.deletedAt
                      ? t("crm.status.deleted")
                      : t(`crm.status.${lead.status}`)}
                  </span>
                </DataTableCell>
                <DataTableCell
                  className={cn(col.actions, "text-end")}
                  onClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <CrmLeadRowActions
                    lead={lead}
                    onViewHistory={openHistory}
                    onAddAction={onAddAction}
                  />
                </DataTableCell>
              </DataTableRow>
            );
          })}
        </DataTableBody>
      </DataTable>
      </div>

      {page.totalPages > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 px-3 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:pb-3">
          <p className="text-[12px] text-muted-foreground">
            {t("crm.leads.pageOf", {
              page: String(page.page),
              total: String(page.totalPages),
            })}
          </p>
          <div className="flex gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 touch-manipulation rounded-xl px-3 sm:min-h-8 sm:rounded-lg"
              disabled={page.page <= 1}
              onClick={() =>
                onFiltersChange((prev) => ({ ...prev, page: page.page - 1 }))
              }
            >
              <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              {t("crm.leads.prev")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="min-h-11 touch-manipulation rounded-xl px-3 sm:min-h-8 sm:rounded-lg"
              disabled={page.page >= page.totalPages}
              onClick={() =>
                onFiltersChange((prev) => ({ ...prev, page: page.page + 1 }))
              }
            >
              {t("crm.leads.next")}
              <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" />
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
