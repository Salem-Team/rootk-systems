"use client";

import dynamic from "next/dynamic";
import { Sidebar } from "@/components/layout/sidebar";
import { Navbar } from "@/components/layout/navbar";
import { AppUpdateBanner } from "@/components/layout/app-update-banner";
import { UserViewBanner } from "@/components/layout/user-view-banner";
import {
  MobileBottomNav,
  MobileDrawer,
} from "@/components/layout/mobile-nav";
import { AuthGate } from "@/components/layout/auth-gate";
import { RoleRedirect } from "@/components/layout/role-redirect";
import { RouteProgress } from "@/components/layout/route-progress";
import { PreferenceSync } from "@/components/shared/preference-sync";
import { useCrmFollowUpReminders } from "@/hooks/use-crm-follow-up-reminders";
import { useUiStore } from "@/stores/ui-store";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";

/** Post-call prompt — only needed after tel: dials; keep out of the main shell chunk. */
const CrmPostCallHost = dynamic(
  () =>
    import("@/components/crm/crm-post-call-host").then((m) => m.CrmPostCallHost),
  { ssr: false }
);

const CrmIncomingCallHost = dynamic(
  () =>
    import("@/components/crm/crm-incoming-call-host").then(
      (m) => m.CrmIncomingCallHost
    ),
  { ssr: false }
);

/**
 * App chrome (sidebar + navbar). Page enter polish lives in PageTransition /
 * `.page-cascade` — do NOT wrap route children in Framer AnimatePresence+opacity
 * here: interrupted client navigations leave the main pane stuck at opacity 0
 * (white screen while chrome still works).
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const sidebarCollapsed = useUiStore((s) => s.sidebarCollapsed);
  const { t } = useTranslation();
  useCrmFollowUpReminders();

  return (
    <AuthGate>
      <PreferenceSync />
      <div className="min-h-dvh max-w-full overflow-x-clip bg-background">
        <a href="#main-content" className="skip-link">
          {t("a11y.skipToContent")}
        </a>
        <RouteProgress />
        <RoleRedirect />
        <Sidebar />
        <MobileDrawer />
        <div
          className={cn(
            "min-h-dvh min-w-0 max-w-full transition-[padding] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
            sidebarCollapsed ? "lg:ps-[72px]" : "lg:ps-[252px]"
          )}
        >
          <Navbar />
          <UserViewBanner />
          <AppUpdateBanner />
          <main
            id="main-content"
            tabIndex={-1}
            aria-label={t("a11y.mainContent")}
            className="min-w-0 max-w-full overflow-x-clip px-3 pb-[var(--mobile-nav-clearance)] pt-3 sm:px-4 sm:pt-5 md:px-6 md:pt-6 lg:px-8 lg:pb-12 lg:pt-7"
          >
            <div className="content-frame min-w-0 max-w-full">{children}</div>
          </main>
        </div>
        <MobileBottomNav />
        <CrmPostCallHost />
        <CrmIncomingCallHost />
      </div>
    </AuthGate>
  );
}
