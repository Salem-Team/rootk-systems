import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../prisma/prisma.service";
import { dateOnly } from "../../common/mappers";
import { calculateEmployeePayslip } from "../../lib/payroll-engine";
import type { PolicyPayload, SalaryPayload } from "../payroll.types";
import { basicSalaryOnly, type PeriodBounds } from "../payroll.helpers";
import { toEngineProfile } from "../payroll-attendance.helpers";

/** Payslip for one employee/period: the basic salary less the month's advances. */
@Injectable()
export class PayrollPayslipCalcService {
  constructor(private readonly prisma: PrismaService) {}

  async computePayslip(
    companyId: string,
    employeeId: string,
    period: PeriodBounds,
    policy: PolicyPayload,
    profile: SalaryPayload
  ) {
    const [employee, advances] = await Promise.all([
      this.prisma.employee.findUnique({
        where: { id: employeeId },
        select: { joinDate: true },
      }),
      this.prisma.financeBill.aggregate({
        where: {
          companyId,
          employeeId,
          deductMonth: period.periodId,
          paidAt: { not: null },
          deletedAt: null,
        },
        _sum: { amount: true },
      }),
    ]);

    const engineProfile = toEngineProfile(employeeId, {
      ...basicSalaryOnly(profile),
      // Someone who joined mid-month is paid from that day.
      joiningDate: employee?.joinDate
        ? dateOnly(employee.joinDate)
        : period.startDate,
    });
    engineProfile.deductions.advances = Number(advances._sum.amount ?? 0);
    const policies = {
      ...policy,
      id: "policy",
      companyId,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      createdBy: "system",
      updatedBy: "system",
      deletedAt: null,
      isArchived: false,
      version: 1,
      metadata: {},
    } as unknown as import("../../lib/payroll-engine-types").PayrollPolicies;

    const slip = calculateEmployeePayslip({
      profile: engineProfile,
      policies,
      rules: [],
      period: {
        id: period.periodId,
        label: period.label,
        year: period.year,
        month: period.month,
        startDate: period.startDate,
        endDate: period.endDate,
        payDate: period.payDate,
        workingDays: period.workingDays,
        cycle: "monthly",
        paymentDay: policy.paymentDay ?? 1,
      },
      // Attendance, leave and overtime do not change pay.
      attendance: [],
      leaves: [],
    });

    return {
      ...slip,
      status: "draft",
      generatedAt: new Date().toISOString(),
      // legacy aliases for older aggregations
      attendanceDeduction: slip.attendanceDeductions,
      netPay: slip.net,
      overtimeMinutes: 0,
      basicSalary: profile.basicSalary,
    };
  }
}
