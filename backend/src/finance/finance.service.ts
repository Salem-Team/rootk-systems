import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from "@nestjs/common";
import { CrmRecordType, CrmStageCategory, Prisma } from "@prisma/client";
import { dateOnly } from "../common/mappers";
import { SALARY_DUE_DAY } from "../payroll/payroll.helpers";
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
import { FinanceChanges } from "./finance-changes";
import {
  type Body,
  readAmount,
  readCategory,
  readDate,
  readDueDay,
  readMonth,
  readPayment,
  readText,
} from "./finance-input";
import {
  PAYROLL_OBLIGATION_ID,
  cairoDate,
  carriedObligations,
  dueInMonth,
  dueOn,
  isActiveInMonth,
  remainingCommitment,
  summarizeFinance,
  yearTrend,
} from "./finance-summary";

const total = (values: Record<string, unknown> | undefined) =>
  Object.values(values ?? {}).reduce<number>((sum, v) => sum + (Number(v) || 0), 0);

@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly changes: FinanceChanges
  ) {}

  async overview(companyId: string, rawMonth?: string) {
    const today = cairoDate(new Date());
    const month = rawMonth ? readMonth(rawMonth) : today.slice(0, 7);
    const live = { companyId, deletedAt: null };
    const [contractRows, obligationRows, billRows, cashCount, firstCount, salaries, history] =
      await Promise.all([
        this.prisma.financeContract.findMany({
          where: live,
          include: {
            installments: {
              where: { deletedAt: null },
              orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }, { id: "asc" }],
            },
          },
          orderBy: { createdAt: "desc" },
        }),
        this.prisma.financeObligation.findMany({
          where: live,
          orderBy: { createdAt: "asc" },
        }),
        this.prisma.financeBill.findMany({
          where: live,
          orderBy: [{ billDate: "desc" }, { createdAt: "desc" }],
        }),
        this.prisma.financeCashCount.findFirst({
          where: live,
          orderBy: { countedAt: "desc" },
        }),
        this.prisma.financeCashCount.findFirst({
          where: live,
          orderBy: { countedAt: "asc" },
        }),
        this.salaries(companyId),
        this.changes.available(companyId),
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
      dueDay: row.dueDay,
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
      employeeId: row.employeeId,
      deductMonth: row.deductMonth,
    }));

    const payroll =
      salaries.reduce((sum, row) => sum + Math.round(row.net * 100), 0) / 100;
    if (payroll > 0) {
      // Salaries count from when the admin started using this page, not in the months before it.
      const startMonth = [
        today,
        ...(firstCount ? [cairoDate(firstCount.countedAt)] : []),
        ...[...contractRows, ...obligationRows, ...billRows].map((row) =>
          cairoDate(row.createdAt)
        ),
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
        dueDay: SALARY_DUE_DAY,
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
      ...history,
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
        month,
        active: isActiveInMonth(o, month),
        due: dueInMonth(o, bills, month),
        dueOn: dueOn(o, month),
        remaining: remainingCommitment(o, bills, today.slice(0, 7)),
      })),
      carried: carriedObligations(obligations, bills, month).map((o) => ({
        ...o,
        active: true,
        dueOn: dueOn(o, o.month),
        remaining: 0,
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
   * Each employee's net salary from the current payroll profiles.
   * shortcut: basic salary is read as a monthly figure, convert it if daily/hourly staff are added.
   */
  private async salaries(companyId: string) {
    const employees = await this.prisma.employee.findMany({
      where: { companyId, deletedAt: null, status: { in: ["active", "on_leave"] } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
    const profiles = await this.prisma.employeeSalaryProfile.findMany({
      where: { companyId, employeeId: { in: employees.map((e) => e.id) } },
    });
    return employees.flatMap(({ id, name }) => {
      const p = profiles.find((row) => row.employeeId === id)?.payload as
        | SalaryPayload
        | undefined;
      if (!p) return [];
      const net =
        total({
          basic: p.basicSalary,
          bonuses: p.bonuses,
          commission: p.commission,
          incentives: p.incentives,
          manual: p.manualAdjustments,
        }) +
        total(p.allowances) -
        total(p.deductions);
      return [{ id, name, net: Math.round(net * 100) / 100 }];
    });
  }

  /** Who can take an advance off `month`'s salary, and how much of it is left. */
  async advanceOptions(companyId: string, rawMonth: string, exceptBillId?: string) {
    const month = readMonth(rawMonth);
    const [salaries, taken, paid, lockedRun] = await Promise.all([
      this.salaries(companyId),
      this.prisma.financeBill.findMany({
        where: {
          companyId,
          deletedAt: null,
          deductMonth: month,
          paidAt: { not: null },
          id: { not: exceptBillId },
        },
      }),
      this.prisma.financeBill.count({
        where: { periodKey: `${companyId}:${PAYROLL_OBLIGATION_ID}:${month}` },
      }),
      this.prisma.payrollRun.findFirst({
        where: { companyId, periodId: month },
        orderBy: { createdAt: "desc" },
      }),
    ]);
    return {
      /** Salaries already paid or approved: nothing can come off them any more. */
      closed: paid > 0 || ["approved", "paid"].includes(lockedRun?.status ?? ""),
      employees: salaries.map(({ id, name, net }) => ({
        id,
        name,
        left:
          Math.round(
            net * 100 -
              taken
                .filter((b) => b.employeeId === id)
                .reduce((sum, b) => sum + Number(b.amount) * 100, 0)
          ) / 100,
      })),
    };
  }

  private async assertAdvance(
    companyId: string,
    employeeId: string,
    month: string,
    amount: number,
    exceptBillId?: string
  ) {
    const { closed, employees } = await this.advanceOptions(companyId, month, exceptBillId);
    if (closed) throw new ConflictException("Salaries for this month are closed");
    const employee = employees.find((row) => row.id === employeeId);
    if (!employee) throw new NotFoundException("Employee has no salary profile");
    if (amount > employee.left) {
      throw new BadRequestException("The advance is more than the salary left");
    }
    return employee;
  }

  /** Cash given to an employee now, taken off their salary for `deductMonth`. */
  async createAdvance(companyId: string, actorId: string, body: Body) {
    const amount = readAmount(body.amount);
    const deductMonth = readMonth(body.deductMonth);
    const payment = readPayment(body);
    if (!payment.paidAt) throw new BadRequestException("Payment date is required");
    const employeeId = String(body.employeeId ?? "");
    const change = { kind: "advance.create", amount };
    return this.changes.run(companyId, actorId, change, async ({ tx, added }) => {
      const { name } = await this.assertAdvance(companyId, employeeId, deductMonth, amount);
      const row = await tx.financeBill.create({
        data: {
          companyId,
          name,
          category: "salaries",
          amount,
          billDate: readDate(body.paidOn),
          ...payment,
          employeeId,
          deductMonth,
          createdBy: actorId,
        },
      });
      await this.assertCashCovers(tx, companyId);
      added("financeBill", row.id);
      return { id: row.id, label: name };
    });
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

    const change = {
      kind: id ? "contract.update" : "contract.create",
      label: data.clientName,
      amount: parsed.reduce((sum, i) => sum + Math.round(i.amount * 100), 0) / 100,
    };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep, added }) => {
      if (id) {
        await keep("financeContract", { id });
        await keep("financeInstallment", { contractId: id });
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
      if (!id) added("financeContract", contractId);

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
          const item = await tx.financeInstallment.create({
            data: { companyId, contractId, dueDate, amount, createdBy: actorId },
          });
          added("financeInstallment", item.id);
        }
      }
      return { id: contractId };
    });
  }

  async deleteContract(companyId: string, actorId: string, id: string) {
    const change = { kind: "contract.delete" };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      const [contract] = await keep("financeContract", { id });
      const items = await keep("financeInstallment", { contractId: id });
      if (items.some((item) => item.paidAt)) {
        throw new BadRequestException("This contract has collected installments");
      }
      const removed = { deletedAt: new Date(), updatedBy: actorId };
      await tx.financeInstallment.updateMany({
        where: { contractId: id, companyId, deletedAt: null },
        data: removed,
      });
      await tx.financeContract.updateMany({
        where: { id, companyId, deletedAt: null },
        data: removed,
      });
      return { id, label: contract?.clientName };
    });
  }

  async setInstallmentPayment(
    companyId: string,
    actorId: string,
    id: string,
    body: Body
  ) {
    const payment = readPayment(body);
    const change = { kind: payment.paidAt ? "installment.pay" : "installment.unpay" };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      const [item] = await keep("financeInstallment", { id });
      const updated = await tx.financeInstallment.updateMany({
        where: { id, companyId, deletedAt: null, ...this.oppositeOf(payment) },
        data: { ...payment, updatedBy: actorId },
      });
      if (!updated.count) throw new ConflictException("Already updated");
      const contract = await tx.financeContract.findUnique({
        where: { id: item.contractId },
      });
      return { id, label: contract?.clientName, amount: item.amount };
    });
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
      dueDay: body.dueDay === undefined ? undefined : readDueDay(body.dueDay),
      updatedBy: actorId,
    };
    if (data.endMonth && data.endMonth < data.startMonth) {
      throw new BadRequestException("End month is before start month");
    }
    const change = {
      kind: id ? "obligation.update" : "obligation.create",
      label: data.name,
      amount: data.amount,
    };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep, added }) => {
      if (!id) {
        const row = await tx.financeObligation.create({
          data: { ...data, companyId, createdBy: actorId },
        });
        added("financeObligation", row.id);
        return { id: row.id };
      }
      await keep("financeObligation", { id });
      const updated = await tx.financeObligation.updateMany({
        where: { id, companyId, deletedAt: null },
        data,
      });
      if (!updated.count) throw new NotFoundException("Obligation not found");
      return { id };
    });
  }

  async deleteObligation(companyId: string, actorId: string, id: string) {
    const change = { kind: "obligation.delete" };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      const [row] = await keep("financeObligation", { id });
      await tx.financeObligation.updateMany({
        where: { id, companyId, deletedAt: null },
        data: { deletedAt: new Date(), updatedBy: actorId },
      });
      return { id, label: row?.name, amount: row?.amount };
    });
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
      const change = { kind: "bill.create", label: data.name, amount: data.amount };
      return await this.changes.run(companyId, actorId, change, async ({ tx, added }) => {
        const row = await tx.financeBill.create({ data: { ...data, ...file } });
        if (data.paidAt) await this.assertCashCovers(tx, companyId);
        added("financeBill", row.id);
        return { id: row.id };
      });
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
      // An obligation's payment and a salary advance keep their name and month.
      ...(current.obligationId || current.employeeId
        ? {}
        : { name: readText(body.name, "Name"), billDate: readDate(body.billDate) }),
      updatedBy: actorId,
    };
    const file = body.file ? await this.saveFile(companyId, body.file as Body) : {};
    const change = {
      kind: "bill.update",
      label: data.name ?? current.name,
      amount: data.amount,
    };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      if (current.employeeId && current.deductMonth) {
        const { employeeId, deductMonth } = current;
        await this.assertAdvance(companyId, employeeId, deductMonth, data.amount, id);
      }
      await keep("financeBill", { id });
      const updated = await tx.financeBill.updateMany({
        where: { id, companyId, deletedAt: null },
        data: { ...data, ...file },
      });
      if (!updated.count) throw new NotFoundException("Bill not found");
      if (current.paidAt && data.amount > Number(current.amount)) {
        await this.assertCashCovers(tx, companyId);
      }
      return { id };
    });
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
    const change = { kind: payment.paidAt ? "bill.pay" : "bill.unpay" };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      const [bill] = await keep("financeBill", { id });
      if (bill?.employeeId && bill.deductMonth) {
        const { employeeId, deductMonth } = bill;
        // Either way the salary of that month changes, so it must still be open.
        await this.assertAdvance(
          companyId,
          employeeId,
          deductMonth,
          payment.paidAt ? Number(bill.amount) : 0,
          id
        );
      }
      const updated = await tx.financeBill.updateMany({
        where: { id, companyId, deletedAt: null, ...this.oppositeOf(payment) },
        data: { ...payment, updatedBy: actorId },
      });
      if (!updated.count) throw new ConflictException("Already updated");
      if (payment.paidAt) await this.assertCashCovers(tx, companyId);
      return { id, label: bill.name, amount: bill.amount };
    });
  }

  /**
   * The company can only pay with money it has. Call it after the payment is written:
   * throwing rolls the payment back.
   */
  private async assertCashCovers(tx: Prisma.TransactionClient, companyId: string) {
    const count = await tx.financeCashCount.findFirst({
      where: { companyId, deletedAt: null },
      orderBy: { countedAt: "desc" },
    });
    if (!count) throw new BadRequestException("CASH_NOT_RECORDED");
    const since = { companyId, deletedAt: null, cashAt: { gt: count.countedAt } };
    const [collected, spent] = await Promise.all([
      tx.financeInstallment.aggregate({
        where: { ...since, contract: { deletedAt: null } },
        _sum: { amount: true },
      }),
      tx.financeBill.aggregate({ where: since, _sum: { amount: true } }),
    ]);
    const cash = count.amount.plus(collected._sum.amount ?? 0).minus(spent._sum.amount ?? 0);
    if (cash.isNegative()) throw new BadRequestException("NOT_ENOUGH_CASH");
  }

  /** Paying twice would move the cash twice, so only an unpaid row can be paid. */
  private oppositeOf(payment: { paidAt: Date | null }) {
    return { paidAt: payment.paidAt ? null : { not: null } };
  }

  async deleteBill(companyId: string, actorId: string, id: string) {
    const change = { kind: "bill.delete" };
    return this.changes.run(companyId, actorId, change, async ({ tx, keep }) => {
      const [bill] = await keep("financeBill", { id });
      if (bill?.deductMonth) {
        const { closed } = await this.advanceOptions(companyId, bill.deductMonth);
        if (closed) throw new ConflictException("Salaries for this month are closed");
      }
      await tx.financeBill.updateMany({
        where: { id, companyId, deletedAt: null },
        data: { deletedAt: new Date(), periodKey: null, updatedBy: actorId },
      });
      return { id, label: bill?.name, amount: bill?.amount };
    });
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
    const amount = readAmount(body.amount, true);
    const change = { kind: "cash.count", amount };
    return this.changes.run(companyId, actorId, change, async ({ tx, added }) => {
      const row = await tx.financeCashCount.create({
        data: { companyId, amount, createdBy: actorId },
      });
      added("financeCashCount", row.id);
      return { id: row.id };
    });
  }
}
