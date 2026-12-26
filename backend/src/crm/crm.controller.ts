import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import type { Response } from "express";
import { CrmService } from "./crm.service";
import { ProposalPdfService } from "./proposal-pdf.service";
import { ActorId, CompanyId } from "../common/tenant";
import { CurrentUser, type JwtPayload } from "../common/decorators/current-user";
import { Roles } from "../common/roles.decorator";
import { RolesGuard } from "../common/roles.guard";
import { AppRole } from "../common/roles";
import { toDomainActor } from "../common/scoped-employee";
import { RequirePermission } from "../common/permissions.decorator";

@Controller("crm")
@UseGuards(AuthGuard("jwt"), RolesGuard)
export class CrmController {
  constructor(
    private readonly service: CrmService,
    private readonly proposalPdf: ProposalPdfService
  ) {}

  // ── Stages ──────────────────────────────────────────────────────────────

  @Get("stages")
  listStages(@CompanyId() companyId: string) {
    return this.service.listStages(companyId);
  }

  @Put("stages")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  upsertStage(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.upsertStage(companyId, toDomainActor(user, actorId), body);
  }

  @Post("stages/reorder")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  reorderStages(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.reorderStages(companyId, toDomainActor(user, actorId), body);
  }

  @Delete("stages/:id")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  deleteStage(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Query("moveToStageId") moveToStageId?: string,
    @Body() body?: Record<string, unknown>
  ) {
    const moveTo =
      moveToStageId ||
      (typeof body?.moveToStageId === "string" ? body.moveToStageId : undefined);
    return this.service.deleteStage(companyId, toDomainActor(user, actorId), id, moveTo);
  }

  // ── Sub-stages ──────────────────────────────────────────────────────────

  @Put("sub-stages")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  upsertSubStage(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.upsertSubStage(
      companyId,
      toDomainActor(user, actorId),
      body
    );
  }

  @Post("sub-stages/reorder")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  reorderSubStages(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.reorderSubStages(
      companyId,
      toDomainActor(user, actorId),
      body
    );
  }

  @Delete("sub-stages/:id")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageStages")
  deleteSubStage(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.deleteSubStage(
      companyId,
      toDomainActor(user, actorId),
      id
    );
  }

  // ── Feedback types ──────────────────────────────────────────────────────

  @Get("feedback-types")
  listFeedbackTypes(@CompanyId() companyId: string) {
    return this.service.listFeedbackTypes(companyId);
  }

  @Put("feedback-types")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageFeedbackTypes")
  upsertFeedbackType(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.upsertFeedbackType(companyId, toDomainActor(user, actorId), body);
  }

  @Delete("feedback-types/:id")
  @Roles(AppRole.admin)
  @RequirePermission("crm.manageFeedbackTypes")
  deleteFeedbackType(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.deleteFeedbackType(companyId, toDomainActor(user, actorId), id);
  }

  // ── Leads ───────────────────────────────────────────────────────────────

  @Get("leads/counts")
  countLeadsByStage(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.countLeadsByStage(
      companyId,
      toDomainActor(user, actorId),
      query
    );
  }

