"use client";

import { useTranslation } from "@/hooks/use-translation";
import type { EmployeePayslip, EmployeeSalaryProfile } from "@/types/payroll";
import { SalaryProfileDeductionsCard } from "./salary-profile-deductions-card";
import { SalaryProfileDetailCard } from "./salary-profile-detail-card";
import { SalaryProfileSummaryCard } from "./salary-profile-summary-card";
import { contractTotals } from "./salary-profile-totals";

export function SalaryProfilePanel({
  profile,
  payslip,
  onEdit,
}: {
  profile: EmployeeSalaryProfile;
  payslip?: EmployeePayslip | null;
  onEdit?: () => void;
}) {
  const { locale } = useTranslation();
  const loc = locale === "ar" ? "ar" : "en";
  // The payslip is what gets paid; the contract is only a preview without one.
  const totals = payslip ?? contractTotals(profile);

  return (
    <div className="space-y-4">
      <SalaryProfileSummaryCard
        gross={totals.gross}
        deductionsTotal={totals.deductionsTotal}
        net={totals.net}
        payslip={payslip}
        loc={loc}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <SalaryProfileDetailCard profile={profile} loc={loc} onEdit={onEdit} />
        <SalaryProfileDeductionsCard
          profile={profile}
          payslip={payslip}
          deductionsTotal={totals.deductionsTotal}
          loc={loc}
        />
      </div>
    </div>
  );
}
