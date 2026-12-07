import { ForbiddenException } from "@nestjs/common";
import { AppRole } from "../common/roles";
import { hasPermissionId } from "../common/permissions-catalog";
import type { PrismaService } from "../prisma/prisma.service";

export async function listDirectReportIds(
  prisma: PrismaService,
  companyId: string,
  managerEmployeeId: string
): Promise<string[]> {
  if (!managerEmployeeId) return [];
  const rows = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      managerEmployeeIds: { has: managerEmployeeId },
    },
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

function canAssignCompanyWide(actor: {
  role: string;
  permissions?: readonly string[];
}): boolean {
  if (actor.role === AppRole.admin) return true;
  const permissions = actor.permissions;
  return (
    hasPermissionId("tasks.assign", permissions, actor.role) &&
    (hasPermissionId("tasks.viewAll", permissions, actor.role) ||
      hasPermissionId("team.viewAll", permissions, actor.role))
  );
}

export async function assertCanAssignToTeam(
  prisma: PrismaService,
  companyId: string,
  actor: {
    role: string;
    employeeId: string;
    permissions?: readonly string[];
  },
  assigneeIds: string[]
) {
  if (canAssignCompanyWide(actor)) return;
  if (!actor.employeeId || assigneeIds.length === 0) {
    throw new ForbiddenException("You can only assign work to your team");
  }
  const allowed = new Set(
    await listDirectReportIds(prisma, companyId, actor.employeeId)
  );
  // Team leads may include themselves on assigned work.
  allowed.add(actor.employeeId);
  if (assigneeIds.some((id) => !allowed.has(id))) {
    throw new ForbiddenException("You can only assign work to your team");
  }
}
