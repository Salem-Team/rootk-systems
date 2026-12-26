import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { CrmRecordType, CrmStageCategory, Prisma } from "@prisma/client";
import { dateOnly } from "../common/mappers";
import type { SalaryPayload } from "../payroll/payroll.types";
import { PrismaService } from "../prisma/prisma.service";
import {
  assertProjectPdfPayload,
  readCompanyProjectPdf,
  saveCompanyProjectPdf,
} from "../work/work-project-pdf-storage";
import {
  assertMediaPayload,
  readCompanyTaskMedia,
  saveCompanyTaskMedia,
} from "../work/work-task-media-storage";
import {
  type Body,
  readAmount,
  readCategory,
  readDate,
  readMonth,
  readPayment,
  readText,
} from "./finance-input";
import {
  PAYROLL_OBLIGATION_ID,
  cairoDate,
  isActiveInMonth,
  remainingCommitment,
  summarizeFinance,
  yearTrend,
} from "./finance-summary";

const total = (values: Record<string, unknown> | undefined) =>
  Object.values(values ?? {}).reduce<number>((sum, v) => sum + (Number(v) || 0), 0);

@Injectable()
export class FinanceService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(companyId: string, rawMonth?: string) {
    const today = cairoDate(new Date());
    const month = rawMonth ? readMonth(rawMonth) : today.slice(0, 7);
    const live = { companyId, deletedAt: null };
    const [contractRows, obligationRows, billRows, cashCount, firstCount, payroll] =
      await Promise.all([
        this.prisma.financeContract.findMany({
          where: live,
          include: {
            installments: { where: { deletedAt: null }, orderBy: { dueDate: "asc" } },
          },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.financeObligation.findMany({
          where: live,
          orderBy: { createdAt: "asc" },
        }),
        this.prisma.financeBill.findMany({
          where: live,
          orderBy: { billDate: "desc" },
        }),
        this.prisma.financeCashCount.findFirst({
          where: { companyId },
          orderBy: { countedAt: "desc" },
        }),
        this.prisma.financeCashCount.findFirst({
          where: { companyId },
          orderBy: { countedAt: "asc" },
        }),
        this.monthlyPayroll(companyId),
      ]);

    const contracts = contractRows.map((row) => ({
      id: row.id,
      leadId: row.leadId,
      clientName: row.clientName,
      description: row.description,
      installments: row.installments.map((item) => ({
        id: item.id,
        dueDate: dateOnly(item.dueDate),
        amount: Number(item.amount),
        paidAt: item.paidAt,
        cashAt: item.cashAt,
      })),
    }));
    const obligations = obligationRows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      amount: Number(row.amount),
      startMonth: row.startMonth,
      endMonth: row.endMonth,
    }));
    const bills = billRows.map((row) => ({
      id: row.id,
      name: row.name,
      category: row.category,
      amount: Number(row.amount),
      billDate: dateOnly(row.billDate),
      paidAt: row.paidAt,
      cashAt: row.cashAt,
      obligationId: row.obligationId,
      fileName: row.fileName,
    }));

    if (payroll > 0) {
      // Salaries count from when the admin started using this page, not in the months before it.
      const startMonth = [
        today,
        ...(firstCount ? [cairoDate(firstCount.countedAt)] : []),
        ...bills
          .filter((b) => b.obligationId === PAYROLL_OBLIGATION_ID)
          .map((b) => b.billDate),
      ]
        .sort()[0]
        .slice(0, 7);
      obligations.unshift({
        id: PAYROLL_OBLIGATION_ID,
        name: "",
        category: "salaries",
        amount: payroll,
        startMonth,
        endMonth: null,
      });
    }

    const paidOn = <T extends { paidAt: Date | null; cashAt: Date | null }>({
      paidAt,
      cashAt: _cashAt,
      ...row
    }: T) => ({ ...row, paidOn: paidAt ? cairoDate(paidAt) : null });
    const ledger = {
      installments: contracts.flatMap((c) => c.installments),
      obligations,
      bills,
    };
    return {
      month,
      today,
      summary: summarizeFinance({
        month,
        today,
        ...ledger,
        cashCount: cashCount && {
          amount: Number(cashCount.amount),
          countedAt: cashCount.countedAt,
        },
      }),
      trend: yearTrend(ledger, month),
      contracts: contracts.map((c) => ({
        ...c,
        installments: c.installments.map(paidOn),
      })),
      obligations: obligations.map((o) => ({
        ...o,
        active: isActiveInMonth(o, month),
        remaining: remainingCommitment(o, bills, today.slice(0, 7)),
      })),
      // This month's bills plus anything still unpaid from other months.
      bills: bills
        .filter((b) => b.billDate.startsWith(month) || !b.paidAt)
        .map(paidOn),
    };
  }

  /** Clients who actually signed, by the same rule the CRM dashboard counts as converted. */
  clients(companyId: string) {
    return this.prisma.crmLead.findMany({
      where: {
        companyId,
        deletedAt: null,
        recordType: CrmRecordType.lead,
        OR: [
          { convertedAt: { not: null } },
          { stage: { is: { category: CrmStageCategory.won } } },
        ],
      },
      select: { id: true, name: true, companyName: true, phone: true },
      orderBy: { name: "asc" },
    });
  }

  /**
   * Net salaries from current payroll profiles.
   * shortcut: basic salary is read as a monthly figure, convert it if daily/hourly staff are added.
   */
  private async monthlyPayroll(companyId: string): Promise<number> {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null, status: { in: ["active", "on_leave"] } },
      select: { id: true },
    });
    const profiles = await this.prisma.employeeSalaryProfile.findMany({
      where: { companyId, employeeId: { in: employees.map((e) => e.id) } },
    });
    const net = profiles.reduce((sum, row) => {
      const p = row.payload as SalaryPayload;
      return (
        sum +
        total({
          basic: p.basicSalary,
          bonuses: p.bonuses,
          commission: p.commission,
          incentives: p.incentives,
          manual: p.manualAdjustments,
        }) +
        total(p.allowances) -
        total(p.deductions)
      );
    }, 0);
    return Math.round(net * 100) / 100;
  }

  async saveContract(
    companyId: string,
    actorId: string,
    id: string | null,
    body: Body
  ) {
    const leadId = body.leadId ? String(body.leadId) : null;
    if (leadId) {
      // A client later removed from the CRM must not block editing their installments.
      const linked = id
        ? await this.prisma.financeContract.count({ where: { id, companyId, leadId } })
        : 0;
      const lead =
        linked ||
        (await this.prisma.crmLead.count({
          where: { id: leadId, companyId, deletedAt: null },
        }));
      if (!lead) throw new NotFoundException("Client not found");
    }
    const data = {
      leadId,
      clientName: readText(body.clientName, "Client name"),
      description: String(body.description ?? "").trim().slice(0, 1000),
      updatedBy: actorId,
    };
    const rows = Array.isArray(body.installments) ? (body.installments as Body[]) : [];
    if (!rows.length || rows.length > 240) {
      throw new BadRequestException("Add between 1 and 240 installments");
    }
    const parsed = rows.map((row) => ({
      id: row?.id ? String(row.id) : null,
      dueDate: readDate(row?.dueDate),
      amount: readAmount(row?.amount),
    }));

    return this.prisma.$transaction(async (tx) => {
      if (id) {
        const updated = await tx.financeContract.updateMany({
          where: { id, companyId, deletedAt: null },
          data,
        });
        if (!updated.count) throw new NotFoundException("Contract not found");
      }
      const contractId =
        id ??
        (
          await tx.financeContract.create({
            data: { ...data, companyId, createdBy: actorId },
          })
        ).id;

      const current = await tx.financeInstallment.findMany({
        where: { contractId, deletedAt: null },
      });
      const paid = new Set(current.filter((i) => i.paidAt).map((i) => i.id));
      const kept = new Set(parsed.map((i) => i.id));
      if ([...paid].some((paidId) => !kept.has(paidId))) {
        throw new BadRequestException("Collected installments cannot be removed");
      }
      await tx.financeInstallment.updateMany({
        where: {
          contractId,
          deletedAt: null,
          paidAt: null,
          id: { notIn: parsed.flatMap((i) => (i.id ? [i.id] : [])) },
        },
        data: { deletedAt: new Date(), updatedBy: actorId },
      });
      for (const { id: itemId, dueDate, amount } of parsed) {
        // Collected money is history: only unpaid installments change.
        if (itemId && paid.has(itemId)) continue;
        if (itemId) {
          const updated = await tx.financeInstallment.updateMany({
            where: { id: itemId, contractId, deletedAt: null, paidAt: null },
            data: { dueDate, amount, updatedBy: actorId },
          });
          if (!updated.count) throw new NotFoundException("Installment not found");
        } else {
          await tx.financeInstallment.create({
            data: { companyId, contractId, dueDate, amount, createdBy: actorId },
          });
        }
      }
      return { id: contractId };
    });
  }

  async deleteContract(companyId: string, actorId: string, id: string) {
    const collected = await this.prisma.financeInstallment.count({
      where: { contractId: id, companyId, deletedAt: null, paidAt: { not: null } },
    });
    if (collected) {
      throw new BadRequestException("This contract has collected installments");
    }
    const removed = { deletedAt: new Date(), updatedBy: actorId };
    await this.prisma.$transaction([
      this.prisma.financeInstallment.updateMany({
        where: { contractId: id, companyId, deletedAt: null },
        data: removed,
      }),
      this.prisma.financeContract.updateMany({
        where: { id, companyId, deletedAt: null },
        data: removed,
      }),
    ]);
    return { id };
  }

  async setInstallmentPayment(
    companyId: string,
    actorId: string,
    id: string,
    body: Body
  ) {
    const payment = readPayment(body);
    const updated = await this.prisma.financeInstallment.updateMany({
      where: { id, companyId, deletedAt: null, ...this.oppositeOf(payment) },
      data: { ...payment, updatedBy: actorId },
    });
    if (!updated.count) throw new ConflictException("Already updated");
    return { id };
  }

  async saveObligation(
    companyId: string,
    actorId: string,
    id: string | null,
    body: Body
  ) {
    const data = {
      name: readText(body.name, "Name"),
      category: readCategory(body.category),
      amount: readAmount(body.amount),
      startMonth: readMonth(body.startMonth),
      endMonth: body.endMonth ? readMonth(body.endMonth) : null,
      updatedBy: actorId,
    };
    if (data.endMonth && data.endMonth < data.startMonth) {
      throw new BadRequestException("End month is before start month");
    }
    if (!id) {
      const row = await this.prisma.financeObligation.create({
        data: { ...data, companyId, createdBy: actorId },
      });
      return { id: row.id };
    }
    const updated = await this.prisma.financeObligation.updateMany({
      where: { id, companyId, deletedAt: null },
      data,
    });
    if (!updated.count) throw new NotFoundException("Obligation not found");
    return { id };
  }

  async deleteObligation(companyId: string, actorId: string, id: string) {
    await this.prisma.financeObligation.updateMany({
      where: { id, companyId, deletedAt: null },
      data: { deletedAt: new Date(), updatedBy: actorId },
    });
    return { id };
  }

  async createBill(companyId: string, actorId: string, body: Body) {
    const obligationId = body.obligationId ? String(body.obligationId) : null;
    if (obligationId && obligationId !== PAYROLL_OBLIGATION_ID) {
      const found = await this.prisma.financeObligation.count({
        where: { id: obligationId, companyId, deletedAt: null },
      });
      if (!found) throw new NotFoundException("Obligation not found");
    }
    const billDate = readDate(body.billDate);
    const data = {
      companyId,
      name: readText(body.name, "Name"),
      category: readCategory(body.category),
      amount: readAmount(body.amount),
      billDate,
      ...readPayment(body),
      obligationId,
      periodKey: obligationId
        ? `${companyId}:${obligationId}:${dateOnly(billDate).slice(0, 7)}`
        : null,
      createdBy: actorId,
    };
    const file = body.file ? await this.saveFile(companyId, body.file as Body) : {};
    try {
      const row = await this.prisma.financeBill.create({ data: { ...data, ...file } });
      return { id: row.id };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new ConflictException("This month is already recorded");
      }
      throw error;
    }
  }

  async updateBill(companyId: string, actorId: string, id: string, body: Body) {
    const current = await this.prisma.financeBill.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!current) throw new NotFoundException("Bill not found");
    const data = {
      amount: readAmount(body.amount),
      category: readCategory(body.category),
      // An obligation's payment keeps its name and month.
      ...(current.obligationId
        ? {}
        : { name: readText(body.name, "Name"), billDate: readDate(body.billDate) }),
      updatedBy: actorId,
    };
    const file = body.file ? await this.saveFile(companyId, body.file as Body) : {};
    await this.prisma.financeBill.update({ where: { id }, data: { ...data, ...file } });
    return { id };
  }

  private async saveFile(companyId: string, file: Body) {
    const fileName = String(file.fileName ?? "");
    const mime = String(file.mimeType ?? "");
    const dataBase64 = String(file.dataBase64 ?? "");
    if (mime.startsWith("image/")) {
      const image = assertMediaPayload({ dataBase64, mime, name: fileName, kind: "image" });
      return {
        fileName: image.name,
        fileMime: image.mime,
        fileKey: await saveCompanyTaskMedia(companyId, image.buffer, image.mime, "image"),
      };
    }
    const pdf = assertProjectPdfPayload({ dataBase64, mimeType: mime, fileName });
    if (!pdf.buffer.subarray(0, 1024).includes("%PDF-")) {
      throw new BadRequestException("The file is not a PDF");
    }
    return {
      fileName: pdf.fileName,
      fileMime: "application/pdf",
      fileKey: await saveCompanyProjectPdf(companyId, pdf.buffer),
    };
  }

  async setBillPayment(companyId: string, actorId: string, id: string, body: Body) {
    const payment = readPayment(body);
    const updated = await this.prisma.financeBill.updateMany({
      where: { id, companyId, deletedAt: null, ...this.oppositeOf(payment) },
      data: { ...payment, updatedBy: actorId },
    });
    if (!updated.count) throw new ConflictException("Already updated");
    return { id };
  }

  /** Paying twice would move the cash twice, so only an unpaid row can be paid. */
  private oppositeOf(payment: { paidAt: Date | null }) {
    return { paidAt: payment.paidAt ? null : { not: null } };
  }

  async deleteBill(companyId: string, actorId: string, id: string) {
    await this.prisma.financeBill.updateMany({
      where: { id, companyId, deletedAt: null },
      data: { deletedAt: new Date(), periodKey: null, updatedBy: actorId },
    });
    return { id };
  }

  async openBillFile(companyId: string, id: string) {
    const bill = await this.prisma.financeBill.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!bill?.fileKey || !bill.fileMime) throw new NotFoundException("File not found");
    const read =
      bill.fileMime === "application/pdf" ? readCompanyProjectPdf : readCompanyTaskMedia;
    const buffer = await read(companyId, bill.fileKey).catch(() => {
      throw new NotFoundException("File not found");
    });
    return new StreamableFile(buffer, { type: bill.fileMime, disposition: "inline" });
  }

  async countCash(companyId: string, actorId: string, body: Body) {
    const row = await this.prisma.financeCashCount.create({
      data: { companyId, amount: readAmount(body.amount, true), createdBy: actorId },
    });
    return { id: row.id };
  }
}
