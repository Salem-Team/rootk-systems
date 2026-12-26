import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { CrmLeadStatus, CrmStageCategory, type Prisma } from "@prisma/client";
import { isAdminRole } from "../common/roles";
import { PrismaService } from "../prisma/prisma.service";
import { assertCap, canInspectOtherOwners, canViewOthersLeads, hideLostLeads, ownerIdAllowed, type Actor } from "./crm-access";
import {
  buildPipelineBreakdown,
  buildSalesPerformance,
  countBy,
  countClientsInTotal,
  resolveDateBounds,
  round1,
} from "./crm-analytics";
import { PERFORMANCE_PROFILE_RECENT_LIMIT } from "./crm-defaults";
import {
  mapLeadActivity,
  mapLeadFeedback,
  mapSalesProfileLead,
} from "./crm-mappers";
import { CrmSharedService } from "./crm-shared.service";

@Injectable()
export class CrmPerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shared: CrmSharedService
  ) {}

  async performance(
    companyId: string,
    actor: Actor,
    query: Record<string, string | undefined>
  ) {
    const scopeOwnerIds = await this.shared.resolveOwnerIds(companyId, actor);
    if (!canInspectOtherOwners(actor)) {
      assertCap(actor, "view_dashboard");
    } else if (canViewOthersLeads(actor)) {
      assertCap(actor, "view_performance");
    } else {
      assertCap(actor, "view_dashboard");
    }

    await this.shared.ensureDefaultStages(companyId);
    const stages = await this.prisma.crmStage.findMany({
      where: { companyId, deletedAt: null },
    });
    const { from, to } = resolveDateBounds(query);
    const hourFilter =
      query.hour !== undefined && query.hour !== ""
        ? Number(query.hour)
        : undefined;

    const where: Prisma.CrmLeadWhereInput = {
      companyId,
      deletedAt: null,
      recordType: "lead",
      ...this.shared.scopeOwnerFilter(actor, scopeOwnerIds),
      ...this.shared.extraOwnerFilter(scopeOwnerIds, query.ownerEmployeeId),
    };
    const [leads, feedback] = await Promise.all([
      this.prisma.crmLead.findMany({ where }),
      this.prisma.crmLeadFeedback.findMany({
        where: {
          companyId,
          deletedAt: null,
          ...(from ? { createdAt: { gte: from, lte: to } } : {}),
          lead: {
            deletedAt: null,
            recordType: "lead",
            ...this.shared.scopeOwnerFilter(actor, scopeOwnerIds),
            ...this.shared.extraOwnerFilter(scopeOwnerIds, query.ownerEmployeeId),
          },
        },
        select: {
          leadId: true,
          recordedByEmployeeId: true,
          callAnswered: true,
          meetingMode: true,
          meetingLocation: true,
          createdAt: true,
        },
      }),
    ]);

    const periodFeedback =
      hourFilter !== undefined && !Number.isNaN(hourFilter)
        ? feedback.filter((f) => f.createdAt.getHours() === hourFilter)
        : feedback;

    const ownerIds = [
      ...new Set(
        leads.map((l) => l.ownerEmployeeId).filter((v): v is string => Boolean(v))
      ),
    ];
    const employees = ownerIds.length
      ? await this.prisma.employee.findMany({
          where: { companyId, id: { in: ownerIds }, deletedAt: null },
          select: { id: true, name: true },
        })
      : [];

    // Flat array — matches frontend `CrmSalesPerformanceRow[]`.
    // Interaction day/hour breakdown is available via dashboard/reports.
    return buildSalesPerformance(leads, stages, employees, periodFeedback);
  }

  async performanceProfile(companyId: string, actor: Actor, employeeId: string) {
    const ownerIds = await this.shared.resolveOwnerIds(companyId, actor);
    if (!ownerIdAllowed(ownerIds, employeeId)) {
      throw new ForbiddenException("You can only view performance in your team scope");
    }
    if (canViewOthersLeads(actor)) assertCap(actor, "view_performance");
    else assertCap(actor, "view_dashboard");

    await this.shared.ensureDefaultStages(companyId);
    const employee = await this.prisma.employee.findFirst({
      where: { id: employeeId, companyId, deletedAt: null },
    });
    if (!employee) throw new NotFoundException("Employee not found");

    const [leads, stages, activities, feedback] = await Promise.all([
      this.prisma.crmLead.findMany({
        where: {
          companyId,
          deletedAt: null,
          recordType: "lead",
          ownerEmployeeId: employeeId,
        },
      }),
      this.prisma.crmStage.findMany({
        where: { companyId, deletedAt: null },
        orderBy: { sortOrder: "asc" },
      }),
      this.prisma.crmLeadActivity.findMany({
        where: {
          companyId,
          deletedAt: null,
          lead: {
            ownerEmployeeId: employeeId,
            deletedAt: null,
            recordType: "lead",
            ...hideLostLeads(actor),
          },
        },
        orderBy: { occurredAt: "desc" },
        take: PERFORMANCE_PROFILE_RECENT_LIMIT,
      }),
      this.prisma.crmLeadFeedback.findMany({
        where: {
          companyId,
          deletedAt: null,
          lead: {
            ownerEmployeeId: employeeId,
            deletedAt: null,
            recordType: "lead",
            ...hideLostLeads(actor),
          },
        },
        orderBy: { createdAt: "desc" },
        take: PERFORMANCE_PROFILE_RECENT_LIMIT,
      }),
    ]);

    const stageById = new Map(stages.map((s) => [s.id, s]));
    const profileLeads = leads.map((lead) =>
      mapSalesProfileLead(lead, stageById.get(lead.stageId) ?? null)
    );
    const won = leads.filter(
      (l) => stageById.get(l.stageId)?.category === CrmStageCategory.won
    ).length;
    const lost = leads.filter(
      (l) => stageById.get(l.stageId)?.category === CrmStageCategory.lost
    ).length;
    const activeLeads = leads.filter(
      (l) => l.status === CrmLeadStatus.active
    ).length;
    const decided = won + lost;
    const pendingFollowUps = leads.filter(
      (l) => l.status === CrmLeadStatus.active && l.nextFollowUpAt != null
    ).length;

    const countsByStage = countBy(leads, (l) => l.stageId);
    const total = Math.max(1, leads.length);
    const pipeline = buildPipelineBreakdown(stages, countsByStage, total);

    return {
      employeeId,
      employeeName: employee.name,
      overview: {
        totalLeads: countClientsInTotal(leads, stageById),
        activeLeads,
        won,
        lost,
        conversionRate: decided > 0 ? round1(won / decided) : 0,
        pendingFollowUps,
      },
      pipeline,
      leads: isAdminRole(actor.role)
        ? profileLeads
        : profileLeads.filter((lead) => lead.stageCategory !== "lost"),
      recentActivities: activities.map(mapLeadActivity),
      feedback: feedback.map(mapLeadFeedback),
    };
  }
}
