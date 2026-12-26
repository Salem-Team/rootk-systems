import type { ApiResponse } from "@/types";
import type { CrmLeadRing } from "@/types/crm";
import {
  buildIncomingCallerIndex,
  type IncomingCallerLabels,
  type IncomingCallerLead,
} from "@/lib/crm/incoming-caller";
import { displayCrmPhone } from "@/lib/crm/phone-links";
import { loadLocalNotifications } from "@/lib/native/local-notifications";
import { isNativeApp, nativePlatform } from "@/lib/native/platform";
import {
  rootkCallInsight,
  type IncomingCallEvent,
  type IncomingLeadCardInput,
} from "@/lib/native/call-insight";

const CHANNEL_ID = "crm_incoming_calls_v2";
const NOTIFICATION_ID = 420_001;

export function incomingCallsSupported(): boolean {
  return isNativeApp() && nativePlatform() === "android";
}

export type IncomingCallReadiness = {
  screening: boolean;
  overlay: boolean;
  phone: boolean;
  /** Android hides calls from saved contacts from us without this. */
  contacts: boolean;
  notifications: boolean;
};

const notReady: IncomingCallReadiness = {
  screening: false,
  overlay: false,
  phone: false,
  contacts: false,
  notifications: false,
};

export function incomingCallerReady(readiness: IncomingCallReadiness): boolean {
  return (
    readiness.screening &&
    readiness.overlay &&
    readiness.phone &&
    readiness.contacts &&
    readiness.notifications
  );
}

/** Older installs do not report it, and asking them again would never end. */
function contactsReadable(state: string | undefined): boolean {
  return state === undefined || state === "granted";
}

export async function ensureIncomingCallAccess(): Promise<void> {
  if (!incomingCallsSupported()) return;
  try {
    const current = await rootkCallInsight.checkPermissions();
    if (
      current.callLog !== "granted" ||
      current.phoneState !== "granted" ||
      !contactsReadable(current.contacts)
    ) {
      await rootkCallInsight.requestPermissions();
    }
  } catch {
    /* runtime permission UI unavailable */
  }
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin) return;
  try {
    const current = await plugin.checkPermissions();
    if (current.display === "granted") return;
    await plugin.requestPermissions();
  } catch {
    /* notification prompt unavailable */
  }
}

export async function readIncomingCallReadiness(): Promise<IncomingCallReadiness> {
  if (!incomingCallsSupported()) return notReady;
  const caps = await readIncomingCapabilities();
  let phone = false;
  let contacts = false;
  try {
    const perms = await rootkCallInsight.checkPermissions();
    phone = perms.callLog === "granted" && perms.phoneState === "granted";
    contacts = contactsReadable(perms.contacts);
  } catch {
    phone = false;
  }
  let notificationsGranted = false;
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (plugin) {
    try {
      const current = await plugin.checkPermissions();
      notificationsGranted = current.display === "granted";
    } catch {
      notificationsGranted = false;
    }
  }
  return {
    screening: caps.screening,
    overlay: caps.overlay,
    phone,
    contacts,
    notifications: notificationsGranted,
  };
}

/** Ask only for the grants still missing, in the order the system expects. */
export async function activateIncomingCaller(): Promise<IncomingCallReadiness> {
  await ensureIncomingCallAccess();
  const caps = await readIncomingCapabilities();
  if (!caps.screening) await askScreeningRole();
  const afterRole = await readIncomingCapabilities();
  if (!afterRole.overlay) await askOverlayPermission();
  return readIncomingCallReadiness();
}

export async function replayRecentIncomingCall(): Promise<void> {
  if (!incomingCallsSupported()) return;
  try {
    await rootkCallInsight.replayRecentIncoming();
  } catch {
    /* plugin not ready */
  }
}

export async function syncIncomingLeadCache(
  leads: IncomingCallerLead[],
  labels: IncomingCallerLabels
): Promise<void> {
  if (!incomingCallsSupported()) return;
  const index = buildIncomingCallerIndex(leads, labels, displayCrmPhone);
  try {
    await rootkCallInsight.syncIncomingLeads({
      index: JSON.stringify(index),
    });
  } catch {
    /* native index unavailable until the Android build includes it */
  }
}

let savingRings = false;

