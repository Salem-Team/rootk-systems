"use client";

import { useEffect, useState } from "react";
import { App } from "@capacitor/app";
import { Download, X } from "lucide-react";
import { useTranslation } from "@/hooks/use-translation";
import { fetchAndroidAppRelease, type AndroidAppRelease } from "@/lib/app-release";
import { nativePlatform } from "@/lib/native/platform";

/** Shown inside an installed Android app that is older than the published one. */
export function AppUpdateBanner() {
  const { t } = useTranslation();
  const [release, setRelease] = useState<AndroidAppRelease | null>(null);

  useEffect(() => {
    if (nativePlatform() !== "android") return;
    void Promise.all([App.getInfo(), fetchAndroidAppRelease()])
      .then(([installed, latest]) => {
        if (latest && Number(installed.build) < latest.versionCode) setRelease(latest);
      })
      .catch(() => undefined);
  }, []);

  if (!release) return null;

  // The in-app web view cannot download files and keeps links to its own host.
  // The trailing dot is the same server, but makes Android open the real browser.
  const url = `https://${window.location.hostname}.${release.url}`;

  return (
    <div
      role="status"
      className="flex items-center gap-2 border-b border-primary/20 bg-primary/10 px-3 py-2 sm:px-4 md:px-6 lg:px-8"
    >
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug">
          {t("auth.updateAvailable", { version: release.versionName })}
        </p>
        <p className="mt-0.5 text-[11px] text-muted-foreground">{t("auth.updateHint")}</p>
      </div>
      <a
        href={url}
        className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-primary px-3 text-[13px] font-semibold text-primary-foreground"
      >
        <Download className="h-4 w-4" aria-hidden />
        {t("auth.updateApp")}
      </a>
      <button
        type="button"
        aria-label={t("auth.updateLater")}
        onClick={() => setRelease(null)}
        className="inline-flex h-11 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}
