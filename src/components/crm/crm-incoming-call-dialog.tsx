"use client";

import { Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useTranslation } from "@/hooks/use-translation";
import { BidiText } from "@/components/shared/bidi-text";
import type { IncomingCallerCard } from "@/lib/crm/incoming-caller";

interface CrmIncomingCallDialogProps {
  lead: IncomingCallerCard | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenLead: (leadId: string) => void;
}

/** In-app card: who is calling, their last feedback, budget, request and industry. */
export function CrmIncomingCallDialog({
  lead,
  open,
  onOpenChange,
  onOpenLead,
}: CrmIncomingCallDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog open={open && Boolean(lead)} onOpenChange={onOpenChange}>
      <DialogContent className="overflow-hidden sm:max-w-md">
        <DialogHeader>
          <DialogDescription className="text-xs font-semibold uppercase tracking-wide text-primary">
            {t("crm.call.incoming.title")}
          </DialogDescription>
          <DialogTitle className="text-xl leading-snug">
            {lead?.name || t("crm.call.incoming.title")}
          </DialogTitle>
        </DialogHeader>
        {lead ? (
          <DialogBody className="space-y-3">
            <p className="flex items-center gap-2 text-sm text-muted-foreground" dir="ltr">
              <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden />
              {lead.phone}
            </p>
            {lead.company ? (
              <p className="text-sm text-foreground">{lead.company}</p>
            ) : null}
            <div className="rounded-xl border border-border/70 bg-muted/50 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">
                {t("crm.call.incoming.feedback")}
              </p>
              <p className="mt-1 text-sm font-medium leading-relaxed">
                <BidiText text={lead.feedback} />
              </p>
            </div>
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2.5">
              <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
                {t("crm.call.incoming.budget")}
              </p>
              <p className="mt-1 text-lg font-semibold leading-snug text-foreground">
                <BidiText text={lead.budget} />
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/50 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">
                {t("crm.call.incoming.request")}
              </p>
              <p className="mt-1 text-sm font-medium leading-relaxed">
                <BidiText text={lead.request} />
              </p>
            </div>
            <div className="rounded-xl border border-border/70 bg-muted/50 px-3 py-2.5">
              <p className="text-xs text-muted-foreground">
                {t("crm.call.incoming.industry")}
              </p>
              <p className="mt-1 text-sm font-medium leading-relaxed">
                <BidiText text={lead.industry} />
              </p>
            </div>
          </DialogBody>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            {t("crm.call.incoming.hide")}
          </Button>
          <Button
            disabled={!lead}
            onClick={() => {
              if (lead) onOpenLead(lead.id);
            }}
          >
            {t("crm.call.incoming.open")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
