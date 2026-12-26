import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  CrmClientRequestKind,
  CrmClientRequestStatus,
  NotificationAudience,
  Prisma,
} from "@prisma/client";
import { auditFields } from "../common/mappers";
import {
  SYSTEM_ADMIN_EMAIL_ALIASES,
  SYSTEM_ADMIN_EMPLOYEE_ID,
  SYSTEM_ADMIN_USER_ID,
  isProtectedAdminAccount,
} from "../common/protected-accounts";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { assertCap, hideLostLeads, type Actor } from "./crm-access";
import { CrmSharedService } from "./crm-shared.service";
import {
  formatDocumentReference,
  parseDocumentReference,
  syncClientDocumentReferences,
} from "./document-reference";
import {
  readTechnicalProposal,
  sanitizeTechnicalProposal,
  type TechnicalProposalDocument,
} from "./technical-proposal";

const KINDS = new Set<string>(Object.values(CrmClientRequestKind));

const requestInclude = {
  lead: { select: { id: true, name: true, phone: true, ownerEmployeeId: true } },
  replies: {
    where: { deletedAt: null },
    orderBy: { createdAt: "asc" as const },
  },
} satisfies Prisma.CrmClientRequestInclude;

type RequestRow = Prisma.CrmClientRequestGetPayload<{
  include: typeof requestInclude;
}>;

function clip(value: unknown, max: number): string {
  return String(value ?? "").trim().slice(0, max);
}

const QUOTATION_PRICE_LABELS = [
  { key: "listed", label: "السعر الحالي" },
  { key: "requested", label: "السعر المطلوب" },
] as const;

function readQuotationPricesFromProposal(
  proposal: TechnicalProposalDocument
): { listed: string; requested: string } {
  const found: Partial<Record<"listed" | "requested", string>> = {};
  for (const section of proposal.sections) {
    for (const bullet of section.bullets) {
      const trimmed = bullet.trim();
      for (const field of QUOTATION_PRICE_LABELS) {
        if (!trimmed.startsWith(field.label) || found[field.key]) continue;
        const value = trimmed
          .slice(field.label.length)
          .replace(/^[:：\-–\s]+/, "")
          .trim();
        found[field.key] = value === "—" ? "" : value;
      }
    }
  }
  return {
    listed: found.listed ?? "",
    requested: found.requested ?? "",
  };
}

function canManageRequests(actor: Actor): boolean {
  return isProtectedAdminAccount({
    userId: actor.userId,
    employeeId: actor.employeeId,
  });
}

function mapReply(row: RequestRow["replies"][number]) {
  return {
    id: row.id,
    requestId: row.requestId,
    body: row.body,
    authorEmployeeId: row.authorEmployeeId ?? "",
    fromManagement: row.fromManagement,
    ...auditFields(row),
  };
}

function proposalMetadata(
  metadata: unknown,
  proposal: ReturnType<typeof sanitizeTechnicalProposal>
): Prisma.InputJsonValue {
  const base =
    metadata && typeof metadata === "object" && !Array.isArray(metadata)
      ? (metadata as Record<string, unknown>)
      : {};
  return { ...base, proposal } as Prisma.InputJsonValue;
}

function proposalForStore(
  proposal: TechnicalProposalDocument,
  stored: string | null | undefined
): TechnicalProposalDocument {
  const serial = parseDocumentReference(stored);
  if (!serial) {
    const { reference: _ignored, ...rest } = proposal;
    return rest;
  }
  return { ...proposal, reference: formatDocumentReference(serial) };
}

function leadsNeedingReference(rows: RequestRow[]): string[] {
  const needs = new Set<string>();
  const seen = new Map<string, string>();
  for (const row of rows) {
    if (
      row.kind !== CrmClientRequestKind.technical_proposal &&
      row.kind !== CrmClientRequestKind.contract
    ) {
      continue;
    }
    const proposal = readTechnicalProposal(row.metadata);
    if (!proposal) continue;
    const reference = proposal.reference ?? "";
    if (!parseDocumentReference(reference)) needs.add(row.leadId);
    const previous = seen.get(row.leadId);
    if (previous && previous !== reference) needs.add(row.leadId);
    if (reference) seen.set(row.leadId, reference);
  }
  return [...needs];
}

