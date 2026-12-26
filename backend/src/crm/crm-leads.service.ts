import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { CrmLeadStatus, CrmStageCategory } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { writeActivity } from "../common/activity-writer";
import { isAdminRole } from "../common/roles";
import {
  canonicalContactKeys,
  extraContactsFromMetadata,
} from "../lib/lead-contacts";
import { assertCap, type Actor } from "./crm-access";
import {
  clampPage,
  clampPageSize,
  DEFAULT_LEADS_PAGE_SIZE,
} from "./crm-defaults";
import { buildLeadWhere } from "./crm-leads-query";
import { assertContactsAvailable } from "./crm-phone";
import { CrmLeadUpdateService } from "./crm-lead-update.service";
import { mapLead } from "./crm-mappers";
import { CrmSharedService } from "./crm-shared.service";

const LEAD_SORT_KEYS = new Set([
  "createdAt",
  "updatedAt",
  "name",
  "nextFollowUpAt",
  "lastActivityAt",
]);

const BULK_ACTIONS = [
  "assign",
  "change_stage",
  "change_status",
  "archive",
  "delete",
];

@Injectable()
export class CrmLeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shared: CrmSharedService,
    private readonly updateService: CrmLeadUpdateService
  ) {}

  async listLeads(
    companyId: string,
    actor: Actor,
    query: Record<string, string | undefined>
  ) {
    assertCap(actor, "view");
    await this.shared.ensureDefaultStages(companyId);

    const page = clampPage(Number(query.page) || 1);
    const pageSize = clampPageSize(
      Number(query.pageSize),
      DEFAULT_LEADS_PAGE_SIZE
    );
    const sort = query.sort ?? "createdAt";
    const order = query.order === "asc" ? "asc" : "desc";
    const sortKey = LEAD_SORT_KEYS.has(sort) ? sort : "createdAt";

    const ownerIds = await this.shared.resolveOwnerIds(companyId, actor);
    const where = buildLeadWhere(this.shared, companyId, actor, query, ownerIds);
    const [total, rows] = await Promise.all([
      this.prisma.crmLead.count({ where }),
      this.prisma.crmLead.findMany({
        where,
        orderBy: { [sortKey]: order },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
    ]);

    return {
      items: rows.map(mapLead),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  /** Accurate stage card totals — not capped by list pageSize. */
  async countLeadsByStage(
    companyId: string,
    actor: Actor,
    query: Record<string, string | undefined>
  ) {
    assertCap(actor, "view");
    await this.shared.ensureDefaultStages(companyId);

    const ownerIds = await this.shared.resolveOwnerIds(companyId, actor);
    const where = buildLeadWhere(
      this.shared,
      companyId,
      actor,
      {
        ...query,
        status: query.status ?? CrmLeadStatus.active,
      },
      ownerIds
    );

    const [total, grouped] = await Promise.all([
      this.prisma.crmLead.count({ where }),
      this.prisma.crmLead.groupBy({
        by: ["stageId"],
        where,
        _count: { _all: true },
      }),
    ]);

    const byStage: Record<string, number> = {};
    for (const row of grouped) {
      byStage[row.stageId] = row._count._all;
    }

    return { total, byStage };
  }

  async getLead(companyId: string, actor: Actor, id: string) {
    const lead = await this.shared.requireLead(companyId, actor, id, {
      includeDeleted: true,
    });
    return mapLead(lead);
  }

  async deleteLead(companyId: string, actor: Actor, id: string) {
    const lead = await this.shared.requireLead(companyId, actor, id);
    const isOwner = lead.ownerEmployeeId === actor.employeeId;
    if (!isOwner) assertCap(actor, "delete");
    // owners may soft-delete without admin delete capability

    await this.prisma.crmLead.update({
      where: { id },
      data: {
        deletedAt: new Date(),
        isArchived: true,
        status: CrmLeadStatus.archived,
        updatedBy: actor.userId,
        version: { increment: 1 },
      },
    });

    await this.shared.writeHistory(companyId, {
      leadId: id,
      action: "lead_deleted",
      actorId: actor.userId,
      actorName: await this.shared.actorName(actor),
      note: `Deleted lead ${lead.name}`,
      previousValue: lead.name,
    });
    await writeActivity(this.prisma, {
      companyId,
      type: "crm_lead_deleted",
      title: "CRM lead deleted",
      description: lead.name,
      employeeId: lead.ownerEmployeeId ?? undefined,
      actorId: actor.userId,
    });

    return { ok: true };
  }

  /**
   * Admin-only: bring a deleted or lost lead back as an active lead.
   * A lost lead (or one whose stage is gone) returns to the first open stage.
   */
  async restoreLead(companyId: string, actor: Actor, id: string) {
    if (!isAdminRole(actor.role)) {
      throw new ForbiddenException("Only an admin can restore leads");
    }
    const lead = await this.shared.requireLead(companyId, actor, id, {
      includeDeleted: true,
    });
    const stage = await this.prisma.crmStage.findFirst({
      where: { id: lead.stageId, companyId, deletedAt: null },
    });
    const keepStage = stage && stage.category !== CrmStageCategory.lost;
    if (!lead.deletedAt && keepStage) {
      throw new BadRequestException("Lead is not deleted or lost");
    }

    if (lead.deletedAt) {
      // The number may have been added again as a new lead since the delete.
      await assertContactsAvailable(
        this.prisma,
        companyId,
        canonicalContactKeys([lead, ...extraContactsFromMetadata(lead.metadata)]),
        {
          excludeLeadId: id,
          visibleOwnerIds: null,
          recordType: lead.recordType === "cold_call" ? "cold_call" : "lead",
        }
      );
    }

    const target = keepStage
      ? stage
      : await this.prisma.crmStage.findFirst({
          where: {
            companyId,
            deletedAt: null,
            active: true,
            category: CrmStageCategory.open,
          },
          orderBy: { sortOrder: "asc" },
        });
    if (!target) throw new BadRequestException("No open stage to restore to");

    const row = await this.prisma.crmLead.update({
      where: { id },
      data: {
        deletedAt: null,
        isArchived: false,
        status: CrmLeadStatus.active,
        ...(keepStage
          ? {}
          : { stageId: target.id, subStageId: null, lossReasonTypeId: null }),
        updatedBy: actor.userId,
        version: { increment: 1 },
      },
    });

    await this.shared.writeHistory(companyId, {
      leadId: id,
      action: "lead_restored",
      actorId: actor.userId,
      actorName: await this.shared.actorName(actor),
      note: `Restored lead ${lead.name}`,
      previousValue: lead.deletedAt ? "deleted" : (stage?.name ?? null),
      newValue: target.name,
    });
    await writeActivity(this.prisma, {
      companyId,
      type: "crm_lead_restored",
      title: "CRM lead restored",
      description: lead.name,
      employeeId: lead.ownerEmployeeId ?? undefined,
      actorId: actor.userId,
    });

    return mapLead(row);
  }

  async bulkLeads(
    companyId: string,
    actor: Actor,
    body: Record<string, unknown>
  ) {
    assertCap(actor, "edit");
    const ids = Array.isArray(body.ids) ? body.ids.map((v) => String(v)) : [];
    const action = String(body.action ?? "");
    const value = body.value;

    if (ids.length === 0) throw new BadRequestException("ids are required");
    if (!BULK_ACTIONS.includes(action)) {
      throw new BadRequestException("Invalid bulk action");
    }
    if (action === "assign") assertCap(actor, "assign");

    const leads = await this.prisma.crmLead.findMany({
      where: {
        companyId,
        deletedAt: null,
        id: { in: ids },
        ...(await this.shared.ownerScope(companyId, actor)),
      },
    });
    if (leads.length === 0) throw new NotFoundException("No leads found");

    let updated = 0;
    for (const lead of leads) {
      await this.applyBulkAction(companyId, actor, lead.id, action, value, body);
      updated += 1;
    }

    return { ok: true, updated };
  }

  private async applyBulkAction(
    companyId: string,
    actor: Actor,
    leadId: string,
    action: string,
    value: unknown,
    body: Record<string, unknown>
  ) {
    if (action === "assign") {
      await this.updateService.updateLead(companyId, actor, leadId, {
        ownerEmployeeId: typeof value === "string" && value ? value : null,
      });
    } else if (action === "change_stage") {
      const details =
        typeof body.lossReasonDetails === "string"
          ? body.lossReasonDetails.trim()
          : "";
      const reasonId =
        typeof body.lossReasonTypeId === "string"
          ? body.lossReasonTypeId
          : undefined;
      let notes: string | undefined;
      if (details) {
        const current = await this.prisma.crmLead.findFirst({
          where: { id: leadId, companyId, deletedAt: null },
          select: { notes: true },
        });
        const reason = reasonId
          ? await this.prisma.crmFeedbackType.findFirst({
              where: { id: reasonId, companyId, deletedAt: null },
              select: { name: true },
            })
          : null;
        const reasonName = reason?.name ?? "Lost";
        const line = `Lost (${reasonName}): ${details}`;
        const base = (current?.notes ?? "").trim();
        notes = base ? `${base}\n${line}` : line;
      }
      await this.updateService.updateLead(companyId, actor, leadId, {
        stageId: String(value ?? ""),
        ...(reasonId ? { lossReasonTypeId: reasonId } : {}),
        ...(notes !== undefined ? { notes } : {}),
      });
    } else if (action === "change_status") {
      await this.updateService.updateLead(companyId, actor, leadId, {
        status: String(value ?? ""),
      });
    } else if (action === "archive") {
      await this.updateService.updateLead(companyId, actor, leadId, {
        status: CrmLeadStatus.archived,
      });
      await this.prisma.crmLead.update({
        where: { id: leadId },
        data: { isArchived: true, updatedBy: actor.userId },
      });
    } else if (action === "delete") {
      await this.deleteLead(companyId, actor, leadId);
    }
  }
}
