"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App } from "@capacitor/app";
import { toast } from "sonner";
import { CrmIncomingCallDialog } from "@/components/crm/crm-incoming-call-dialog";
import { CrmIncomingCallEnable } from "@/components/crm/crm-incoming-call-enable";
import { useHasAnyPermission } from "@/hooks/use-permission";
import { useTranslation } from "@/hooks/use-translation";
import { businessTypeLabel } from "@/lib/crm/business-type-label";
import {
  buildIncomingCallerIndex,
  callerBudget,
  splitCallerRequest,
  matchIncomingCaller,
  type IncomingCallerCard,
  type IncomingCallerLabels,
  type IncomingCallerLead,
} from "@/lib/crm/incoming-caller";
import { displayCrmPhone } from "@/lib/crm/phone-links";
import { CRM_UPDATED_EVENT } from "@/lib/events";
import {
  activateIncomingCaller,
  cancelIncomingLeadNotification,
  consumePendingIncomingCall,
  dismissIncomingLeadCard,
  incomingCallerReady,
  incomingCallsSupported,
  listenForIncomingCalls,
  presentIncomingLeadCard,
  readIncomingCallReadiness,
  replayRecentIncomingCall,
  saveIncomingRings,
  startIncomingCallWatch,
  stopIncomingCallWatch,
  syncIncomingLeadCache,
  type IncomingCallReadiness,
} from "@/lib/native/incoming-call";
import { getCrmCallerCards, recordCrmLeadRing } from "@/services/crm/crm-calls.service";
import type { CrmCallerCard } from "@/types/crm";

type Translate = ReturnType<typeof useTranslation>["t"];

function tail(phone: string) {
  return phone.replace(/\D/g, "").slice(-9);
}

/** Card texts in the reader's language, shared by the cache, the live card and the dialog. */
function describe(card: CrmCallerCard, t: Translate, locale: string): IncomingCallerLead {
  const { lead, businessType, lastFeedback } = card;
  const date = lastFeedback
    ? new Intl.DateTimeFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
        day: "numeric",
        month: "short",
      }).format(new Date(lastFeedback.at))
    : "";
  const wanted = splitCallerRequest(lead.request ?? "");
  const field = businessType && businessTypeLabel(businessType, t);
  return {
    ...lead,
    request: wanted.request,
    budget: callerBudget(lead.budget ?? "", (tier) => t(`crm.requestBudget.budgetTiers.${tier}`)),
    industry: [...new Set([field, wanted.industry])].filter(Boolean).join(" - "),
    feedback: lastFeedback ? `${date}: ${lastFeedback.text}` : "",
  };
}

function cardLabels(t: Translate, locale: string): IncomingCallerLabels {
  return {
    rtl: locale === "ar",
    title: t("crm.call.incoming.title"),
    request: t("crm.call.incoming.request"),
    budget: t("crm.call.incoming.budget"),
    industry: t("crm.call.incoming.industry"),
    feedback: t("crm.call.incoming.feedback"),
    empty: t("crm.call.incoming.empty"),
    open: t("crm.call.incoming.open"),
    hide: t("crm.call.incoming.hide"),
  };
}

/**
 * While a client is ringing, show their last feedback, budget, request and industry.
 * The native layer matches a cached copy so it still works when the call
 * screen pauses the WebView.
 */
