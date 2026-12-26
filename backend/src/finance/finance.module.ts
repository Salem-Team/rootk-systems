import { Module } from "@nestjs/common";
import { FinanceController } from "./finance.controller";
import { FinanceChanges } from "./finance-changes";
import { FinanceService } from "./finance.service";

@Module({
  controllers: [FinanceController],
  providers: [FinanceChanges, FinanceService],
})
export class FinanceModule {}
