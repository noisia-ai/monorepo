"use client";

import { brandEntryPath } from "@/lib/access/brand-entry";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { BrandAccessAuditEventV1, BrandClientAccessListV1, BrandClientInviteResultV1 } from "@noisia/db";

import {
  UiSheet,
  UiSection,
  UiProperty,
  UiProperties,
  UiSplit,
  UiLabeledInput,
  UiEmpty,
  UiStack,
  UiChipRow,
  UiButton,
  UiTag,
  UiNotice,
  UiList,
} from "@/components/ui";
import { UiSelectField } from "@/components/ui/primitives/inputs";

const ROLES = ["client_viewer", "client_admin"] as const;
const KNOWN_ERRORS = [
  "access_email_invalid", "access_role_invalid", "access_manage_forbidden", "access_forbidden", "access_internal_user", "access_user_suspended",
  "access_other_organization", "access_invitation_conflict", "access_not_found"
];
type Invited = BrandClientInviteResultV1 & { email_sent: boolean; email_configured: boolean };

/**
 * The client people of a brand, the invitations waiting, and the log. The
 * server holds the truth: every change is a request, and the lists are read
 * again after it. Removing someone asks twice, because it takes effect at once.
 */
export function BrandAccessManager({
  access,
  brandId,
  brandSlug,
  log,
}: {
  access: BrandClientAccessListV1;
  brandId: string;
  brandSlug: string;
  log: BrandAccessAuditEventV1[];
}) {
  const t = useTranslations("BrandAccess");
  const format = useFormatter();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<(typeof ROLES)[number]>("client_viewer");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invited, setInvited] = useState<Invited | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const base = `/api/brands/${brandId}/access`;
  const day = (value: string) => format.dateTime(new Date(value), { dateStyle: "medium" });
  const moment = (value: string) => format.dateTime(new Date(value), { dateStyle: "medium", timeStyle: "short" });
  const roleLabel = (value: string | null) =>
    value === "client_admin" || value === "client_viewer" ? t(`roles.${value}`) : t("roles.unknown");

  async function send<T>(key: string, path: string, init: RequestInit): Promise<T | null> {
    setBusy(key);
    setError(null);
    try {
      const response = await fetch(`${base}${path}`, init);
      const json = (await response.json().catch(() => null)) as { data?: T; error?: string } | null;
      if (!response.ok || !json?.data) {
        setError(KNOWN_ERRORS.includes(json?.error ?? "") ? json!.error! : "default");
        return null;
      }
      // The lists and the log are the server's: they are read again after every change.
      router.refresh();
      // What was said about the last invitation, with its link to copy, may no longer hold once something was removed.
      if (key !== "invite") setInvited(null);
      return json.data;
    } catch {
      setError("default");
      return null;
    } finally {
      setBusy(null);
      setConfirming(null);
    }
  }

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (!email.trim() || busy) return;
    setInvited(null);
    setCopied(null);
    const result = await send<Invited>("invite", "", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, role }) });
    if (result) { setInvited(result); setEmail(""); }
  }

  async function copyLink(key: string, account: "invited" | "granted") {
    try {
      const path = brandEntryPath(brandSlug, account);
      await navigator.clipboard.writeText(new URL(path, window.location.origin).href);
      setCopied(key);
    } catch {
      setCopied(null);
    }
  }

  /** A button that asks once more before it removes. */
  const remove = (key: string, label: string, path: string) =>
    confirming === key ? (
      <>
        <UiButton
          variant="danger"
          disabled={busy !== null}
          type="button"
          onClick={() => void send(key, path, { method: "DELETE" })}
        >
          {busy === key ? t("removing") : t("confirmRemove")}
        </UiButton>
        <UiButton disabled={busy !== null} onClick={() => setConfirming(null)} type="button">
          {t("cancel")}
        </UiButton>
      </>
    ) : (
      <UiButton disabled={busy !== null} onClick={() => setConfirming(key)} type="button">
        {label}
      </UiButton>
    );

  return (
    <>
      {error ? <UiNotice tone="error">{t(`errors.${error}`)}</UiNotice> : null}
      <UiSplit shown="both" main={
        <UiSheet>
          <UiSection
            title={t("members.title", { count: access.members.length })}
            description={t("members.subtitle")}
          >
            {access.members.length ? (
              <UiProperties>
                {access.members.map((member) => (
                  <UiProperty
                    key={member.user_id}
                    label={member.email}
                    action={
                      <UiChipRow>
                        {member.status === "suspended" && (
                          <UiTag tone="warning">{t("members.suspended")}</UiTag>
                        )}
                        {access.can_manage &&
                          remove(`member:${member.user_id}`, t("members.remove"), `/members/${member.user_id}`)}
                      </UiChipRow>
                    }
                  >
                    {member.full_name ? `${member.full_name} · ` : ""}
                    {roleLabel(member.role)} ·{" "}
                    {member.last_login_at
                        ? t("members.lastLogin", { date: moment(member.last_login_at) }) : t("members.neverLoggedIn")}
                  </UiProperty>
                ))}
              </UiProperties>
            ) : (
              <UiEmpty>
                {t("members.emptyTitle")} {t("members.emptyBody")}
              </UiEmpty>
            )}
          </UiSection>
          <UiSection
            title={t("invitations.title", { count: access.invitations.length })}
            description={t("invitations.subtitle")}
          >
            {access.invitations.length ? (
              <UiProperties>
                {access.invitations.map((invitation) => (
                  <UiProperty
                    label={invitation.email}
                    key={invitation.invitation_id}
                    action={
                      <UiChipRow>
                        {invitation.expired ? (
                          <UiTag tone="warning">{t("invitations.expired")}</UiTag>
                        ) : (
                          <UiButton onClick={() => void copyLink(invitation.invitation_id, "invited")}>
                            {copied === invitation.invitation_id ? t("copied") : t("copyLink")}
                          </UiButton>
                        )}
                        {access.can_manage &&
                          remove(`invitation:${invitation.invitation_id}`, t("invitations.remove"), `/invitations/${invitation.invitation_id}`)}
                      </UiChipRow>
                    }
                  >
                    {roleLabel(invitation.role)} · {t("invitations.sent", { date: day(invitation.invited_at) })}
                    {invitation.expires_at && !invitation.expired ? ` · ${t("invitations.expires", { date: day(invitation.expires_at) })}` : ""}
                  </UiProperty>
                ))}
              </UiProperties>
            ) : (
              <UiEmpty>{t("invitations.empty")}</UiEmpty>
            )}
          </UiSection>
        </UiSheet>
      } aside={
        <UiSheet>
          <UiSection
            title={t("invite.title")}
            description={t("invite.subtitle", { organization: access.organization.name })}
          >
            {access.can_manage ? (
              <form onSubmit={invite}>
                <UiStack>
                  <UiLabeledInput
                    label={t("invite.email")}
                    hint={!email.trim() ? t("invite.emailHint") : undefined}
                    type="email"
                    value={email}
                    required
                    maxLength={320}
                    onChange={setEmail}
                    placeholder={t("invite.emailPlaceholder")}
                  />
                  <UiSelectField segmented
                    label={t("invite.role")}
                    hint={t(`roleHints.${role}`)}
                    name="role"
                    value={role}
                    onChange={(value) => setRole(value as typeof role)}
                    options={ROLES.map((value) => ({ value, label: roleLabel(value) }))}
                  />
                  <UiChipRow>
                    <UiButton variant="primary" disabled={busy !== null || !email.trim()} type="submit">
                      {busy === "invite" ? t("invite.submitting") : t("invite.submit")}
                    </UiButton>
                  </UiChipRow>
                  {invited && (
                    <UiNotice>
                      {t(
                        invited.outcome === "invited"
                          ? invited.email_sent ? "invite.sent" : invited.email_configured ? "invite.notSent" : "invite.mailUnavailable"
                          : `invite.${invited.outcome}`,
                        { email: invited.email },
                      )}
                      {invited.role_kept ? ` ${t("invite.roleKept", { role: roleLabel(invited.role) })}` : ""}
                      {invited.outcome !== "already" && (
                        <UiButton onClick={() => void copyLink("invite", invited.outcome === "granted" ? "granted" : "invited")}>
                          {copied === "invite" ? t("copied") : t("copyLink")}
                        </UiButton>
                      )}
                    </UiNotice>
                  )}
                </UiStack>
              </form>
            ) : (
              <UiEmpty>{t("invite.adminOnly")}</UiEmpty>
            )}
          </UiSection>
        </UiSheet>
      } />
      <UiSheet>
        <UiSection title={t("log.title")} description={t("log.subtitle")}>
          {log.length ? (
            <UiList
              label={t("log.title")}
              items={log.map((entry) => ({
                id: entry.id,
                title: t(`log.events.${entry.event}`, {
                    actor: entry.actor_name ?? entry.actor_email ?? t("log.someone"), email: entry.subject_email, role: roleLabel(entry.role)
                  }),
                description: moment(entry.created_at),
              }))}
            />
          ) : (
            <UiEmpty>{t("log.empty")}</UiEmpty>
          )}
        </UiSection>
      </UiSheet>
    </>
  );
}
