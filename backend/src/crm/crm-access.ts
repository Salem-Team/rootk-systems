/** Actor identity + capability checks shared across all CRM domain services. */
import { ForbiddenException } from "@nestjs/common";
import { CrmStageCategory, type Prisma } from "@prisma/client";
import { isAdminRole, type AppRoleName } from "../common/roles";
import { canCrm, type CrmCapability } from "../lib/crm-policies";
import {
  resolveDataAccessScope,
  type DataAccessScope,
} from "../common/permissions-catalog";

export type Actor = {
  userId: string;
  role: AppRoleName;
  employeeId: string;
  permissions?: string[];
};

export function assertCap(actor: Actor, capability: CrmCapability) {
  if (!canCrm(actor.role, capability, actor.permissions)) {
    throw new ForbiddenException("You do not have permission for this action");
  }
}

export function crmLeadAccessScope(actor: Actor): DataAccessScope {
  return resolveDataAccessScope(
    actor.permissions,
    "crm.viewOthersLeads",
    "crm.viewTeamLeads",
    actor.role
  );
}

export function canViewOthersLeads(actor: Actor) {
  return crmLeadAccessScope(actor) === "all";
}

export function canInspectOtherOwners(actor: Actor) {
  return crmLeadAccessScope(actor) !== "own";
}

/** Lost leads are admin-only. Everyone else gets them filtered out of every lead read. */
export function hideLostLeads(actor: Actor): Prisma.CrmLeadWhereInput {
  if (isAdminRole(actor.role)) return {};
  return { NOT: { stage: { is: { category: CrmStageCategory.lost } } } };
}

export function ownerIdAllowed(
  ownerIds: string[] | null,
  ownerId: string | null | undefined
): boolean {
  if (ownerIds === null) return true;
  if (!ownerId) return false;
  return ownerIds.includes(ownerId);
}
