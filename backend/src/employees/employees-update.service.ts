import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { EmployeeStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { mapEmployee, parseDate } from "../common/mappers";
import { hashPassword } from "../auth/password.util";
import { userHasPermission } from "../common/permissions";
import type { JwtPayload } from "../common/decorators/current-user";
import { isProtectedAdminAccount } from "../common/protected-accounts";
import { withAdminVisiblePassword } from "../common/user-password-preview";
import {
  parseWhatsappAccountsInput,
  withWhatsappAccounts,
} from "../lib/whatsapp-accounts";
import { assertOptionalPassword } from "./employees-validators";
import { resolveManagerAssignment } from "./employees-manager";

function loginActiveForStatus(status: EmployeeStatus | string): boolean {
  return status !== "inactive";
}

/** Employee update flow, including keeping the linked login account in sync. */
@Injectable()
export class EmployeesUpdateService {
  constructor(private readonly prisma: PrismaService) {}

  private async syncLinkedLoginAccess(
    companyId: string,
    employeeId: string,
    actorId: string,
    status: EmployeeStatus | string
  ) {
    const linkedUser = await this.prisma.user.findFirst({
      where: { companyId, employeeId, deletedAt: null },
    });
    if (!linkedUser) return;

    const nextActive = loginActiveForStatus(status);
    if (linkedUser.isActive === nextActive) return;

    await this.prisma.user.update({
      where: { id: linkedUser.id },
      data: {
        isActive: nextActive,
        updatedBy: actorId,
        version: { increment: 1 },
      },
    });

    if (!nextActive) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: linkedUser.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
  }

  async update(
    companyId: string,
    actorId: string,
    id: string,
    body: Record<string, unknown>
  ) {
    const current = await this.prisma.employee.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!current) throw new NotFoundException("Employee not found");

    const password =
      typeof body.password === "string" ? body.password.trim() : undefined;
    assertOptionalPassword(password);

    const nextEmail =
      typeof body.email === "string" ? body.email.trim() : undefined;
    const nextName =
      typeof body.name === "string" ? body.name.trim() : undefined;

    const hasManagerPatch =
      "managerEmployeeIds" in body ||
      "managerEmployeeId" in body ||
      "manager" in body;
    const manager = hasManagerPatch
      ? await resolveManagerAssignment(this.prisma, companyId, id, body)
      : null;

    const row = await this.prisma.employee.update({
      where: { id },
      data: {
        name: nextName,
        email: nextEmail,
        department: body.department as string | undefined,
        position: body.position as string | undefined,
        location: body.location as string | undefined,
        phone: body.phone as string | undefined,
        ...(manager
          ? {
              managerName: manager.managerName,
              managerEmployeeIds: manager.managerEmployeeIds,
            }
          : {}),
        employeeCode: body.employeeId as string | undefined,
        joinDate: body.joinDate ? parseDate(String(body.joinDate)) : undefined,
        status: body.status as EmployeeStatus | undefined,
        updatedBy: actorId,
        version: { increment: 1 },
      },
    });

    const linkedUser = await this.prisma.user.findFirst({
      where: {
        companyId,
        employeeId: id,
        deletedAt: null,
      },
    });
    if (linkedUser) {
      const nextStatus = (body.status as EmployeeStatus | undefined) ?? row.status;
      const userPatch: Prisma.UserUpdateInput = {
        updatedBy: actorId,
        version: { increment: 1 },
        isActive: loginActiveForStatus(nextStatus),
      };
      if (nextEmail) userPatch.email = nextEmail.toLowerCase();
      if (nextName) {
        userPatch.displayName = nextName;
        const initials = nextName
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 2)
          .map((p) => p[0]?.toUpperCase() ?? "")
          .join("");
        if (initials) userPatch.initials = initials;
      }
      if (password) {
        userPatch.passwordHash = hashPassword(password);
        userPatch.metadata = withAdminVisiblePassword(
          linkedUser.metadata,
          password
        );
      }
      await this.prisma.user.update({
        where: { id: linkedUser.id },
        data: userPatch,
      });
      if (password || !loginActiveForStatus(nextStatus)) {
        await this.prisma.refreshToken.updateMany({
          where: { userId: linkedUser.id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }

    return mapEmployee(row);
  }

  async updateStatus(
    companyId: string,
    actorId: string,
    id: string,
    status: string
  ) {
    const current = await this.prisma.employee.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!current) throw new NotFoundException("Employee not found");

    if (
      status === "inactive" &&
      isProtectedAdminAccount({
        employeeId: current.id,
        email: current.email,
      })
    ) {
      throw new ForbiddenException("The system admin account cannot be disabled");
    }

    if (
      status !== "active" &&
      status !== "inactive" &&
      status !== "on_leave"
    ) {
      throw new BadRequestException("Invalid employee status");
    }

    const row = await this.prisma.employee.update({
      where: { id },
      data: {
        status: status as EmployeeStatus,
        updatedBy: actorId,
        version: { increment: 1 },
      },
    });
    await this.syncLinkedLoginAccess(companyId, id, actorId, row.status);
    return mapEmployee(row);
  }

  async updateWhatsappAccounts(
    companyId: string,
    actor: JwtPayload | undefined,
    id: string,
    body: unknown
  ) {
    if (!actor?.sub) throw new UnauthorizedException("Authentication required");
    const canEdit = userHasPermission(actor, "employees.edit");
    const isSelf = Boolean(actor.employeeId) && actor.employeeId === id;
    if (!canEdit && !isSelf) {
      throw new ForbiddenException("You do not have permission for this action");
    }

    const parsed = parseWhatsappAccountsInput(body);
    if (!parsed.ok) {
      throw new BadRequestException(
        parsed.reason === "phone"
          ? "Each WhatsApp account needs a valid phone number"
          : parsed.reason === "label"
            ? "Each WhatsApp account needs a name"
            : "Invalid WhatsApp accounts"
      );
    }

    const current = await this.prisma.employee.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!current) throw new NotFoundException("Employee not found");

    const row = await this.prisma.employee.update({
      where: { id },
      data: {
        metadata: withWhatsappAccounts(
          current.metadata,
          parsed.accounts
        ) as Prisma.InputJsonValue,
        updatedBy: actor.sub,
        version: { increment: 1 },
      },
    });
    return mapEmployee(row);
  }
}
