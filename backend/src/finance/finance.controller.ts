import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { AuthGuard } from "@nestjs/passport";
import { ActorId, CompanyId } from "../common/tenant";
import type { Body as Input } from "./finance-input";
import { FinanceChanges } from "./finance-changes";
import { SystemAdminGuard } from "./finance.guard";
import { FinanceService } from "./finance.service";

@Controller("finance")
@UseGuards(AuthGuard("jwt"), SystemAdminGuard)
export class FinanceController {
  constructor(
    private readonly service: FinanceService,
    private readonly changes: FinanceChanges
  ) {}

  @Get()
  overview(@CompanyId() companyId: string, @Query("month") month: string) {
    return this.service.overview(companyId, month);
  }

  @Get("clients")
  clients(@CompanyId() companyId: string) {
    return this.service.clients(companyId);
  }

  @Post("contracts")
  createContract(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Input
  ) {
    return this.service.saveContract(companyId, actorId, null, body);
  }

  @Patch("contracts/:id")
  updateContract(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() body: Input
  ) {
    return this.service.saveContract(companyId, actorId, id, body);
  }

  @Delete("contracts/:id")
  deleteContract(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string
  ) {
    return this.service.deleteContract(companyId, actorId, id);
  }

  @Patch("installments/:id/payment")
  payInstallment(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() body: Input
  ) {
    return this.service.setInstallmentPayment(companyId, actorId, id, body);
  }

  @Post("obligations")
  createObligation(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Input
  ) {
    return this.service.saveObligation(companyId, actorId, null, body);
  }

  @Patch("obligations/:id")
  updateObligation(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() body: Input
  ) {
    return this.service.saveObligation(companyId, actorId, id, body);
  }

  @Delete("obligations/:id")
  deleteObligation(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string
  ) {
    return this.service.deleteObligation(companyId, actorId, id);
  }

  @Get("advances")
  advanceOptions(@CompanyId() companyId: string, @Query("month") month: string) {
    return this.service.advanceOptions(companyId, month);
  }

  @Post("advances")
  createAdvance(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Input
  ) {
    return this.service.createAdvance(companyId, actorId, body);
  }

  @Post("bills")
  createBill(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Input
  ) {
    return this.service.createBill(companyId, actorId, body);
  }

  @Patch("bills/:id")
  updateBill(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() body: Input
  ) {
    return this.service.updateBill(companyId, actorId, id, body);
  }

  @Patch("bills/:id/payment")
  payBill(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string,
    @Body() body: Input
  ) {
    return this.service.setBillPayment(companyId, actorId, id, body);
  }

  @Delete("bills/:id")
  deleteBill(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string
  ) {
    return this.service.deleteBill(companyId, actorId, id);
  }

  @Get("bills/:id/file")
  billFile(@CompanyId() companyId: string, @Param("id") id: string) {
    return this.service.openBillFile(companyId, id);
  }

  @Post("cash")
  countCash(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Body() body: Input
  ) {
    return this.service.countCash(companyId, actorId, body);
  }

  @Post("changes/:id/undo")
  undo(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string
  ) {
    return this.changes.step(companyId, actorId, id, "undo");
  }

  @Post("changes/:id/redo")
  redo(
    @CompanyId() companyId: string,
    @ActorId() actorId: string,
    @Param("id") id: string
  ) {
    return this.changes.step(companyId, actorId, id, "redo");
  }
}
