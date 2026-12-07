import {
  deleteEmployeeRemote,
  patchEmployee,
  patchEmployeeStatus,
  patchEmployeeWhatsappAccounts,
  postEmployee,
} from "@/api/employees.api";
import type { CreateEmployeeInput, UpdateEmployeeInput } from "@/api/contracts";
import { isApiMode } from "@/lib/env";
import { hasPermissionId } from "@/constants/permissions";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/lib/errors";
import {
  parseWhatsappAccountsInput,
  withWhatsappAccounts,
  type WhatsappAccount,
} from "@/lib/whatsapp-accounts";
import { createAuditFields, touchEntity } from "@/lib/entity";
import { createId } from "@/lib/id";
import { employeeRepository } from "@/repositories";
import {
  createEmployeeSchema,
  updateEmployeeSchema,
  updateEmployeeStatusSchema,
} from "@/schemas";
import { fromError, ok } from "@/services/api-result";
import {
  getSessionUserId,
  getWorkEmployeeId,
  useSessionStore,
} from "@/stores/session-store";
import type { ApiResponse, Employee, EmployeeStatus } from "@/types";
import { emptyEmployee } from "./employees-service-helpers";

/** POST /employees */
export async function createEmployee(
  input: CreateEmployeeInput
): Promise<ApiResponse<Employee>> {
  if (isApiMode()) return postEmployee(input);
  try {
    const parsed = createEmployeeSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid employee payload",
        parsed.error.flatten()
      );
    }
    const actor = getSessionUserId();
    const data = parsed.data;
    const existing = await employeeRepository.list();
    const emailTaken = existing.some(
      (e) => e.email.toLowerCase() === data.email.trim().toLowerCase()
    );
    if (emailTaken) {
      throw new ConflictError("An employee with this email already exists");
    }
    if (data.employeeId) {
      const codeTaken = existing.some(
        (e) => e.employeeId.toLowerCase() === data.employeeId!.trim().toLowerCase()
      );
      if (codeTaken) {
        throw new ConflictError("Employee ID is already in use");
      }
    }
    const employee: Employee = {
      id: createId("emp"),
      employeeId: data.employeeId ?? `RK-${Date.now().toString().slice(-6)}`,
      name: data.name,
      email: data.email,
      phone: data.phone ?? "",
      department: data.department,
      position: data.position,
      status: data.status ?? "active",
      joinDate: data.joinDate,
      location: data.location ?? "",
      manager: data.manager,
      managerEmployeeId: (data.managerEmployeeIds ?? []).filter(Boolean)[0] ?? data.managerEmployeeId,
      managerEmployeeIds:
        data.managerEmployeeIds ??
        (data.managerEmployeeId ? [data.managerEmployeeId] : []),
      ...createAuditFields(actor),
    };
    const created = await employeeRepository.create(employee);
    const { provisionLocalEmployeeAccount } = await import(
      "@/services/auth.service"
    );
    await provisionLocalEmployeeAccount({
      employeeId: created.id,
      email: created.email,
      name: created.name,
      password: data.password,
      actorId: actor,
    });
    try {
      const { ensureSalaryProfileForEmployee } = await import(
        "@/services/payroll.service"
      );
      await ensureSalaryProfileForEmployee({
        employeeId: created.id,
        joiningDate: created.joinDate,
      });
    } catch {
      /* salary profile is best-effort in local demo */
    }
    const { notifyEmployeeCreated } = await import(
      "@/services/notification.service"
    );
    void notifyEmployeeCreated({
      employeeId: created.id,
      name: created.name,
      actorId: actor,
    });
    return ok(created, "Employee created");
  } catch (error) {
    return fromError(error, emptyEmployee());
  }
}

