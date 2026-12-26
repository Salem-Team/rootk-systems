import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import {
  CrmActivityType,
  CrmNextAction,
  CrmStageCategory,
  NotificationAudience,
  type Prisma,
} from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { writeActivity } from "../common/activity-writer";
import {
  collectMentionedUserIds,
  formatUserMentionName,
  mentionMetadata,
} from "../lib/mentions";
import { NotificationsService } from "../notifications/notifications.service";
import { isAdminRole } from "../common/roles";
import { assertCap, type Actor } from "./crm-access";
import {
  clampPage,
  clampPageSize,
  DEFAULT_ACTIVITIES_PAGE_SIZE,
  DEFAULT_FEEDBACK_PAGE_SIZE,
} from "./crm-defaults";
import { ACTIVITY_TYPES, asEnum, asOptionalDate, NEXT_ACTIONS } from "./crm-input";
import { mapLeadActivity, mapLeadFeedback } from "./crm-mappers";
import { clearFollowUpReminderMeta } from "./crm-follow-up-meta";
import { CrmSharedService } from "./crm-shared.service";

@Injectable()
export class CrmActivitiesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shared: CrmSharedService,
    private readonly notifications: NotificationsService
  ) {}

  async addActivity(
    companyId: string,
    actor: Actor,
    leadId: string,
    body: Record<string, unknown>
  ) {
    const lead = await this.shared.requireLead(companyId, actor, leadId);
    await this.shared.assertCanEditLead(companyId, actor, lead);

    const title = String(body.title ?? "").trim();
    if (!title) throw new BadRequestException("title is required");
    const type = asEnum<CrmActivityType>(
      body.type,
      ACTIVITY_TYPES,
      "type",
      CrmActivityType.note
    );
    const occurredAt = asOptionalDate(body.occurredAt);

    const row = await this.shared.writeLeadActivity(companyId, {
      leadId,
      type,
      title,
      description: String(body.description ?? ""),
      actorEmployeeId: actor.employeeId,
      actorId: actor.userId,
      occurredAt: occurredAt ?? new Date(),
    });

    await this.shared.writeHistory(companyId, {
      leadId,
      action: "activity_added",
      actorId: actor.userId,
      actorName: await this.shared.actorName(actor),
      note: title,
      newValue: type,
    });
    await writeActivity(this.prisma, {
      companyId,
      type: "crm_activity_added",
      title: "CRM activity added",
      description: `${lead.name}: ${title}`,
      employeeId: lead.ownerEmployeeId ?? undefined,
      actorId: actor.userId,
    });

    return mapLeadActivity(row);
  }

  async logQuotationExport(
    companyId: string,
    actor: Actor,
    leadId: string,
    body: Record<string, unknown>
  ) {
    const lead = await this.shared.requireLead(companyId, actor, leadId);
    await this.shared.assertCanEditLead(companyId, actor, lead);
    const reference = String(body.reference ?? "").trim().slice(0, 40);
    const actorName = await this.shared.actorName(actor);
    const title = "تصدير كوتشين PDF";
    const description = reference ? `رقم الملف ${reference}` : "تم تصدير الكوتشين PDF";

    await this.shared.writeLeadActivity(companyId, {
      leadId,
      type: CrmActivityType.other,
      title,
      description,
      actorEmployeeId: actor.employeeId,
      actorId: actor.userId,
    });
    await this.shared.writeHistory(companyId, {
      leadId,
      action: "activity_added",
      actorId: actor.userId,
      actorName,
      note: title,
      newValue: reference || "quotation_pdf",
    });
    await writeActivity(this.prisma, {
      companyId,
      type: "crm_quotation_exported",
      title,
      description: reference
        ? `${actorName} · ${lead.name} · ${reference}`
        : `${actorName} · ${lead.name}`,
      employeeId: actor.employeeId || lead.ownerEmployeeId || undefined,
      actorId: actor.userId,
    });
    return { ok: true };
  }

  async getTimeline(companyId: string, actor: Actor, leadId: string) {
    await this.shared.requireLead(companyId, actor, leadId, {
      includeDeleted: true,
    });
    const [activities] = await Promise.all([
      this.prisma.crmLeadActivity.findMany({
        where: { companyId, leadId, deletedAt: null },
        orderBy: { occurredAt: "desc" },
      }),
      this.prisma.crmLeadFeedback.findMany({
        where: { companyId, leadId, deletedAt: null },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.crmLeadHistoryEvent.findMany({
        where: { companyId, leadId, deletedAt: null },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // Flat activity list — matches frontend timeline expectation.
    const names = await this.namesByEmployeeId(
      companyId,
      activities.map((row) => ({
        employeeId: row.actorEmployeeId,
        userId: row.createdBy,
      }))
    );
    return activities.map((row) => ({
      ...mapLeadActivity(row),
      actorName: this.actorLabel(row.actorEmployeeId, row.createdBy, names),
    }));
  }

  async addFeedback(
    companyId: string,
    actor: Actor,
    leadId: string,
    body: Record<string, unknown>
  ) {
    const lead = await this.shared.requireLead(companyId, actor, leadId);
    await this.shared.assertCanEditLead(companyId, actor, lead);
    await this.shared.ensureDefaultFeedbackTypes(companyId);

    let feedbackTypeId = String(body.feedbackTypeId ?? "").trim();
    let ft = feedbackTypeId
      ? await this.prisma.crmFeedbackType.findFirst({
          where: { id: feedbackTypeId, companyId, deletedAt: null },
        })
      : null;
    if (!ft) {
      // Simplified feedback UI no longer requires a type — pick a default.
      ft =
        (await this.prisma.crmFeedbackType.findFirst({
          where: {
            companyId,
            deletedAt: null,
            active: true,
            name: { equals: "Other", mode: "insensitive" },
          },
          orderBy: { sortOrder: "asc" },
        })) ??
        (await this.prisma.crmFeedbackType.findFirst({
          where: { companyId, deletedAt: null, active: true },
          orderBy: { sortOrder: "asc" },
        }));
      if (!ft) throw new NotFoundException("Feedback type not found");
      feedbackTypeId = ft.id;
    }

    const callAnswered =
      body.callAnswered === undefined
        ? true
        : body.callAnswered === true || body.callAnswered === "true";
    const nextAction = asEnum<CrmNextAction>(
      body.nextAction,
      NEXT_ACTIONS,
      "nextAction",
      CrmNextAction.call
    );
    const nextFollowUpAt = asOptionalDate(body.nextFollowUpAt);
    const stageId =
      typeof body.stageId === "string" && body.stageId.trim()
        ? body.stageId.trim()
        : null;
    const tags = Array.isArray(body.tags)
      ? body.tags.map((v) => String(v).trim()).filter(Boolean)
      : undefined;

    let meetingMode: import("@prisma/client").CrmMeetingMode | null = null;
    let meetingLocation: import("@prisma/client").CrmMeetingLocation | null =
      null;
    if (nextAction === CrmNextAction.meeting) {
      const mode =
        body.meetingMode === "online" || body.meetingMode === "offline"
          ? body.meetingMode
          : null;
      meetingMode = mode;
      if (mode === "offline") {
        meetingLocation =
          body.meetingLocation === "our_company" ||
          body.meetingLocation === "client_company"
            ? body.meetingLocation
            : null;
      }
    }

    if (stageId) {
      const stage = await this.prisma.crmStage.findFirst({
        where: { id: stageId, companyId, deletedAt: null },
      });
      if (!stage) throw new BadRequestException("Invalid stageId");
    }

    // Prefer a real Employee.id so Active/Inactive call metrics attribute correctly.
    let recordedByEmployeeId: string | undefined =
      actor.employeeId ?? lead.ownerEmployeeId ?? undefined;
    if (recordedByEmployeeId) {
      const recorder = await this.prisma.employee.findFirst({
        where: { id: recordedByEmployeeId, companyId, deletedAt: null },
        select: { id: true },
      });
      if (!recorder) {
        recordedByEmployeeId = lead.ownerEmployeeId ?? undefined;
      }
    }

    const mentionUsers = await this.resolveMentionUsers(
      companyId,
      actor.userId,
      collectMentionedUserIds(body)
    );

    const row = await this.prisma.crmLeadFeedback.create({
      data: {
        companyId,
        leadId,
        feedbackTypeId,
        customerFeedback: String(body.customerFeedback ?? ""),
        callAnswered,
        nextAction,
        nextFollowUpAt: nextFollowUpAt === undefined ? null : nextFollowUpAt,
        meetingMode,
        meetingLocation,
        notes: String(body.notes ?? ""),
        recordedByEmployeeId: recordedByEmployeeId ?? null,
        createdBy: actor.userId,
        updatedBy: actor.userId,
        ...(mentionUsers.length > 0
          ? {
              metadata: mentionMetadata(
                mentionUsers
              ) as unknown as Prisma.InputJsonValue,
            }
          : {}),
      },
    });

    const leadPatch: Prisma.CrmLeadUpdateInput = {
      nextAction,
      lastActivityAt: new Date(),
      updatedBy: actor.userId,
      version: { increment: 1 },
    };
    if (nextFollowUpAt !== undefined) {
      leadPatch.nextFollowUpAt = nextFollowUpAt;
      leadPatch.metadata = clearFollowUpReminderMeta(lead.metadata);
    }
    if (tags) leadPatch.tags = tags;
    const resolvedLossReasonId = ft.isLossReason
      ? feedbackTypeId
      : lead.lossReasonTypeId;
    // Without a chosen type `ft` is the "Other" fallback, which is not a loss reason.
    if (ft.isLossReason && body.feedbackTypeId) {
      const stage = await this.prisma.crmStage.findFirst({
        where: { id: stageId ?? lead.stageId, companyId, deletedAt: null },
        select: { category: true },
      });
      if (stage?.category === CrmStageCategory.lost) {
        leadPatch.lossReasonTypeId = feedbackTypeId;
      }
    }
    if (stageId && stageId !== lead.stageId) {
      const stagePatch: {
        stageId?: string;
        status?: import("@prisma/client").CrmLeadStatus;
        convertedAt?: Date | null;
        lossReasonTypeId?: string | null;
      } = { stageId };
      await this.shared.applyStageSideEffects(
        companyId,
        stageId,
        resolvedLossReasonId,
        stagePatch
      );
      leadPatch.stage = { connect: { id: stageId } };
      if (stagePatch.status) leadPatch.status = stagePatch.status;
      if (stagePatch.convertedAt !== undefined) {
        leadPatch.convertedAt = stagePatch.convertedAt;
      }
      if (stagePatch.lossReasonTypeId !== undefined) {
        leadPatch.lossReasonTypeId = stagePatch.lossReasonTypeId;
      }
    }
    await this.prisma.crmLead.update({ where: { id: leadId }, data: leadPatch });

    const callLabel = callAnswered ? "answered" : "no_answer";
    await this.shared.writeLeadActivity(companyId, {
      leadId,
      type: CrmActivityType.feedback,
      title: `Feedback: ${callLabel}`,
      description: String(body.customerFeedback ?? ""),
      actorEmployeeId: actor.employeeId,
      actorId: actor.userId,
    });
    await this.shared.writeHistory(companyId, {
      leadId,
      action: "feedback_added",
      actorId: actor.userId,
      actorName: await this.shared.actorName(actor),
      note: callLabel,
      newValue: stageId ?? feedbackTypeId,
    });
    await writeActivity(this.prisma, {
      companyId,
      type: "crm_feedback_added",
      title: "CRM feedback recorded",
      description: `${lead.name}: ${callLabel}`,
      employeeId: lead.ownerEmployeeId ?? undefined,
      actorId: actor.userId,
    });
    await this.notifyFeedbackMentions({
      companyId,
      actor,
      leadId,
      leadName: lead.name,
      feedbackId: row.id,
      mentionUsers,
    });

    return mapLeadFeedback(row);
  }

  async listRecentActivities(
    companyId: string,
    actor: Actor,
    page = 1,
    pageSize = DEFAULT_ACTIVITIES_PAGE_SIZE
  ) {
    assertCap(actor, "view");
    const safePage = clampPage(page);
    const safeSize = clampPageSize(pageSize, DEFAULT_ACTIVITIES_PAGE_SIZE);

    const ownerIds = await this.shared.resolveOwnerIds(companyId, actor);

    // Append-only feed: keep activities even when the lead was soft-deleted.
    const where: Prisma.CrmLeadActivityWhereInput = {
      companyId,
      deletedAt: null,
      lead: {
        ...this.shared.visibleLeadFilter(actor, ownerIds),
      },
    };

    const [total, rows] = await Promise.all([
      this.prisma.crmLeadActivity.count({ where }),
      this.prisma.crmLeadActivity.findMany({
        where,
        include: { lead: { select: { id: true, name: true } } },
        orderBy: { occurredAt: "desc" },
        skip: (safePage - 1) * safeSize,
        take: safeSize,
      }),
    ]);

    return {
      items: rows.map((row) => ({
        ...mapLeadActivity(row),
        leadName: row.lead?.name ?? undefined,
      })),
      total,
      page: safePage,
      pageSize: safeSize,
      totalPages: Math.max(1, Math.ceil(total / safeSize) || 1),
    };
  }

  async listFeedback(
    companyId: string,
    actor: Actor,
    query: Record<string, string | undefined>
  ) {
    assertCap(actor, "view");
    const page = clampPage(Number(query.page) || 1);
    const pageSize = clampPageSize(
      Number(query.pageSize),
      DEFAULT_FEEDBACK_PAGE_SIZE
    );

    const ownerIds = await this.shared.resolveOwnerIds(companyId, actor);
    const includeDeletedLead =
      Boolean(query.leadId) && isAdminRole(actor.role);

    const where: Prisma.CrmLeadFeedbackWhereInput = {
      companyId,
      deletedAt: null,
      ...(query.feedbackTypeId ? { feedbackTypeId: query.feedbackTypeId } : {}),
      ...(query.leadId ? { leadId: query.leadId } : {}),
      lead: {
        ...(includeDeletedLead ? {} : { deletedAt: null }),
        ...this.shared.visibleLeadFilter(actor, ownerIds),
        ...this.shared.extraOwnerFilter(ownerIds, query.ownerEmployeeId),
      },
    };

    const rows = await this.prisma.crmLeadFeedback.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    });

    const names = await this.namesByEmployeeId(
      companyId,
      rows.map((row) => ({
        employeeId: row.recordedByEmployeeId,
        userId: row.createdBy,
      }))
    );
    return rows.map((row) => ({
      ...mapLeadFeedback(row),
      recordedByName: this.actorLabel(
        row.recordedByEmployeeId,
        row.createdBy,
        names
      ),
    }));
  }

  private actorLabel(
    employeeId: string | null | undefined,
    userId: string | null | undefined,
    names: { employees: Map<string, string>; users: Map<string, string> }
  ) {
    const employeeName = employeeId ? names.employees.get(employeeId) : "";
    if (employeeName) return employeeName;
    const userName = userId ? names.users.get(userId) : "";
    return userName || "";
  }

  private async namesByEmployeeId(
    companyId: string,
    rows: { employeeId?: string | null; userId?: string | null }[]
  ) {
    const employeeIds = [
      ...new Set(
        rows
          .map((row) => row.employeeId?.trim())
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const userIds = [
      ...new Set(
        rows
          .map((row) => row.userId?.trim())
          .filter((id): id is string => Boolean(id))
      ),
    ];
    const [employees, users] = await Promise.all([
      employeeIds.length
        ? this.prisma.employee.findMany({
            where: { companyId, id: { in: employeeIds } },
            select: { id: true, name: true },
          })
        : [],
      userIds.length
        ? this.prisma.user.findMany({
            where: { companyId, id: { in: userIds }, deletedAt: null },
            select: {
              id: true,
              employeeId: true,
              displayName: true,
              firstName: true,
              lastName: true,
            },
          })
        : [],
    ]);
    const employeeNames = new Map(employees.map((row) => [row.id, row.name]));
    const missingEmployeeIds = users
      .map((user) => user.employeeId?.trim() || "")
      .filter((id) => id.length > 0 && !employeeNames.has(id));
    if (missingEmployeeIds.length) {
      const extra = await this.prisma.employee.findMany({
        where: { companyId, id: { in: missingEmployeeIds } },
        select: { id: true, name: true },
      });
      for (const row of extra) employeeNames.set(row.id, row.name);
    }
    const userNames = new Map<string, string>();
    for (const user of users) {
      const fromEmployee = user.employeeId
        ? employeeNames.get(user.employeeId)
        : "";
      const fromAccount =
        [user.firstName, user.lastName].filter(Boolean).join(" ").trim() ||
        user.displayName?.trim() ||
        "";
      userNames.set(user.id, fromEmployee || fromAccount);
    }
    return { employees: employeeNames, users: userNames };
  }

  private async resolveMentionUsers(
    companyId: string,
    actorId: string,
    ids: string[]
  ) {
    const mentionIds = ids.filter((id) => id !== actorId);
    if (mentionIds.length === 0) return [];
    const users = await this.prisma.user.findMany({
      where: {
        companyId,
        id: { in: mentionIds },
        deletedAt: null,
        isActive: true,
      },
      select: {
        id: true,
        displayName: true,
        firstName: true,
        lastName: true,
        email: true,
      },
    });
    return users.map((user) => ({
      id: user.id,
      name: formatUserMentionName(user) || user.email,
    }));
  }

  private async notifyFeedbackMentions(opts: {
    companyId: string;
    actor: Actor;
    leadId: string;
    leadName: string;
    feedbackId: string;
    mentionUsers: { id: string; name: string }[];
  }) {
    if (opts.mentionUsers.length === 0) return;
    try {
      const actorName = await this.shared.actorName(opts.actor);
      await this.notifications.notifyDomain({
        companyId: opts.companyId,
        actorId: opts.actor.userId,
        category: "mention",
        priority: "high",
        audience: NotificationAudience.all,
        titleKey: "notifications.crmFeedbackMentionTitle",
        bodyKey: "notifications.crmFeedbackMentionBody",
        vars: { actor: actorName, lead: opts.leadName },
        href: `/crm?lead=${opts.leadId}`,
        entityType: "crm_feedback",
        entityId: opts.feedbackId,
        recipientIds: opts.mentionUsers.map((user) => user.id),
      });
    } catch {
      // Mentions should never block saving feedback.
    }
  }
}
