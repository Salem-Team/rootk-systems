import { Capacitor } from "@capacitor/core";
import { postPushDevice, postRemovePushDevice } from "@/api/notifications.api";
import { isApiMode } from "@/lib/env";
import { emitNotificationsUpdated } from "@/lib/events";
import { isNativeApp, nativePlatform } from "@/lib/native/platform";
import { resolveNotificationHref } from "@/lib/notification-href";
import type { AppNotification } from "@/types";

/** Must match CHANNEL_ID in backend/src/notifications/push.service.ts. */
const CHANNEL_ID = "rootk_alerts";
const TOKEN_KEY = "rootk.push.token";

/** True when the server can reach this phone, so on-device copies are not needed. */
export function pushIsActive(): boolean {
  return isNativeApp() && Boolean(window.localStorage.getItem(TOKEN_KEY));
}

/**
 * Register this phone for the signed-in user and listen for alerts.
 * Older installs lack the plugin and keep using on-device reminders.
 */
export async function startPushNotifications(
  onOpen: (detail: { href?: string; notificationId?: string }) => void
): Promise<() => void> {
  if (!isApiMode() || !isNativeApp() || !Capacitor.isPluginAvailable("PushNotifications")) {
    return () => undefined;
  }
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const handles = await Promise.all([
    PushNotifications.addListener("registration", async ({ value }) => {
      const res = await postPushDevice(value, nativePlatform());
      if (res.success && res.data.registered) window.localStorage.setItem(TOKEN_KEY, value);
      else window.localStorage.removeItem(TOKEN_KEY);
    }),
    PushNotifications.addListener("registrationError", () => {
      window.localStorage.removeItem(TOKEN_KEY);
    }),
    PushNotifications.addListener("pushNotificationReceived", () => {
      emitNotificationsUpdated();
    }),
    PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
      const data = notification.data as Partial<AppNotification> & { notificationId?: string };
      onOpen({
        notificationId: data.notificationId,
        href: resolveNotificationHref({
          href: data.href,
          entityType: data.entityType,
          entityId: data.entityId,
          category: data.category ?? "system",
        }),
      });
    }),
  ]);

  let { receive } = await PushNotifications.checkPermissions();
  if (receive !== "granted" && receive !== "denied") {
    receive = (await PushNotifications.requestPermissions()).receive;
  }
  if (receive === "granted") {
    if (nativePlatform() === "android") {
      await PushNotifications.createChannel({
        id: CHANNEL_ID,
        name: "ROOTK",
        description: "Tasks, customers, attendance and requests",
        importance: 5,
        visibility: 1,
        vibration: true,
      });
    }
    await PushNotifications.register();
  } else {
    window.localStorage.removeItem(TOKEN_KEY);
  }
  return () => {
    for (const handle of handles) void handle.remove();
  };
}

/** Call before the session ends, while the request can still be signed. */
export async function stopPushNotifications(): Promise<void> {
  if (!pushIsActive()) return;
  const token = window.localStorage.getItem(TOKEN_KEY)!;
  window.localStorage.removeItem(TOKEN_KEY);
  await postRemovePushDevice(token, nativePlatform());
}
