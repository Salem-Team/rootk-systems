import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { isProtectedAdminAccount } from "../common/protected-accounts";

/** Employee soft-delete flow, with protected-account and self-delete guards. */
@Injectable()
export class EmployeesRemoveService {
  constructor(private readonly prisma: PrismaService) {}

  async remove(companyId: string, actorId: string, id: string) {
    const current = await this.prisma.employee.findFirst({
      where: { id, companyId, deletedAt: null },
    });
    if (!current) throw new NotFoundException("Employee not found");

    const email = current.email.trim();
    const linkedUsers = await this.prisma.user.findMany({
      where: {
        companyId,
        deletedAt: null,
        OR: [
          { employeeId: id },
          ...(email
            ? [{ email: { equals: email, mode: "insensitive" as const } }]
            : []),
        ],
      },
      select: { id: true, role: true, email: true },
    });

    const linkedProtected = linkedUsers.some((u) =>
      isProtectedAdminAccount({
        employeeId: id,
        userId: u.id,
        email: u.email,
      })
    );
    if (
      linkedProtected ||
      isProtectedAdminAccount({
        employeeId: current.id,
        email: current.email,
      })
    ) {
      throw new ForbiddenException(
        "The system admin account cannot be deleted"
      );
    }

    const actor = await this.prisma.user.findFirst({
      where: { id: actorId, companyId },
      select: { employeeId: true, email: true },
    });
    if (
      actor?.employeeId === id ||
      (actor?.email &&
        actor.email.trim().toLowerCase() ===
          current.email.trim().toLowerCase())
    ) {
      throw new ForbiddenException("You cannot delete your own account");
    }

    const now = new Date();
    const removed = {
      deletedAt: now,
      isArchived: true,
      updatedBy: actorId,
      version: { increment: 1 },
    };
    await this.prisma.$transaction(async (tx) => {
      const userIds = linkedUsers.map((u) => u.id);

      if (userIds.length) {
        await tx.refreshToken.updateMany({
          where: { userId: { in: userIds }, revokedAt: null },
          data: { revokedAt: now },
        });
        // Access grants must not come back if this email is hired again.
        await tx.userPermissionOverride.deleteMany({
          where: { userId: { in: userIds } },
        });
        await tx.user.updateMany({
          where: { id: { in: userIds } },
          data: { ...removed, isActive: false },
        });
      }

      await tx.employee.update({
        where: { id },
        data: {
          ...removed,
          // Email and code are unique per company; free them for reuse.
          email: `${current.email}#deleted-${id}`,
          employeeCode: `${current.employeeCode}#deleted-${id}`,
        },
      });
    });

    return true;
  }
}
