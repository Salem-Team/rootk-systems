import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import type { JwtPayload } from "../common/decorators/current-user";
import { isProtectedAdminAccount } from "../common/protected-accounts";

/** Only the system admin, signed in directly — not another admin viewing as them. */
@Injectable()
export class SystemAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context.switchToHttp().getRequest<{ user?: JwtPayload }>();
    if (
      !user ||
      user.impersonatorId ||
      !isProtectedAdminAccount({ userId: user.sub, employeeId: user.employeeId })
    ) {
      throw new ForbiddenException("System admin only");
    }
    return true;
  }
}