export function CrmIncomingCallHost() {
  const enabled = useHasAnyPermission([
    "crm.viewLeads",
    "crm.viewTeamLeads",
    "crm.viewOthersLeads",
  ]);
  const { t, locale } = useTranslation();
  const router = useRouter();
  const tRef = useRef(t);
  const localeRef = useRef(locale);
  const routerRef = useRef(router);
  tRef.current = t;
  localeRef.current = locale;
  routerRef.current = router;

  const recentRef = useRef<{ tail: string; at: number }>({ tail: "", at: 0 });
  const tokenRef = useRef(0);
  const syncRef = useRef<() => Promise<void>>(async () => undefined);
  const activatingRef = useRef(false);
  const askedRef = useRef(false);
  const [lead, setLead] = useState<IncomingCallerCard | null>(null);
  const [open, setOpen] = useState(false);
  const [enableOpen, setEnableOpen] = useState(false);
  const [activating, setActivating] = useState(false);
  const [readiness, setReadiness] = useState<IncomingCallReadiness | null>(null);

  const openLead = useCallback((leadId: string) => {
    setOpen(false);
    setLead(null);
    void dismissIncomingLeadCard();
    void cancelIncomingLeadNotification();
    routerRef.current.push(`/crm?lead=${encodeURIComponent(leadId)}`);
  }, []);

  const onActivate = useCallback(async () => {
    if (activatingRef.current) return;
    activatingRef.current = true;
    setActivating(true);
    try {
      const next = await activateIncomingCaller();
      await syncRef.current();
      setReadiness(next);
      setEnableOpen(!incomingCallerReady(next));
      if (incomingCallerReady(next)) {
        toast.success(tRef.current("crm.call.incoming.enabled"));
      }
    } finally {
      activatingRef.current = false;
      setActivating(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled || !incomingCallsSupported()) return;
    let cancelled = false;
    let detach: (() => void) | undefined;
    let detachApp: { remove: () => Promise<void> } | undefined;
    const recent = recentRef;

    async function syncCache() {
      const res = await getCrmCallerCards();
      if (cancelled || !res.success) return;
      const translate = tRef.current;
      const language = localeRef.current;
      await syncIncomingLeadCache(
        res.data.map((card) => describe(card, translate, language)),
        cardLabels(translate, language)
      );
    }

    async function reveal(number: string, force = false) {
      const digits = tail(number);
      if (digits.length < 7) return;
      const now = Date.now();
      if (!force && recent.current.tail === digits && now - recent.current.at < 8_000) return;
      recent.current = { tail: digits, at: now };
      const my = ++tokenRef.current;
      const res = await getCrmCallerCards(number);
      if (cancelled || my !== tokenRef.current) return;
      const match = res.success ? res.data[0] : undefined;
      if (!match) return;

      const labels = cardLabels(tRef.current, localeRef.current);
      const matched = describe(match, tRef.current, localeRef.current);
      const index = buildIncomingCallerIndex([matched], labels, displayCrmPhone);
      const card = matchIncomingCaller(index, number) ?? Object.values(index.byTail)[0];
      if (!card) return;
      await presentIncomingLeadCard({
        leadId: card.id,
        title: labels.title,
        name: card.name,
        phone: card.phone,
        company: card.company,
        requestLabel: labels.request,
        request: card.request,
        budgetLabel: labels.budget,
        budget: card.budget,
        industryLabel: labels.industry,
        industry: card.industry,
        feedbackLabel: labels.feedback,
        feedback: card.feedback,
        openLabel: labels.open,
        dismissLabel: labels.hide,
        rtl: labels.rtl,
      });
      if (cancelled || my !== tokenRef.current) return;
      setLead(card);
      setOpen(true);
    }

    syncRef.current = syncCache;

    async function refreshReadiness() {
      const next = await readIncomingCallReadiness();
      if (cancelled) return next;
      setReadiness(next);
      setEnableOpen(!incomingCallerReady(next));
      return next;
    }

    const onCrm = () => {
      void syncCache();
    };
    window.addEventListener(CRM_UPDATED_EVENT, onCrm);

    void (async () => {
      detach = await listenForIncomingCalls(
        (event) => {
          if (event.state === "offhook" || event.state === "idle") {
            void saveIncomingRings(recordCrmLeadRing);
            return;
          }
          if (event.state === "open" && event.leadId) {
            openLead(event.leadId);
            return;
          }
          if (
            (event.state === "ringing" || event.state === "recall") &&
            event.number
          ) {
            void reveal(event.number, event.state === "recall");
          }
        },
        (leadId) => openLead(leadId),
        () => {
          setOpen(false);
          setLead(null);
          void cancelIncomingLeadNotification();
        }
      );
      if (cancelled) {
        detach();
        return;
      }
      await startIncomingCallWatch();
      void syncCache();
      void saveIncomingRings(recordCrmLeadRing);
      const pending = await consumePendingIncomingCall();
      if (pending?.leadId && pending.state === "open") openLead(pending.leadId);
      else if (pending?.number) void reveal(pending.number, true);

      const appHandle = await App.addListener("appStateChange", ({ isActive }) => {
        if (!isActive) return;
        void syncCache();
        void saveIncomingRings(recordCrmLeadRing);
        void replayRecentIncomingCall();
        void refreshReadiness();
      });
      if (cancelled) {
        void appHandle.remove();
        return;
      }
      detachApp = appHandle;
      const ready = await refreshReadiness();
      if (cancelled || !ready || incomingCallerReady(ready) || askedRef.current) return;
      askedRef.current = true;
      activatingRef.current = true;
      setActivating(true);
      try {
        const next = await activateIncomingCaller();
        await syncCache();
        if (cancelled) return;
        setReadiness(next);
        setEnableOpen(!incomingCallerReady(next));
        if (incomingCallerReady(next)) {
          toast.success(tRef.current("crm.call.incoming.enabled"));
        }
      } finally {
        activatingRef.current = false;
        setActivating(false);
      }
    })();

    return () => {
      cancelled = true;
      detach?.();
      void detachApp?.remove();
      window.removeEventListener(CRM_UPDATED_EVENT, onCrm);
      void stopIncomingCallWatch();
    };
  }, [enabled, openLead]);

  return (
    <>
      <CrmIncomingCallEnable
        open={enableOpen}
        busy={activating}
        readiness={readiness}
        onOpenChange={setEnableOpen}
        onActivate={() => void onActivate()}
      />
      <CrmIncomingCallDialog
        lead={lead}
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) {
            setLead(null);
            void cancelIncomingLeadNotification();
            void dismissIncomingLeadCard();
          }
        }}
        onOpenLead={openLead}
      />
    </>
  );
}