/** PATCH /employees/:id */
export async function updateEmployee(
  id: string,
  input: UpdateEmployeeInput
): Promise<ApiResponse<Employee>> {
  if (isApiMode()) return patchEmployee(id, input);
  try {
    const parsed = updateEmployeeSchema.safeParse(input);
    if (!parsed.success) {
      throw new ValidationError(
        "Invalid employee update",
        parsed.error.flatten()
      );
    }
    const actor = getSessionUserId();
    const { password, ...rest } = parsed.data;
    const previous = await employeeRepository.findById(id);
    if (!previous) throw new NotFoundError("Employee not found");
    const hasManagerPatch =
      rest.managerEmployeeIds !== undefined ||
      rest.managerEmployeeId !== undefined ||
      rest.manager !== undefined;
    const nextManagerIds = hasManagerPatch
      ? [
          ...new Set(
            (rest.managerEmployeeIds ??
              (rest.managerEmployeeId ? [rest.managerEmployeeId] : [])
            )
              .map((item) => item.trim())
              .filter(Boolean)
          ),
        ]
      : undefined;
    if (nextManagerIds?.includes(id)) {
      throw new ValidationError("An employee cannot be their own manager");
    }
    const updated = await employeeRepository.mutate(id, (current) =>
      touchEntity(current, actor, {
        ...rest,
        phone: rest.phone ?? current.phone,
        location: rest.location ?? current.location,
        ...(nextManagerIds
          ? {
              managerEmployeeIds: nextManagerIds,
              managerEmployeeId: nextManagerIds[0],
            }
          : {}),
      })
    );
    if (!updated) throw new NotFoundError("Employee not found");

    const nextEmail = updated.email.trim().toLowerCase();
    const prevEmail = previous.email.trim().toLowerCase();
    if (password) {
      const { resetLocalEmployeePassword } = await import(
        "@/services/auth.service"
      );
      const { removeLocalCredential } = await import(
        "@/lib/local-credentials"
      );
      if (prevEmail !== nextEmail) removeLocalCredential(prevEmail);
      await resetLocalEmployeePassword(nextEmail, password);
    } else if (prevEmail !== nextEmail) {
      const {
        getLocalCredential,
        setLocalCredential,
        removeLocalCredential,
      } = await import("@/lib/local-credentials");
      const existing = getLocalCredential(prevEmail);
      if (existing) {
        setLocalCredential(nextEmail, existing);
        removeLocalCredential(prevEmail);
      }
    }

    // Keep login account + permissions list in sync with employee profile.
    const { userRepository } = await import("@/repositories");
    const linkedAccounts = await userRepository.findLinkedToEmployee(
      id,
      previous.email
    );
    for (const account of linkedAccounts) {
      const displayName = updated.name.trim();
      await userRepository.update(account.id, {
        ...account,
        email: nextEmail,
        displayName: displayName || account.displayName,
        firstName:
          displayName.split(/\s+/)[0] || account.firstName,
        updatedAt: new Date().toISOString(),
        updatedBy: actor,
        version: account.version + 1,
      });
    }

    return ok(updated, "Employee updated");
  } catch (error) {
    return fromError(error, emptyEmployee());
  }
}

/** PATCH /employees/:id/whatsapp-accounts */
export async function updateEmployeeWhatsappAccounts(
  id: string,
  accounts: WhatsappAccount[]
): Promise<ApiResponse<Employee>> {
  if (isApiMode()) return patchEmployeeWhatsappAccounts(id, accounts);
  try {
    const session = useSessionStore.getState();
    const canEdit = hasPermissionId(
      "employees.edit",
      session.permissions,
      session.role
    );
    const isSelf = getWorkEmployeeId() === id;
    if (!canEdit && !isSelf) {
      throw new ForbiddenError("You do not have permission for this action");
    }
    const parsed = parseWhatsappAccountsInput({ accounts });
    if (!parsed.ok) {
      throw new ValidationError(
        parsed.reason === "phone"
          ? "Each WhatsApp account needs a valid phone number"
          : parsed.reason === "label"
            ? "Each WhatsApp account needs a name"
            : "Invalid WhatsApp accounts"
      );
    }
    const actor = getSessionUserId();
    const updated = await employeeRepository.mutate(id, (current) => {
      const metadata = withWhatsappAccounts(current.metadata, parsed.accounts);
      return touchEntity(current, actor, {
        metadata,
        whatsappAccounts: parsed.accounts,
      });
    });
    if (!updated) throw new NotFoundError("Employee not found");
    return ok(updated, "WhatsApp accounts updated");
  } catch (error) {
    return fromError(error, emptyEmployee());
  }
}

