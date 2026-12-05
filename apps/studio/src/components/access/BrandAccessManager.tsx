"use client";

import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";

import type { BrandAccessAuditEventV1, BrandClientAccessListV1, BrandClientInviteResultV1 } from "@noisia/db";

import { AdminResourceSection, AdminStatus } from "@/components/admin/AdminWorkspacePrimitives";

const ROLES = ["client_viewer", "client_admin"] as const;
const KNOWN_ERRORS = [
  "access_email_invalid", "access_role_invalid", "access_manage_forbidden", "access_forbidden", "access_internal_user", "access_user_suspended",
  "access_other_organization", "access_invitation_conflict", "access_not_found"
];
/** Where an invited person signs in. Built in the browser, from the address the team member is on. */
const loginLink = () => `${window.location.origin}/api/auth/login?post_login_redirect_url=${encodeURIComponent("/auth/continue")}`;

type Invited = BrandClientInviteResultV1 & { email_sent: boolean };

/**
 * The client people of a brand, the invitations waiting, and the log. The
 * server holds the truth: every change is a request, and the lists are read
 * again after it. Removing someone asks twice, because it takes effect at once.
 */
export function BrandAccessManager({ access, brandId, log }: { access: BrandClientAccessListV1; brandId: string; log: BrandAccessAuditEventV1[] }) {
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
  const roleLabel = (value: string | null) => (value === "client_admin" || value === "client_viewer" ? t(`roles.${value}`) : t("roles.unknown"));

  async function send<T>(key: string, path: string, init: RequestInit): Promise<T | null> {
    setBusy(key); setError(null);
    try {
      const response = await fetch(`${base}${path}`, init);
      const json = await response.json().catch(() => null) as { data?: T; error?: string } | null;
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
      setBusy(null); setConfirming(null);
    }
  }

  async function invite(event: React.FormEvent) {
    event.preventDefault();
    if (!email.trim() || busy) return;
    setInvited(null);
    const result = await send<Invited>("invite", "", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, role }) });
    if (result) { setInvited(result); setEmail(""); }
  }

  async function copyLink(key: string) {
    try {
      await navigator.clipboard.writeText(loginLink());
      setCopied(key);
    } catch {
      setCopied(null);
    }
  }

  /** A button that asks once more before it removes. */
  const remove = (key: string, label: string, path: string) => (confirming === key ? (
    <>
      <button className="admin-button admin-button--danger" disabled={busy !== null} type="button"
        onClick={() => void send(key, path, { method: "DELETE" })}>
        {busy === key ? t("removing") : t("confirmRemove")}
      </button>
      <button className="admin-button" disabled={busy !== null} onClick={() => setConfirming(null)} type="button">{t("cancel")}</button>
    </>
  ) : (
    <button className="admin-button" disabled={busy !== null} onClick={() => setConfirming(key)} type="button">{label}</button>
  ));

  return (
    <>
      {error ? <p className="brief-feedback brief-feedback--error" role="alert">{t(`errors.${error}`)}</p> : null}

      <AdminResourceSection subtitle={t("members.subtitle")} title={t("members.title", { count: access.members.length })}>
        {access.members.length === 0 ? (
          <div className="admin-empty"><strong>{t("members.emptyTitle")}</strong><p>{t("members.emptyBody")}</p></div>
        ) : (
          <ul className="admin-resource-list">
            {access.members.map((member) => (
              <li className="admin-resource-row" key={member.user_id}>
                <div className="admin-resource-row__main">
                  <strong>{member.email}</strong>
                  <span className="admin-resource-row__secondary">
                    {member.full_name ? `${member.full_name} · ` : ""}{roleLabel(member.role)} · {member.last_login_at
                      ? t("members.lastLogin", { date: moment(member.last_login_at) }) : t("members.neverLoggedIn")}
                  </span>
                </div>
                <div className="admin-resource-row__actions">
                  {member.status === "suspended" ? <AdminStatus state="warning">{t("members.suspended")}</AdminStatus> : null}
                  {access.can_manage ? remove(`member:${member.user_id}`, t("members.remove"), `/members/${member.user_id}`) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>

      <AdminResourceSection subtitle={t("invitations.subtitle")} title={t("invitations.title", { count: access.invitations.length })}>
        {access.invitations.length === 0 ? (
          <p className="brief-history__quiet">{t("invitations.empty")}</p>
        ) : (
          <ul className="admin-resource-list">
            {access.invitations.map((invitation) => (
              <li className="admin-resource-row" key={invitation.invitation_id}>
                <div className="admin-resource-row__main">
                  <strong>{invitation.email}</strong>
                  <span className="admin-resource-row__secondary">
                    {roleLabel(invitation.role)} · {t("invitations.sent", { date: day(invitation.invited_at) })}
                    {invitation.expires_at && !invitation.expired ? ` · ${t("invitations.expires", { date: day(invitation.expires_at) })}` : ""}
                  </span>
                </div>
                <div className="admin-resource-row__actions">
                  {invitation.expired ? <AdminStatus state="warning">{t("invitations.expired")}</AdminStatus> : (
                    <button className="admin-button" onClick={() => void copyLink(invitation.invitation_id)} type="button">
                      {copied === invitation.invitation_id ? t("copied") : t("copyLink")}
                    </button>
                  )}
                  {access.can_manage ? remove(`invitation:${invitation.invitation_id}`, t("invitations.remove"), `/invitations/${invitation.invitation_id}`) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>

      <AdminResourceSection subtitle={t("invite.subtitle", { organization: access.organization.name })} title={t("invite.title")}>
        {access.can_manage ? (
          <form className="admin-form brief-create" onSubmit={invite}>
            <div className="admin-form__row">
              <label className="admin-form-field">
                <span>{t("invite.email")}</span>
                <input autoComplete="off" maxLength={320} onChange={(event) => setEmail(event.target.value)} placeholder={t("invite.emailPlaceholder")}
                  required type="email" value={email} />
              </label>
              <label className="admin-form-field">
                <span>{t("invite.role")}</span>
                <select onChange={(event) => setRole(event.target.value as (typeof ROLES)[number])} value={role}>
                  {ROLES.map((key) => <option key={key} value={key}>{t(`roles.${key}`)}</option>)}
                </select>
              </label>
            </div>
            <small className="brief-create__hint">{t(`roleHints.${role}`)}</small>
            <div className="admin-form-actions">
              <button className="admin-button admin-button--primary" disabled={busy !== null || !email.trim()} type="submit">
                {busy === "invite" ? t("invite.submitting") : t("invite.submit")}
              </button>
            </div>
            {invited ? (
              <div aria-live="polite" className="brief-feedback brief-feedback--notice" role="status">
                <span>
                  {t(invited.outcome === "invited" ? (invited.email_sent ? "invite.sent" : "invite.notSent") : `invite.${invited.outcome}`, { email: invited.email })}
                  {invited.role_kept ? ` ${t("invite.roleKept", { role: roleLabel(invited.role) })}` : ""}
                </span>
                {invited.outcome !== "already" ? (
                  <button className="admin-button" onClick={() => void copyLink("invite")} type="button">{copied === "invite" ? t("copied") : t("copyLink")}</button>
                ) : null}
              </div>
            ) : null}
          </form>
        ) : <p className="brief-history__quiet">{t("invite.adminOnly")}</p>}
      </AdminResourceSection>

      <AdminResourceSection subtitle={t("log.subtitle")} title={t("log.title")}>
        {log.length === 0 ? <p className="brief-history__quiet">{t("log.empty")}</p> : (
          <ul className="admin-resource-list">
            {log.map((entry) => (
              <li className="admin-resource-row" key={entry.id}>
                <div className="admin-resource-row__main">
                  <strong>{t(`log.events.${entry.event}`, {
                    actor: entry.actor_name ?? entry.actor_email ?? t("log.someone"), email: entry.subject_email, role: roleLabel(entry.role)
                  })}</strong>
                  <span className="admin-resource-row__secondary">{moment(entry.created_at)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </AdminResourceSection>
    </>
  );
}
