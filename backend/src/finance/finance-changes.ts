import { ConflictException, Injectable } from "@nestjs/common";
import { Prisma, type FinanceChange } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";

type Tx = Prisma.TransactionClient;
type Model =
  | "financeContract"
  | "financeInstallment"
  | "financeObligation"
  | "financeBill"
  | "financeCashCount";
/** `data` holds the column values that reverse the change on this row. */
interface KeptRow {
  model: Model;
  id: string;
  data: Record<string, unknown>;
}
/** The five delegates share these calls but not one TypeScript signature. */
interface AnyTable {
  findMany(args: { where: object }): Promise<any[]>;
  updateMany(args: { where: object; data: object }): Promise<{ count: number }>;
}
type Amount = number | Prisma.Decimal | null;

const table = (tx: Tx, model: Model) => tx[model] as unknown as AnyTable;
const plain = (row: unknown) => JSON.parse(JSON.stringify(row));

export interface ChangeScope {
  tx: Tx;
  /** Call before editing rows: remembers their current values. */
  keep(model: Model, where: object): Promise<any[]>;
  /** Call after creating a row: undoing it is a soft delete. */
  added(model: Model, id: string): void;
}

/** Records every save on the accounts page so the admin can undo it, newest first. */
@Injectable()
export class FinanceChanges {
  constructor(private readonly prisma: PrismaService) {}

  async run(
    companyId: string,
    actorId: string,
    change: { kind: string; label?: string; amount?: Amount },
    work: (
      scope: ChangeScope
    ) => Promise<{ id: string; label?: string; amount?: Amount }>
  ) {
    return this.locked(companyId, async (tx) => {
      const rows: KeptRow[] = [];
      const { id, ...found } = await work({
        tx,
        keep: async (model, where) => {
          const current = await table(tx, model).findMany({
            where: { ...where, companyId, deletedAt: null },
          });
          rows.push(...current.map((row) => ({ model, id: row.id, data: plain(row) })));
          return current;
        },
        added: (model, rowId) => {
          const data = {
            deletedAt: new Date().toISOString(),
            ...(model === "financeBill" ? { periodKey: null } : {}),
          };
          rows.push({ model, id: rowId, data });
        },
      });
      if (rows.length) {
        const { kind, label = "", amount = null } = { ...change, ...found };
        await tx.financeChange.create({
          data: {
            companyId,
            createdBy: actorId,
            createdAt: new Date(),
            kind,
            label,
            amount,
            rows: rows as unknown as Prisma.InputJsonValue,
          },
        });
      }
      return { id };
    });
  }

  async available(companyId: string, tx: Tx = this.prisma) {
    const undo = await tx.financeChange.findFirst({
      where: { companyId, undoneAt: null },
      orderBy: { createdAt: "desc" },
    });
    // Only what was undone after the last standing change can come back safely.
    const redo = await tx.financeChange.findFirst({
      where: {
        companyId,
        undoneAt: { not: null },
        ...(undo ? { createdAt: { gt: undo.createdAt } } : {}),
      },
      orderBy: { undoneAt: "desc" },
    });
    const show = (row: FinanceChange | null) =>
      row && {
        id: row.id,
        kind: row.kind,
        label: row.label,
        amount: row.amount === null ? null : Number(row.amount),
      };
    return { undo: show(undo), redo: show(redo) };
  }

  /** `id` is the change the admin was looking at, so a stale tab cannot undo another one. */
  async step(companyId: string, actorId: string, id: string, way: "undo" | "redo") {
    return this.locked(companyId, async (tx) => {
      if ((await this.available(companyId, tx))[way]?.id !== id) {
        throw new ConflictException("Not the latest change");
      }
      const change = await tx.financeChange.findUniqueOrThrow({ where: { id } });
      const swapped: KeptRow[] = [];
      for (const row of change.rows as unknown as KeptRow[]) {
        const where = { id: row.id, companyId };
        const [current] = await table(tx, row.model).findMany({ where });
        if (!current) throw new ConflictException("Row no longer exists");
        await table(tx, row.model).updateMany({ where, data: row.data });
        swapped.push({ ...row, data: plain(current) });
      }
      await tx.financeChange.update({
        where: { id },
        data: {
          rows: swapped as unknown as Prisma.InputJsonValue,
          undoneAt: way === "undo" ? new Date() : null,
          undoneBy: way === "undo" ? actorId : null,
        },
      });
      return { id };
    });
  }

  /** One accounts save at a time, so the recorded order is the real order. */
  private locked<T>(companyId: string, work: (tx: Tx) => Promise<T>) {
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`finance:${companyId}`}))`;
        return work(tx);
      },
      { maxWait: 10_000, timeout: 30_000 }
    );
  }
}