/** PATCH /employees/:id/status */
export async function updateEmployeeStatus(
  id: string,
  status: EmployeeStatus
): Promise<ApiResponse<Employee>> {
  if (isApiMode()) return patchEmployeeStatus(id, status);
  try {
    const parsed = updateEmployeeStatusSchema.safeParse({ status });
    if (!parsed.success) {
      throw new ValidationError("Invalid employee status", parsed.error.flatten());
    }

    const { isProtectedAdminAccount } = await import(
      "@/lib/protected-accounts"
    );
    const existing = await employeeRepository.findById(id);
    if (!existing) throw new NotFoundError("Employee not found");
    if (
      parsed.data.status === "inactive" &&
      isProtectedAdminAccount({
        employeeId: existing.id,
        email: existing.email,
      })
    ) {
      throw new ForbiddenError("The system admin account cannot be disabled");
    }

    const updated = await employeeRepository.mutate(id, (current) =>
      touchEntity(current, getSessionUserId(), { status: parsed.data.status })
    );

    if (!updated) throw new NotFoundError("Employee not found");

    const { userRepository } = await import("@/repositories");
    const linked = await userRepository.findLinkedToEmployee(
      updated.id,
      updated.email
    );
    const loginActive = parsed.data.status !== "inactive";
    for (const account of linked) {
      if (account.isActive === loginActive) continue;
      await userRepository.mutate(account.id, (current) =>
        touchEntity(current, getSessionUserId(), { isActive: loginActive })
      );
    }

    const { notifyEmployeeStatusChanged } = await import(
      "@/services/notification.service"
    );
    void notifyEmployeeStatusChanged({
      employeeId: updated.id,
      name: updated.name,
      status: updated.status,
      actorId: getSessionUserId(),
    });
    return ok(updated, "Employee status updated");
  } catch (error) {
    return fromError(error, emptyEmployee());
  }
}

/** DELETE /employees/:id — hard delete from DB / local store. */
export async function deleteEmployee(
  id: string
): Promise<ApiResponse<boolean>> {
  if (isApiMode()) return deleteEmployeeRemote(id);
  try {
    const employee = await employeeRepository.findById(id);
    if (!employee) throw new NotFoundError("Employee not found");

    const { userRepository } = await import("@/repositories");
    const { permissionsRepository } = await import(
      "@/repositories/permissions.repository"
    );
    const { userPreferencesRepository } = await import(
      "@/repositories/user-preferences.repository"
    );
    const { removeLocalCredential } = await import(
      "@/lib/local-credentials"
    );
    const { isProtectedAdminAccount } = await import(
      "@/lib/protected-accounts"
    );
    const linkedAccounts = await userRepository.findLinkedToEmployee(
      employee.id,
      employee.email
    );
    if (
      isProtectedAdminAccount({
        employeeId: employee.id,
        userId: linkedAccounts[0]?.id,
        email: employee.email,
      }) ||
      linkedAccounts.some((account) =>
        isProtectedAdminAccount({
          employeeId: employee.id,
          userId: account.id,
          email: account.email,
        })
      )
    ) {
      throw new ForbiddenError("The system admin account cannot be deleted");
    }
    const sessionEmployeeId = getWorkEmployeeId();
    const sessionEmail = (
      useSessionStore.getState().user.email ?? ""
    ).trim().toLowerCase();
    if (
      employee.id === sessionEmployeeId ||
      employee.email.trim().toLowerCase() === sessionEmail ||
      linkedAccounts.some(
        (account) => account.email.trim().toLowerCase() === sessionEmail
      )
    ) {
      throw new ForbiddenError("You cannot delete your own account");
    }

    for (const account of linkedAccounts) {
      await permissionsRepository.deleteForUser(account.id);
      await userPreferencesRepository.deleteForUser(account.id);
      await userRepository.delete(account.id, false);
      removeLocalCredential(account.email);
    }
    removeLocalCredential(employee.email);

    const removed = await employeeRepository.delete(id, false);
    if (!removed) throw new NotFoundError("Employee not found");
    return ok(true, "Employee deleted");
  } catch (error) {
    return fromError(error, false);
  }
}