/** Send finished rings to the server. A ring stays on the phone until it is accepted. */
export async function saveIncomingRings(
  save: (ring: CrmLeadRing) => Promise<ApiResponse<unknown>>
): Promise<void> {
  if (!incomingCallsSupported() || savingRings) return;
  savingRings = true;
  try {
    const { rings } = await rootkCallInsight.getIncomingRings();
    for (const ring of rings) {
      const res = await save(ring);
      // Client deleted or moved to someone else: resending can never succeed.
      const refused = ["NOT_FOUND", "FORBIDDEN", "VALIDATION_ERROR"].includes(
        res.error?.code ?? ""
      );
      if (!res.success && !refused) break;
      await rootkCallInsight.removeIncomingRings({ ids: [ring.id] });
    }
  } catch {
    /* older install, or offline: retried on the next open */
  } finally {
    savingRings = false;
  }
}

export async function startIncomingCallWatch(): Promise<void> {
  if (!incomingCallsSupported()) return;
  await rootkCallInsight.startIncomingWatch();
}

export async function stopIncomingCallWatch(): Promise<void> {
  if (!incomingCallsSupported()) return;
  try {
    await rootkCallInsight.stopIncomingWatch();
  } catch {
    /* already stopped */
  }
}

export async function consumePendingIncomingCall(): Promise<IncomingCallEvent | null> {
  if (!incomingCallsSupported()) return null;
  try {
    const event = await rootkCallInsight.consumePendingIncoming();
    if (!event?.number && !event?.leadId) return null;
    return event;
  } catch {
    return null;
  }
}

export async function listenForIncomingCalls(
  onCall: (event: IncomingCallEvent) => void,
  onOpenLead: (leadId: string) => void,
  onDismiss: () => void
): Promise<() => void> {
  if (!incomingCallsSupported()) return () => undefined;
  const incoming = await rootkCallInsight.addListener("incomingCall", onCall);
  const open = await rootkCallInsight.addListener("openIncomingLead", (event) => {
    const leadId = event.leadId?.trim();
    if (leadId) onOpenLead(leadId);
  });
  const dismissed = await rootkCallInsight.addListener("incomingCardDismissed", onDismiss);
  return () => {
    void incoming.remove();
    void open.remove();
    void dismissed.remove();
  };
}

export async function readIncomingCapabilities(): Promise<{
  overlay: boolean;
  screening: boolean;
}> {
  if (!incomingCallsSupported()) return { overlay: false, screening: false };
  try {
    return await rootkCallInsight.incomingCapabilities();
  } catch {
    return { overlay: false, screening: false };
  }
}

export async function askOverlayPermission(): Promise<boolean> {
  if (!incomingCallsSupported()) return false;
  try {
    const result = await rootkCallInsight.requestOverlayPermission();
    return result.granted === true;
  } catch {
    return false;
  }
}

export async function askScreeningRole(): Promise<boolean> {
  if (!incomingCallsSupported()) return false;
  try {
    const result = await rootkCallInsight.requestScreeningRole();
    return result.granted === true;
  } catch {
    return false;
  }
}

export async function presentIncomingLeadCard(
  input: IncomingLeadCardInput
): Promise<boolean> {
  if (!incomingCallsSupported()) return false;
  try {
    const result = await rootkCallInsight.showIncomingLeadCard(input);
    return result.shown === true;
  } catch {
    return false;
  }
}

export async function dismissIncomingLeadCard(): Promise<void> {
  if (!incomingCallsSupported()) return;
  try {
    await rootkCallInsight.hideIncomingLeadCard();
  } catch {
    /* overlay already gone */
  }
}

export async function notifyIncomingLead(input: {
  leadId: string;
  title: string;
  body: string;
}): Promise<void> {
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin) return;
  try {
    const current = await plugin.checkPermissions();
    if (current.display !== "granted") {
      const next = await plugin.requestPermissions();
      if (next.display !== "granted") return;
    }
    await plugin.createChannel({
      id: CHANNEL_ID,
      name: "Incoming CRM calls",
      description: "Who is calling, what they need, and their budget",
      importance: 5,
      visibility: 1,
      vibration: true,
    });
    await plugin.schedule({
      notifications: [
        {
          id: NOTIFICATION_ID,
          title: input.title,
          body: input.body,
          channelId: CHANNEL_ID,
          schedule: { at: new Date(Date.now() + 250) },
          extra: { leadId: input.leadId, kind: "incoming" },
        },
      ],
    });
  } catch {
    /* notifications are a fallback */
  }
}

export async function cancelIncomingLeadNotification(): Promise<void> {
  const plugin = (await loadLocalNotifications())?.LocalNotifications;
  if (!plugin) return;
  try {
    await plugin.cancel({ notifications: [{ id: NOTIFICATION_ID }] });
  } catch {
    /* already gone */
  }
}
