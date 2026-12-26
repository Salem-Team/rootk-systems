import { isNativeApp } from "@/lib/native/platform";

type LocalNotificationsModule = typeof import("@capacitor/local-notifications");
export type LocalNotificationsPlugin = LocalNotificationsModule["LocalNotifications"];

let modulePromise: Promise<LocalNotificationsModule | null> | null = null;

/**
 * Resolves the module, never the plugin: a Capacitor plugin is a Proxy that
 * answers to `.then`, so a promise resolved with it hangs forever.
 */
export async function loadLocalNotifications(): Promise<LocalNotificationsModule | null> {
  if (!isNativeApp()) return null;
  modulePromise ??= import("@capacitor/local-notifications").catch(() => null);
  return modulePromise;
}