function mapRequest(row: RequestRow) {
  return {
    id: row.id,
    leadId: row.leadId,
    leadName: row.lead.name,
    leadPhone: row.lead.phone,
    kind: row.kind,
    status: row.status,
    message: row.message,
    listedPrice: row.listedPrice,
    requestedPrice: row.requestedPrice,
    requestedByEmployeeId: row.requestedByEmployeeId ?? "",
    replies: row.replies.map(mapReply),
    proposal: readTechnicalProposal(row.metadata),
    ...auditFields(row),
  };
}

@Injectable()
export class CrmClientRequestsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shared: CrmSharedService,
    private readonly notifications: NotificationsService
  ) {}

  async list(
    companyId: string,
    actor: Actor,
    query: { leadId?: string; status?: string } = {}
  ) {
    assertCap(actor, "view");
    const leadId = query.leadId?.trim() || "";
    if (leadId) {
      await this.shared.requireLead(companyId, actor, leadId);
    }
    const manager = canManageRequests(actor);
    const ownerIds =
      leadId || manager
        ? null
        : await this.shared.resolveOwnerIds(companyId, actor);
    const status =
      query.status === "open" || query.status === "answered"
        ? query.status
        : undefined;

    const rows = await this.prisma.crmClientRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...(leadId ? { leadId } : {}),
        ...(status ? { status } : {}),
        lead: {
          ...(ownerIds ? { ownerEmployeeId: { in: ownerIds } } : {}),
          ...hideLostLeads(actor),
        },
      },
      include: requestInclude,
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    const needs = leadsNeedingReference(rows);
    if (needs.length === 0) return rows.map(mapRequest);
    await syncClientDocumentReferences(this.prisma, companyId, needs);
    const refreshed = await this.prisma.crmClientRequest.findMany({
      where: {
        companyId,
        deletedAt: null,
        ...(leadId ? { leadId } : {}),
        ...(status ? { status } : {}),
        lead: {
          ...(ownerIds ? { ownerEmployeeId: { in: ownerIds } } : {}),
          ...hideLostLeads(actor),
        },
      },
      include: requestInclude,
      orderBy: { updatedAt: "desc" },
      take: 100,
    });
    return refreshed.map(mapRequest);
  }

  async create(
    companyId: string,
    actor: Actor,
    leadId: string,
    body: Record<string, unknown>
  ) {
    const lead = await this.shared.requireLead(companyId, actor, leadId);
    await this.shared.assertCanEditLead(companyId, actor, lead);

    const kind = String(body.kind ?? "").trim();
    if (!KINDS.has(kind)) {
      throw new BadRequestException("Invalid request kind");
    }
    const message = clip(body.message, 2000);
    if (message.length < 2) {
      throw new BadRequestException("Request details are required");
    }
    const proposal =
      body.document != null ? sanitizeTechnicalProposal(body.document) : null;
    const proposalPrices =
      kind === CrmClientRequestKind.price_exception && proposal
        ? readQuotationPricesFromProposal(proposal)
        : null;
    const listedPrice =
      kind === CrmClientRequestKind.price_exception
        ? clip(body.listedPrice || proposalPrices?.listed, 80)
        : "";
    const requestedPrice =
      kind === CrmClientRequestKind.price_exception
        ? clip(body.requestedPrice || proposalPrices?.requested, 80)
        : "";

    const row = await this.prisma.crmClientRequest.create({
      data: {
        companyId,
        leadId,
        kind: kind as CrmClientRequestKind,
        status: CrmClientRequestStatus.open,
        message,
        listedPrice,
        requestedPrice,
        requestedByEmployeeId: actor.employeeId || null,
        ...(proposal
          ? { metadata: proposalMetadata(null, proposal) }
          : {}),
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
      include: requestInclude,
    });

    if (proposal) {
      await syncClientDocumentReferences(this.prisma, companyId, [leadId]);
    }
    await this.notifyManagement(companyId, actor, row, false);
    if (!proposal) return mapRequest(row);
    const fresh = await this.prisma.crmClientRequest.findFirst({
      where: { id: row.id, companyId, deletedAt: null },
      include: requestInclude,
    });
    return mapRequest(fresh ?? row);
  }

  async reply(
    companyId: string,
    actor: Actor,
    requestId: string,
    body: Record<string, unknown>
  ) {
    assertCap(actor, "view");
    const text = clip(body.body, 2000);
    if (text.length < 2) {
      throw new BadRequestException("Reply text is required");
    }

    const current = await this.prisma.crmClientRequest.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: requestInclude,
    });
    if (!current) throw new NotFoundException("Request not found");
    await this.shared.requireLead(companyId, actor, current.leadId);

    const fromManagement = canManageRequests(actor);
    if (!fromManagement) {
      const lead = await this.shared.requireLead(companyId, actor, current.leadId);
      await this.shared.assertCanEditLead(companyId, actor, lead);
    }

    const proposal =
      fromManagement && body.document != null
        ? proposalForStore(
            sanitizeTechnicalProposal(body.document),
            readTechnicalProposal(current.metadata)?.reference
          )
        : null;

    const replyRow = await this.prisma.crmClientRequestReply.create({
      data: {
        companyId,
        requestId,
        body: text,
        authorEmployeeId: actor.employeeId || null,
        fromManagement,
        createdBy: actor.userId,
        updatedBy: actor.userId,
      },
    });

    const row = await this.prisma.crmClientRequest.update({
      where: { id: requestId },
      data: {
        status: fromManagement
          ? CrmClientRequestStatus.answered
          : CrmClientRequestStatus.open,
        ...(proposal
          ? { metadata: proposalMetadata(current.metadata, proposal) }
          : {}),
        updatedBy: actor.userId,
        version: { increment: 1 },
      },
      include: requestInclude,
    });

    if (proposal) {
      await syncClientDocumentReferences(this.prisma, companyId, [current.leadId]);
    }
    const fresh = proposal
      ? await this.prisma.crmClientRequest.findFirst({
          where: { id: requestId, companyId, deletedAt: null },
          include: requestInclude,
        })
      : row;

    if (fromManagement) {
      await this.notifyRequester(companyId, actor, fresh ?? row);
    } else {
      await this.notifyManagement(companyId, actor, fresh ?? row, true);
    }

    return {
      ...mapRequest(fresh ?? row),
      reply: mapReply(replyRow),
    };
  }

  async saveProposal(
    companyId: string,
    actor: Actor,
    requestId: string,
    body: unknown
  ) {
    const fromManagement = canManageRequests(actor);
    const current = await this.prisma.crmClientRequest.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: requestInclude,
    });
    if (!current) throw new NotFoundException("Request not found");
    const proposal = proposalForStore(
      sanitizeTechnicalProposal(body),
      readTechnicalProposal(current.metadata)?.reference
    );
    if (!fromManagement) {
      if (
        current.kind !== CrmClientRequestKind.technical_proposal &&
        current.kind !== CrmClientRequestKind.contract &&
        current.kind !== CrmClientRequestKind.price_exception
      ) {
        throw new ForbiddenException("Only management can edit this template");
      }
      const lead = await this.shared.requireLead(
        companyId,
        actor,
        current.leadId
      );
      await this.shared.assertCanEditLead(companyId, actor, lead);
    }

    const prices =
      current.kind === CrmClientRequestKind.price_exception
        ? readQuotationPricesFromProposal(proposal)
        : null;

    const row = await this.prisma.crmClientRequest.update({
      where: { id: requestId },
      data: {
        ...(fromManagement ? { status: CrmClientRequestStatus.answered } : {}),
        metadata: proposalMetadata(current.metadata, proposal),
        ...(prices
          ? {
              listedPrice: clip(prices.listed, 80),
              requestedPrice: clip(prices.requested, 80),
            }
          : {}),
        updatedBy: actor.userId,
        version: { increment: 1 },
      },
      include: requestInclude,
    });
    await syncClientDocumentReferences(this.prisma, companyId, [current.leadId]);
    const fresh = await this.prisma.crmClientRequest.findFirst({
      where: { id: requestId, companyId, deletedAt: null },
      include: requestInclude,
    });
    if (fromManagement) {
      await this.notifyRequester(companyId, actor, fresh ?? row, true);
    }
    return mapRequest(fresh ?? row);
  }

  private async hasUnreadNotice(
    companyId: string,
    recipientId: string,
    requestId: string,
    titleKey: string
  ) {
    const existing = await this.prisma.appNotification.findFirst({
      where: {
        companyId,
        deletedAt: null,
        entityType: "crm_client_request",
        entityId: requestId,
        titleKey,
        recipientIds: { has: recipientId },
        NOT: { readBy: { has: recipientId } },
      },
      select: { id: true },
    });
    return Boolean(existing);
  }

  private async actorName(companyId: string, employeeId?: string | null) {
    const id = employeeId?.trim();
    if (!id) return "";
    const employee = await this.prisma.employee.findFirst({
      where: { id, companyId, deletedAt: null },
      select: { name: true },
    });
    return employee?.name?.trim() || "";
  }

  private async notifyManagement(
    companyId: string,
    actor: Actor,
    row: RequestRow,
    followUp: boolean
  ) {
    const manager = await this.prisma.user.findFirst({
      where: {
        companyId,
        deletedAt: null,
        isActive: true,
        OR: [
          { id: SYSTEM_ADMIN_USER_ID },
          { employeeId: SYSTEM_ADMIN_EMPLOYEE_ID },
          { email: { in: [...SYSTEM_ADMIN_EMAIL_ALIASES] } },
        ],
      },
      select: { id: true },
    });
    if (!manager || manager.id === actor.userId) return;
    const titleKey = followUp
      ? "notifications.crmClientRequestFollowUpTitle"
      : "notifications.crmClientRequestTitle";
    if (await this.hasUnreadNotice(companyId, manager.id, row.id, titleKey)) {
      return;
    }
    const actorName = await this.actorName(companyId, actor.employeeId);
    await this.notifications.notifyDomain({
      companyId,
      actorId: actor.userId,
      category: "work",
      priority: "high",
      audience: NotificationAudience.admin,
      titleKey,
      bodyKey: followUp
        ? "notifications.crmClientRequestFollowUpBody"
        : "notifications.crmClientRequestBody",
      vars: {
        lead: row.lead.name,
        kind: row.kind,
        actor: actorName || "—",
      },
      href: `/client-requests?request=${encodeURIComponent(row.id)}`,
      entityType: "crm_client_request",
      entityId: row.id,
      recipientIds: [manager.id],
    });
  }

  private async notifyRequester(
    companyId: string,
    actor: Actor,
    row: RequestRow,
    proposalReady = false
  ) {
    const employeeId = row.requestedByEmployeeId?.trim();
    if (!employeeId || employeeId === actor.employeeId) return;
    const user = await this.prisma.user.findFirst({
      where: { companyId, employeeId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!user || user.id === actor.userId) return;
    const titleKey = proposalReady
      ? "notifications.crmClientRequestProposalTitle"
      : "notifications.crmClientRequestReplyTitle";
    if (await this.hasUnreadNotice(companyId, user.id, row.id, titleKey)) {
      return;
    }
    await this.notifications.notifyDomain({
      companyId,
      actorId: actor.userId,
      category: "work",
      priority: "high",
      audience: NotificationAudience.employee,
      titleKey,
      bodyKey: proposalReady
        ? "notifications.crmClientRequestProposalBody"
        : "notifications.crmClientRequestReplyBody",
      vars: { lead: row.lead.name, kind: row.kind },
      href: `/crm?lead=${encodeURIComponent(row.leadId)}&sheet=requests&request=${encodeURIComponent(row.id)}`,
      entityType: "crm_client_request",
      entityId: row.id,
      recipientIds: [user.id],
    });
  }
}
