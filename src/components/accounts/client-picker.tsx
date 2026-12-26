"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { CheckCircle2, UserRound } from "lucide-react";
import { financeApi } from "@/api/finance.api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTranslation } from "@/hooks/use-translation";
import { cn } from "@/lib/utils";
import type { FinanceClient } from "@/types/finance";

export interface PickedClient {
  leadId: string | null;
  name: string;
}

const MAX_SHOWN = 30;

/** Searches signed CRM clients; a name that is not there can still be typed. */
export function ClientPicker({
  value,
  onChange,
}: {
  value: PickedClient;
  onChange: (value: PickedClient) => void;
}) {
  const { t, dir } = useTranslation();
  const [clients, setClients] = useState<FinanceClient[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    let mounted = true;
    void financeApi.clients().then((res) => {
      if (!mounted) return;
      setClients(res.data);
      setFailed(!res.success);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const query = value.leadId ? "" : value.name.trim().toLowerCase();
  const matches = (clients ?? [])
    .filter((client) =>
      `${client.name} ${client.companyName} ${client.phone}`.toLowerCase().includes(query)
    )
    .slice(0, MAX_SHOWN);

  function choose(client: FinanceClient) {
    onChange({ leadId: client.id, name: client.name });
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((index) =>
        matches.length ? (index + step + matches.length) % matches.length : 0
      );
    } else if (event.key === "Enter" && open && matches[active]) {
      event.preventDefault();
      choose(matches[active]);
    } else if (event.key === "Escape" && open) {
      // Close the list only, not the whole dialog.
      event.stopPropagation();
      event.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    }
  }

  const showList = open && matches.length > 0;

  return (
    <div className="space-y-2">
      <Label htmlFor="accounts-client">{t("accounts.client")}</Label>
      <Input
        id="accounts-client"
        role="combobox"
        aria-expanded={showList}
        aria-controls="accounts-client-list"
        aria-autocomplete="list"
        aria-activedescendant={showList ? `accounts-client-${active}` : undefined}
        autoComplete="off"
        dir={value.name ? undefined : dir}
        placeholder={t("accounts.clientSearch")}
        maxLength={160}
        required
        value={value.name}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        onChange={(event) => {
          onChange({ leadId: null, name: event.target.value });
          setActive(0);
          setOpen(true);
        }}
      />
      {showList ? (
        <ul
          id="accounts-client-list"
          role="listbox"
          aria-label={t("accounts.client")}
          className="max-h-52 overflow-y-auto rounded-xl border border-border bg-popover p-1 shadow-md"
        >
          {matches.map((client, index) => (
            <li
              key={client.id}
              id={`accounts-client-${index}`}
              role="option"
              aria-selected={client.id === value.leadId}
              // Keep the focus on the input so the click lands before blur closes the list.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => setActive(index)}
              onClick={() => choose(client)}
              className={cn(
                "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-sm",
                index === active && "bg-accent text-accent-foreground"
              )}
            >
              <UserRound className="h-4 w-4 shrink-0 opacity-60" aria-hidden />
              <span className="min-w-0 flex-1 truncate font-medium">
                {client.name}
                {client.companyName && client.companyName !== client.name
                  ? ` · ${client.companyName}`
                  : ""}
              </span>
              <span dir="ltr" className="text-xs tabular-nums text-muted-foreground">
                {client.phone}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <p
        role="status"
        className="flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        {value.leadId ? (
          <>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-hidden />
            {t("accounts.clientLinked")}
          </>
        ) : failed ? (
          t("accounts.clientsFailed")
        ) : value.name.trim() ? (
          t("accounts.clientTyped")
        ) : (
          t("accounts.clientHint", { count: clients?.length ?? 0 })
        )}
      </p>
    </div>
  );
}