  @Get("leads/match")
  matchLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query("phone") phone?: string
  ) {
    return this.service.matchLeadByPhone(
      companyId,
      toDomainActor(user, actorId),
      phone
    );
  }

  @Get("leads/caller-cards")
  callerCards(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query("phone") phone?: string
  ) {
    return this.service.callerCards(
      companyId,
      toDomainActor(user, actorId),
      phone
    );
  }

  @Get("leads/duplicates")
  listDuplicatePhones(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload
  ) {
    return this.service.listDuplicatePhones(
      companyId,
      toDomainActor(user, actorId)
    );
  }

  @Get("leads")
  listLeads(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.listLeads(companyId, toDomainActor(user, actorId), query);
  }

  @Post("leads")
  createLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.createLead(companyId, toDomainActor(user, actorId), body);
  }

  @Post("leads/bulk")
  bulkLeads(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.bulkLeads(companyId, toDomainActor(user, actorId), body);
  }

  @Post("leads/import")
  importLeads(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.importLeads(
      companyId,
      toDomainActor(user, actorId),
      body
    );
  }

  @Get("leads/export")
  exportLeads(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.exportLeads(
      companyId,
      toDomainActor(user, actorId),
      query
    );
  }

  @Get("leads/:id")
  getLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.getLead(companyId, toDomainActor(user, actorId), id);
  }

  @Patch("leads/:id")
  updateLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.updateLead(companyId, toDomainActor(user, actorId), id, body);
  }

  @Delete("leads/:id")
  deleteLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.deleteLead(companyId, toDomainActor(user, actorId), id);
  }

  @Post("leads/:id/restore")
  @Roles(AppRole.admin)
  restoreLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.restoreLead(companyId, toDomainActor(user, actorId), id);
  }

  @Post("leads/:id/quotation-exports")
  logQuotationExport(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.logQuotationExport(
      companyId,
      toDomainActor(user, actorId),
      id,
      body
    );
  }

  @Post("leads/:id/activities")
  addActivity(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.addActivity(companyId, toDomainActor(user, actorId), id, body);
  }

  @Get("leads/:id/timeline")
  timeline(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.getTimeline(companyId, toDomainActor(user, actorId), id);
  }

  @Post("leads/:id/calls")
  recordCall(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.recordCall(
      companyId,
      toDomainActor(user, actorId),
      id,
      body
    );
  }

  @Post("leads/:id/rings")
  recordRing(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.recordRing(companyId, toDomainActor(user, actorId), id, body);
  }

  @Post("leads/:id/feedback")
  addFeedback(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.addFeedback(companyId, toDomainActor(user, actorId), id, body);
  }

  // ── Analytics ───────────────────────────────────────────────────────────

  @Get("dashboard")
  dashboard(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.dashboard(companyId, toDomainActor(user, actorId), query);
  }

  @Get("performance")
  performance(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.performance(companyId, toDomainActor(user, actorId), query);
  }

  @Get("performance/:employeeId")
  performanceProfile(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("employeeId") employeeId: string
  ) {
    return this.service.performanceProfile(
      companyId,
      toDomainActor(user, actorId),
      employeeId
    );
  }

  @Get("activities")
  recentActivities(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query("page") page?: string,
    @Query("pageSize") pageSize?: string
  ) {
    return this.service.listRecentActivities(
      companyId,
      toDomainActor(user, actorId),
      page ? Number(page) : 1,
      pageSize ? Number(pageSize) : 20
    );
  }

  @Get("feedback")
  listFeedback(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.listFeedback(companyId, toDomainActor(user, actorId), query);
  }

  @Get("reports")
  reports(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.reports(companyId, toDomainActor(user, actorId), query);
  }

  @Get("website-auto-lead")
  @Roles(AppRole.admin)
  @RequirePermission("crm.assignLeads")
  getWebsiteAutoLead(@CompanyId() companyId: string) {
    return this.service.getWebsiteAutoLead(companyId);
  }

  @Put("website-auto-lead")
  @Roles(AppRole.admin)
  @RequirePermission("crm.assignLeads")
  updateWebsiteAutoLead(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.updateWebsiteAutoLead(companyId, actorId, body);
  }

  @Get("client-requests")
  listClientRequests(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string | undefined>
  ) {
    return this.service.listClientRequests(
      companyId,
      toDomainActor(user, actorId),
      query
    );
  }

  @Get("leads/:id/client-requests")
  listLeadClientRequests(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string
  ) {
    return this.service.listClientRequests(companyId, toDomainActor(user, actorId), {
      leadId: id,
    });
  }

  @Post("leads/:id/client-requests")
  createClientRequest(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("id") id: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.createClientRequest(
      companyId,
      toDomainActor(user, actorId),
      id,
      body
    );
  }

  @Put("client-requests/:requestId/proposal")
  saveClientRequestProposal(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("requestId") requestId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.saveClientRequestProposal(
      companyId,
      toDomainActor(user, actorId),
      requestId,
      body
    );
  }

  @Post("client-requests/:requestId/replies")
  replyClientRequest(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @CurrentUser() user: JwtPayload,
    @Param("requestId") requestId: string,
    @Body() body: Record<string, unknown>
  ) {
    return this.service.replyClientRequest(
      companyId,
      toDomainActor(user, actorId),
      requestId,
      body
    );
  }

  /** Server-side Chromium PDF for technical annex / quotation / contract. */
  @Post("documents/pdf")
  async renderDocumentPdf(
    @Body() body: Record<string, unknown>,
    @Res({ passthrough: true }) res: Response
  ) {
    const html = typeof body.html === "string" ? body.html.trim() : "";
    if (!html || html.length < 32) {
      throw new BadRequestException("html is required");
    }
    if (html.length > 8_000_000) {
      throw new BadRequestException("html is too large");
    }
    const rawName =
      typeof body.fileName === "string" && body.fileName.trim()
        ? body.fileName.trim()
        : "document.pdf";
    const fileName = rawName.toLowerCase().endsWith(".pdf")
      ? rawName
      : `${rawName}.pdf`;
    const asciiName = fileName
      .replace(/[^\x20-\x7E]/g, "_")
      .replace(/["\\]/g, "")
      .slice(0, 120);

    const pdf = await this.proposalPdf.renderHtmlToPdf(html);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${asciiName || "document.pdf"}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
    );
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader("Content-Length", String(pdf.byteLength));
    return new StreamableFile(pdf);
  }
}
