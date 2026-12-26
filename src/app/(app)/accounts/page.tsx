"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AccountsWorkspace } from "@/components/accounts/accounts-workspace";
import { PageTransition } from "@/components/shared/page-transition";
import { isProtectedAdminAccount } from "@/lib/protected-accounts";
import { useSessionStore } from "@/stores/session-store";

export default function AccountsPage() {
  const router = useRouter();
  const user = useSessionStore((s) => s.user);
  const allowed = isProtectedAdminAccount({
    userId: user.id,
    employeeId: user.employeeId,
    email: user.email,
  });

  useEffect(() => {
    if (!allowed) router.replace("/dashboard");
  }, [allowed, router]);

  if (!allowed) return null;

  return (
    <PageTransition cascade={false}>
      <AccountsWorkspace />
    </PageTransition>
  );
}
