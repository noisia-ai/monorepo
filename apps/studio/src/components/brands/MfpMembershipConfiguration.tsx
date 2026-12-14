"use client";
import { UiSection, UiSheet, UiChipRow, UiButton, UiNotice, UiSkeleton } from "@/components/ui";
import { Toggle, UiSelectField } from "@/components/ui/primitives/inputs";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { mfpMoney } from "@/lib/data-os/mfp-ui";
import {
  parseMembershipConfiguration,
  membershipRouteNeedsConfirmation,
  type MembershipRoute,
  type MembershipConfiguration,
} from "@/lib/data-os/mfp-membership-configuration-ui";
export function MfpMembershipConfigurationView({
  value,
  route,
  busy,
  confirmed,
  error,
  onRoute,
  onConfirm,
  onSave,
  onRefresh,
}: {
  value: MembershipConfiguration | null;
  route: MembershipRoute;
  busy: boolean;
  confirmed: boolean;
  error: string | null;
  onRoute: (route: MembershipRoute) => void;
  onConfirm: (confirmed: boolean) => void;
  onSave: () => void;
  onRefresh: () => void;
}) {
  const t = useTranslations("Mfp.configuration"),
    locale = useLocale();
  const confirmation=value&&membershipRouteNeedsConfirmation(value,route);
  return (
    <UiSheet>
      <UiSection
        title={t("title")}
        description={t("body")}
        actions={
          <UiButton disabled={busy} onClick={onRefresh}>
            {t("refresh")}
          </UiButton>
        }
      >
        {value ? (
          <>
            <UiSelectField
              label={t("route")}
              disabled={busy||!value.can_configure}
              value={route}
              onChange={(next) => onRoute(next as MembershipRoute)}
              options={(["standard", "hybrid_h1"] as const).map((value) => ({ value, label: t(value) }))}
            />
            <UiNotice>
              {t("exposure", {count:value.unknown_calls,cost:mfpMoney(value.reserved_exposure_micro_usd,locale)})}
            </UiNotice>
            {(value.released_calls??0)>0 ? (
              <UiNotice>
                {t("released", {
                  count: value.released_calls!,
                  pairs: value.released_pairs??0,
                  cost: mfpMoney(value.released_exposure_micro_usd ?? "0", locale),
                })}
              </UiNotice>
            ) : null}
            {confirmation ? (
              <Toggle label={t("confirm")} checked={confirmed} disabled={busy} onChange={onConfirm} />
            ) : null}
            {!value.can_configure ? <UiNotice>{t("readOnly")}</UiNotice> : null}
            <UiChipRow>
              <UiButton
                variant="primary"
                disabled={busy||!value.can_configure||route===value.route||Boolean(confirmation&&!confirmed)}
                onClick={onSave}
              >
                {t("save")}
              </UiButton>
            </UiChipRow>
          </>
        ) : busy ? (
          <UiSkeleton lines={9} label={t("loading")} />
        ) : (
          <UiNotice>{t("unavailable")}</UiNotice>
        )}
        {error ? (
          <UiNotice tone="error">
            {t(
              error === "hybrid_route_changed"
                ? "changed"
                : error === "hybrid_unknown_confirmation_required"
                  ? "confirmationRequired"
                  : "unavailable",
            )}
          </UiNotice>
        ) : null}
      </UiSection>
    </UiSheet>
  );
}
export function MfpMembershipConfiguration({ workspaceId }: { workspaceId: string }) {
  const endpoint=`/api/data-os/signal/${encodeURIComponent(workspaceId)}/memberships/configuration`;
  const [value, setValue] = useState<MembershipConfiguration|null>(null),
    [route, setRoute] = useState<MembershipRoute>("standard");
  const [busy,setBusy]=useState(true),[confirmed,setConfirmed]=useState(false),[error,setError]=useState<string|null>(null);
  const controller=useRef<AbortController|null>(null);
  const read = useCallback(async () => {
    controller.current?.abort();
    const request=new AbortController();
    controller.current=request;
    setBusy(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: request.signal });
      const next=parseMembershipConfiguration(await response.json());
      if (!response.ok||!next) throw Error("unavailable");
      if(request.signal.aborted)return;
      setValue(next);
      setRoute(next.route);
      setConfirmed(false);
      setError(null);
    } catch {
      if (!request.signal.aborted) {
        setValue(null);
        setError("unavailable");
      }
    } finally {
      if(!request.signal.aborted)setBusy(false);
    }
  }, [endpoint]);
  useEffect(()=>{setValue(null);void read();return()=>controller.current?.abort();},[read]);
  const save = async () => {
    if (
      !value||busy||!value.can_configure ||
      (membershipRouteNeedsConfirmation(value,route)&&!confirmed)
    )
      return;
    const request=new AbortController();
    controller.current=request;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(endpoint, {
        method: "PATCH",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({route,expected_route_digest:value.route_digest,
   ...(membershipRouteNeedsConfirmation(value,route)?{confirm_unresolved_jev:confirmed}:{})}),
      });
      const body=await response.json();
      if(request.signal.aborted)return;
      if (!response.ok) {
        if([401,403,404].includes(response.status))setValue(null);
        throw Error(body?.error ?? "unavailable");
      }
      await read();
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : "unavailable");
    } finally {
      if(!request.signal.aborted)setBusy(false);
    }
  };
  return (
    <MfpMembershipConfigurationView value={value} route={route} busy={busy} confirmed={confirmed} error={error}
  onRoute={next=>{setRoute(next);setConfirmed(false);}} onConfirm={setConfirmed} onSave={()=>void save()} onRefresh={()=>void read()}/>
  );
}
