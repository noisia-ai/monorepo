"use client";

import { type FormEvent, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { formatSignalEvidenceDateV1 } from "../signal-v2/signal-evidence-date";
import { useLocale, useTranslations } from "next-intl";

import {
  UiTabs,
  UiSheet,
  UiSection,
  UiStack,
  UiButton,
  UiProperties,
  UiProperty,
  UiTag,
  UiSelectField,
  UiLabeledInput,
  UiNotice,
  UiChipRow,
  UiEmpty,
  UiList,
} from "@/components/ui";
import { Overlay } from "@/components/ui/primitives/surfaces";
import {
  brandAccessLevelForRole,
  canAccessPortal,
  canAccessStudio,
  canApproveAnalysis,
  canCreateBrandOrTheme,
  canManageCorpus,
  canManageTeam,
  canViewClientOutputs
} from "@/lib/auth/roles";

const ROLES = ["noisia_admin", "analyst", "client_admin", "client_viewer"] as const;
type Role = (typeof ROLES)[number];

const isInternal = (role: string) => role === "noisia_admin" || role === "analyst";

type Member = {
  id: string;
  email: string;
  fullName: string | null;
  primaryRole: string;
  userType: string;
  status: string;
  organizationId: string | null;
  organizationName: string | null;
  lastLoginAt: string | null;
  createdAt: string;
};

type Invitation = {
  id: string;
  email: string;
  primaryRole: string;
  organizationId: string | null;
  organizationName: string | null;
  invitedByName: string | null;
  expiresAt: string | null;
  createdAt: string;
};

type Organization = {
  id: string;
  name: string;
  slug?: string;
  legalName?: string;
  hqCountry?: string | null;
  industryPrimary?: string | null;
  status?: string;
  usersCount?: number;
  pendingInvitationsCount?: number;
  brandsCount?: number;
  activeBrandsCount?: number;
  activeCorporaCount?: number;
  themesCount?: number;
};

type Props = {
  currentUserId: string;
  members: Member[];
  invitations: Invitation[];
  organizations: Organization[];
};

export function TeamManager({ currentUserId, members, invitations, organizations }: Props) {
  const t = useTranslations("Team");
  const fmtDate = useDirectoryDate();
  const inviteEmail = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [view, setView] = useState<"members" | "pending" | "roles" | "organizations">("members");
  const [drawer, setDrawer] = useState<"invite" | "organization" | null>(null);
  const [selectedRole, setSelectedRole] = useState<Role | null>(null);
  const [selectedMember, setSelectedMember] = useState<Member | null>(null);
  const [selectedOrganization, setSelectedOrganization] = useState<Organization | null>(null);

  const actions =
    view === "organizations" ? (
      <UiButton variant="primary" icon="add" onClick={() => setDrawer("organization")}>
        {t("organizations.new")}
      </UiButton>
    ) : view === "roles" ? null : (
      <UiButton variant="primary" icon="add" onClick={() => setDrawer("invite")}>
        {t("invite.title")}
      </UiButton>
    );
  const tabs = [
    { id: "members", label: t("members.title"), count: members.length },
    { id: "pending", label: t("pending.title"), count: invitations.length },
    { id: "roles", label: t("roleCatalog.title"), count: ROLES.length },
    { id: "organizations", label: t("organizations.title"), count: organizations.length },
  ] as const;
  return (
    <>
      <UiSheet>
        <UiSection title={t("directory.title")} description={t("directory.subtitle")} actions={actions}>
          <UiTabs compact
            label={t("directory.tabsLabel")}
            items={tabs.map((tab) => ({ ...tab, panelId: "team-" + tab.id }))}
            value={view}
            onChange={setView}
          />
          <div
            role="tabpanel"
            id={"team-" + view}
            aria-live="polite"
            aria-label={tabs.find((tab) => tab.id === view)?.label}
          >
            {view === "members" &&
              (members.length ? (
                <UiList
                  label={t("members.title")}
                  items={members.map((member) => ({
                    id: member.id,
                    title: member.fullName || member.email,
                    description: member.fullName ? member.email : undefined,
                    meta: [
                      member.id === currentUserId ? t("members.you") : null,
                      t(`roles.${member.primaryRole}`),
                      member.organizationName,
                      member.lastLoginAt ? t("members.lastLogin", { date: fmtDate(member.lastLoginAt) }) : t("members.neverLoggedIn"),
                    ]
                      .filter(Boolean)
                      .join(" · "),
                    tag: <StatusBadge t={t} status={member.status} />,
                    onToggle: () => setSelectedMember(member),
                  }))}
                />
              ) : (
                <UiEmpty>{t("members.empty")}</UiEmpty>
              ))}
            {view === "roles" && (
              <UiList
                label={t("roleCatalog.title")}
                items={ROLES.map((role) => ({
                  id: role,
                  title: t(`roles.${role}`),
                  description: [
                    t(`roleCatalog.descriptions.${role}`),
                    t("roleCatalog.assigned", {
                      count: members.filter((member) => member.primaryRole === role).length,
                    }),
                    t(isInternal(role) ? "roleCatalog.internal" : "roleCatalog.client"),
                  ].join(" · "),
                  trailing: t("roleCatalog.open"),
                  onToggle: () => setSelectedRole(role),
                }))}
              />
            )}
            {view === "pending" &&
              (invitations.length ? (
                <UiProperties>
                  {invitations.map((invitation) => (
                    <InvitationRow
                      key={invitation.id}
                      invitation={invitation}
                      t={t}
                      onDone={() => router.refresh()}
                    />
                  ))}
                </UiProperties>
              ) : (
                <UiEmpty>{t("pending.empty")}</UiEmpty>
              ))}
            {view === "organizations" &&
              (organizations.length ? (
                <UiProperties>
                  {organizations.map((organization) => (
                    <OrganizationRow
                      key={organization.id}
                      organization={organization}
                      t={t}
                      onEdit={() => setSelectedOrganization(organization)}
                      onDone={() => router.refresh()}
                    />
                  ))}
                </UiProperties>
              ) : (
                <UiEmpty>{t("organizations.empty")}</UiEmpty>
              ))}
          </div>
        </UiSection>
      </UiSheet>
      {drawer === "invite" && (
        <Overlay
          kind="sheet"
          open
          initialFocus={inviteEmail}
          title={t("invite.title")}
          onOpenChange={(open) => {
            if (!open) setDrawer(null);
          }}
        >
          <InviteForm emailRef={inviteEmail} onClose={() => setDrawer(null)} onDone={() => router.refresh()} organizations={organizations} t={t} />
        </Overlay>
      )}
      {drawer === "organization" && (
        <Overlay
          kind="sheet"
          open
          title={t("organizations.new")}
          onOpenChange={(open) => {
            if (!open) setDrawer(null);
          }}
        >
          <CreateOrganizationForm onClose={() => setDrawer(null)} onDone={() => router.refresh()} t={t} />
        </Overlay>
      )}
      {selectedRole && (
        <Overlay
          kind="sheet"
          open
          title={t(`roles.${selectedRole}`)}
          onOpenChange={(open) => {
            if (!open) setSelectedRole(null);
          }}
        >
          <RoleDetail members={members} role={selectedRole} t={t} />
        </Overlay>
      )}
      {selectedMember && (
        <Overlay
          kind="sheet"
          open
          title={selectedMember.fullName || selectedMember.email}
          onOpenChange={(open) => {
            if (!open) setSelectedMember(null);
          }}
        >
          <MemberDetail
            isSelf={selectedMember.id === currentUserId}
            member={selectedMember}
            organizations={organizations}
            t={t}
            onDone={() => router.refresh()}
          />
        </Overlay>
      )}
      {selectedOrganization && (
        <Overlay
          kind="sheet"
          open
          title={selectedOrganization.name}
          onOpenChange={(open) => {
            if (!open) setSelectedOrganization(null);
          }}
        >
          <OrganizationEditForm
            onClose={() => setSelectedOrganization(null)}
            onDone={() => router.refresh()}
            organization={selectedOrganization}
            t={t}
          />
        </Overlay>
      )}
    </>
  );
}
type T = ReturnType<typeof useTranslations>;
function RoleDetail({ members, role, t }: { members: Member[]; role: Role; t: T }) {
  const assigned = members.filter((member) => member.primaryRole === role);
  return (
    <UiStack>
      <UiNotice>{t(`roleCatalog.descriptions.${role}`)}</UiNotice>
      <UiSection
        title={t("roleCatalog.accessTitle")}
        description={t("roleCatalog.accessSubtitle")}
        actions={<UiTag>{t(isInternal(role) ? "roleCatalog.internal" : "roleCatalog.client")}</UiTag>}
      >
        <UiProperties>
          {roleCapabilities(role, t).map((capability) => (
            <UiProperty key={capability.key} label={capability.label}>
              {capability.description}
              <UiTag tone={capability.allowed ? "positive" : "neutral"}>
                {capability.value ?? t(capability.allowed ? "roleCatalog.allowed" : "roleCatalog.notAllowed")}
              </UiTag>
            </UiProperty>
          ))}
        </UiProperties>
      </UiSection>
      <UiSection
        title={t("roleCatalog.peopleTitle")}
        description={t("roleCatalog.peopleSubtitle")}
        actions={<UiTag>{t("roleCatalog.assigned", { count: assigned.length })}</UiTag>}
      >
        {assigned.length ? (
          <UiProperties>
            {assigned.map((member) => (
              <UiProperty label={member.fullName || member.email} key={member.id}>
                {member.email}
                <StatusBadge t={t} status={member.status} />
              </UiProperty>
            ))}
          </UiProperties>
        ) : (
          <UiEmpty>{t("roleCatalog.peopleEmpty")}</UiEmpty>
        )}
      </UiSection>
    </UiStack>
  );
}

function roleCapabilities(role: Role, t: T) {
  const accessLevel = brandAccessLevelForRole(role);
  return [
    {
      key: "studio",
      label: t("roleCatalog.capabilities.studio.title"),
      description: t("roleCatalog.capabilities.studio.description"),
      allowed: canAccessStudio(role)
    },
    {
      key: "signal",
      label: t("roleCatalog.capabilities.signal.title"),
      description: t("roleCatalog.capabilities.signal.description"),
      allowed: canAccessPortal(role)
    },
    {
      key: "brands",
      label: t("roleCatalog.capabilities.brands.title"),
      description: t("roleCatalog.capabilities.brands.description"),
      allowed: canCreateBrandOrTheme(role)
    },
    {
      key: "studies",
      label: t("roleCatalog.capabilities.studies.title"),
      description: t("roleCatalog.capabilities.studies.description"),
      allowed: canManageCorpus(role)
    },
    {
      key: "review",
      label: t("roleCatalog.capabilities.review.title"),
      description: t("roleCatalog.capabilities.review.description"),
      allowed: canApproveAnalysis(role)
    },
    {
      key: "team",
      label: t("roleCatalog.capabilities.team.title"),
      description: t("roleCatalog.capabilities.team.description"),
      allowed: canManageTeam(role)
    },
    {
      key: "outputs",
      label: t("roleCatalog.capabilities.outputs.title"),
      description: t("roleCatalog.capabilities.outputs.description"),
      allowed: canViewClientOutputs(role)
    },
    {
      key: "brandAccess",
      label: t("roleCatalog.capabilities.brandAccess.title"),
      description: t("roleCatalog.capabilities.brandAccess.description"),
      allowed: true,
      value: t(`roleCatalog.brandAccess.${accessLevel}`)
    }
  ];
}

function CreateOrganizationForm({ t, onDone, onClose }: { t: T; onDone: () => void; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("active");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);

    const form = new FormData(event.currentTarget);
    const payload = {
      slug: String(form.get("slug") ?? "").trim(),
      legal_name: String(form.get("legal_name") ?? "").trim(),
      display_name: String(form.get("display_name") ?? "").trim(),
      hq_country: String(form.get("hq_country") ?? "").trim().toUpperCase() || null,
      industry_primary: String(form.get("industry_primary") ?? "").trim(),
      status: String(form.get("status") ?? "active")
    };

    try {
      const res = await fetch("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("organizations.createError"));
      setMessage({ tone: "ok", text: t("organizations.createSuccess") });
      (event.target as HTMLFormElement).reset();
      onDone();
      onClose();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("organizations.createError") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <UiStack>
        <UiLabeledInput
          label={t("organizations.legalName")}
          name="legal_name"
          required
          minLength={2}
          maxLength={180}
        />
        <UiLabeledInput label={t("organizations.displayName")} name="display_name" maxLength={180} />
        <UiLabeledInput
          label={t("organizations.slug")}
          name="slug"
          required
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
        />
        <UiLabeledInput label={t("organizations.industry")} name="industry_primary" maxLength={80} />
        <UiLabeledInput
          label={t("organizations.country")}
          name="hq_country"
          defaultValue=""
          maxLength={2}
          minLength={2}
        />
        <UiSelectField
          label={t("organizations.status")}
          name="status"
          onChange={setStatus}
          options={organizationStatusOptions(t)}
          value={status}
        />
        <UiChipRow>
          <UiButton variant="primary" type="submit" disabled={busy}>
            {busy ? t("organizations.creating") : t("organizations.create")}
          </UiButton>
          <UiButton disabled={busy} onClick={onClose}>
            {t("organizations.cancelCreate")}
          </UiButton>
        </UiChipRow>
        {message && <UiNotice tone={message.tone === "error" ? "error" : "success"}>{message.text}</UiNotice>}
      </UiStack>
    </form>
  );
}

function OrganizationEditForm({
  onClose,
  onDone,
  organization,
  t,
}: {
  onClose: () => void;
  onDone: () => void;
  organization: Organization;
  t: T;
}) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(organization.status ?? "active");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage(null);

    const form = new FormData(event.currentTarget);
    const payload = {
      slug: String(form.get("slug") ?? "").trim(),
      legal_name: String(form.get("legal_name") ?? "").trim(),
      display_name: String(form.get("display_name") ?? "").trim(),
      hq_country: String(form.get("hq_country") ?? "").trim().toUpperCase() || null,
      industry_primary: String(form.get("industry_primary") ?? "").trim(),
      status: String(form.get("status") ?? "active")
    };

    try {
      const response = await fetch(`/api/organizations/${organization.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(json?.message ?? t("actions.saveError"));
      onDone();
      onClose();
    } catch (error) {
      setMessage({ tone: "error", text: error instanceof Error ? error.message : t("actions.saveError") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save}>
      <UiStack>
        <UiNotice>{t("organizations.editSubtitle")}</UiNotice>
        <UiLabeledInput
          label={t("organizations.legalName")}
          defaultValue={organization.legalName ?? organization.name}
          name="legal_name"
          required
        />
        <UiLabeledInput
          label={t("organizations.displayName")}
          defaultValue={organization.name}
          name="display_name"
        />
        <UiLabeledInput
          label={t("organizations.slug")}
          defaultValue={organization.slug ?? ""}
          name="slug"
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          required
        />
        <UiLabeledInput
          label={t("organizations.industry")}
          defaultValue={organization.industryPrimary ?? ""}
          name="industry_primary"
        />
        <UiLabeledInput
          label={t("organizations.country")}
          defaultValue={organization.hqCountry ?? ""}
          maxLength={2}
          minLength={2}
          name="hq_country"
        />
        <UiSelectField
          label={t("organizations.status")}
          name="status"
          onChange={setStatus}
          options={organizationStatusOptions(t)}
          value={status}
        />
        <UiChipRow>
          <UiButton variant="primary" type="submit" disabled={busy}>
            {busy ? t("actions.saving") : t("actions.save")}
          </UiButton>
          <UiButton disabled={busy} onClick={onClose}>
            {t("organizations.cancelCreate")}
          </UiButton>
        </UiChipRow>
        {message && <UiNotice tone={message.tone === "error" ? "error" : "success"}>{message.text}</UiNotice>}
      </UiStack>
    </form>
  );
}

function OrganizationRow({
  t,
  organization,
  onEdit,
  onDone,
}: {
  t: T;
  organization: Organization;
  onEdit: () => void;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const hasBlockers =
    (organization.usersCount ?? 0) +
      (organization.pendingInvitationsCount ?? 0) +
      (organization.brandsCount ?? 0) +
      (organization.themesCount ?? 0) >
    0;

  async function remove() {
    if (!window.confirm(t("organizations.deleteConfirm", { name: organization.name }))) return;

    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/organizations/${organization.id}`, { method: "DELETE" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(formatDeleteBlockers(json, t));
      setMessage({ tone: "ok", text: t("organizations.deleteSuccess") });
      onDone();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("organizations.deleteError") });
    } finally {
      setBusy(false);
    }
  }

  return (
    <UiProperty
      label={organization.name}
      action={
        <UiChipRow>
          <UiButton disabled={busy} onClick={onEdit}>
            {t("organizations.edit")}
          </UiButton>
          <UiButton variant="danger" disabled={busy || hasBlockers} onClick={remove}>
            {t("organizations.delete")}
          </UiButton>
        </UiChipRow>
      }
    >
      {organization.slug ?? organization.id}
      <StatusBadge t={t} status={organization.status ?? "active"} />
      {[
        t("organizations.users", { count: organization.usersCount ?? 0 }),
        t("organizations.brands", { count: organization.brandsCount ?? 0 }),
        t("organizations.corpora", { count: organization.activeCorporaCount ?? 0 }),
        (organization.pendingInvitationsCount ?? 0) > 0
          ? t("organizations.pending", { count: organization.pendingInvitationsCount ?? 0 })
          : null,
      ].filter(Boolean).join(" · ")}
      {message && (
        <UiNotice tone={message.tone === "error" ? "error" : message.tone === "warn" ? "warning" : "success"}>
          {message.text}
        </UiNotice>
      )}
      {hasBlockers && <UiNotice>{t("organizations.deleteBlocked")}</UiNotice>}
    </UiProperty>
  );
}

function InviteForm({
  emailRef,
  t,
  organizations,
  onDone,
  onClose,
}: {
  emailRef: React.RefObject<HTMLInputElement|null>;
  t: T;
  organizations: Organization[];
  onDone: () => void;
  onClose: () => void;
}) {
  const [role, setRole] = useState<Role>("client_viewer");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const internal = isInternal(role);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage(null);

    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const organization_id = String(form.get("organization_id") ?? "") || undefined;

    try {
      const res = await fetch("/api/team/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, primary_role: role, organization_id: internal ? undefined : organization_id })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("invite.error"));

      if (json.email_sent) {
        setMessage({ tone: "ok", text: t("invite.successSent", { email }) });
      } else {
        setMessage({ tone: "warn", text: t("invite.successNoEmail", { error: json.email_error ?? "" }) });
      }
      (event.target as HTMLFormElement).reset();
      setRole("client_viewer");
      onDone();
    } catch (err) {
      setMessage({ tone: "error", text: err instanceof Error ? err.message : t("invite.error") });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={onSubmit}>
      <UiStack>
        <UiLabeledInput ref={emailRef} label={t("invite.email")} name="email" type="email" required maxLength={200} />
        <UiSelectField
          label={t("invite.role")}
          name="primary_role"
          onChange={(value) => setRole(value as Role)}
          options={roleOptions(t)}
          value={role}
        />
        {internal ? (
          <UiNotice>
            {t("invite.organization")} · {t("invite.orgInternalHint")}
          </UiNotice>
        ) : (
          <OrganizationSelect organizations={organizations} t={t} />
        )}
        <UiChipRow>
          <UiButton variant="primary" type="submit" disabled={submitting}>
            {submitting ? t("invite.submitting") : t("invite.submit")}
          </UiButton>
          <UiButton disabled={submitting} onClick={onClose}>
            {t("organizations.cancelCreate")}
          </UiButton>
        </UiChipRow>
        {message && <UiNotice tone={message.tone === "error" ? "error" : "success"}>{message.text}</UiNotice>}
      </UiStack>
    </form>
  );
}

function MemberDetail({
  isSelf,
  member,
  onDone,
  organizations,
  t,
}: {
  isSelf: boolean;
  member: Member;
  onDone: () => void;
  organizations: Organization[];
  t: T;
}) {
  const fmtDate = useDirectoryDate();
  const [role, setRole] = useState<Role>((member.primaryRole as Role) ?? "client_viewer");
  const [orgId, setOrgId] = useState(member.organizationId ?? "");
  const [status, setStatus] = useState(member.status);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const internal = isInternal(role);
  const dirty = role !== member.primaryRole || (!internal && orgId !== (member.organizationId ?? ""));

  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/team/users/${member.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.message ?? t("actions.saveError"));
      if (typeof body.status === "string") setStatus(body.status);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("actions.saveError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <UiStack>
      <UiChipRow>
        {member.email}
        <StatusBadge status={status} t={t} />
      </UiChipRow>
      {member.lastLoginAt ? t("members.lastLogin", { date: fmtDate(member.lastLoginAt) }) : t("members.neverLoggedIn")}
      <form
        onSubmit={(event) => {
        event.preventDefault();
        void patch({ primary_role: role, organization_id: internal ? null : orgId });
      }}
      >
        <UiSection title={t("members.accessTitle")} description={t("members.accessSubtitle")}>
          <UiSelectField
            disabled={busy || isSelf}
            label={t("invite.role")}
            name={`role-${member.id}`}
            onChange={(next) => setRole(next as Role)}
            options={roleOptions(t)}
            value={role}
          />
          {internal ? (
            <UiNotice>
              {t("invite.organization")} · {t("invite.orgInternalHint")}
            </UiNotice>
          ) : (
            <UiSelectField
              disabled={busy}
              label={t("invite.organization")}
              name={`organization-${member.id}`}
              onChange={setOrgId}
              options={[
                { value: "", label: t("invite.orgPlaceholder") },
                ...organizations.map((o) => ({ value: o.id, label: o.name })),
              ]}
              value={orgId}
            />
          )}
          <UiChipRow>
            <UiButton variant="primary" disabled={busy || !dirty || (!internal && !orgId)} type="submit">
              {t(busy ? "actions.saving" : "actions.save")}
            </UiButton>
            {!isSelf &&
              (status === "suspended" ? (
                <UiButton disabled={busy} onClick={() => void patch({ status: "active" })}>
                  {t("actions.reactivate")}
                </UiButton>
              ) : (
                <UiButton
                  variant="danger"
                  disabled={busy}
                  onClick={() => void patch({ status: "suspended" })}
                >
                  {t("actions.suspend")}
                </UiButton>
              ))}
          </UiChipRow>
          {error && <UiNotice tone="error">{error}</UiNotice>}
        </UiSection>
      </form>
    </UiStack>
  );
}

function InvitationRow({ t, invitation, onDone }: { t: T; invitation: Invitation; onDone: () => void }) {
  const fmtDate = useDirectoryDate();
  const [busy, setBusy] = useState(false);

  async function revoke() {
    setBusy(true);
    try {
      await fetch(`/api/team/invitations/${invitation.id}`, { method: "DELETE" });
      onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <UiProperty
      label={invitation.email}
      action={
        <UiChipRow>
          <UiButton variant="danger" disabled={busy} onClick={revoke}>
            {t("pending.revoke")}
          </UiButton>
        </UiChipRow>
      }
    >
      {[
        t(`roles.${invitation.primaryRole}`),
        invitation.organizationName,
        t("pending.invitedBy", { name: invitation.invitedByName ?? "—" }),
        invitation.expiresAt ? t("pending.expires", { date: fmtDate(invitation.expiresAt) }) : null,
      ].filter(Boolean).join(" · ")}
    </UiProperty>
  );
}

function StatusBadge({ t, status }: { t: T; status: string }) {
  const known = ["active", "invited", "suspended", "pending", "paused", "archived"].includes(status) ? status : "active";
  return <UiTag tone={known === "active" ? "positive" : "warning"}>{t(`status.${known}`)}</UiTag>;
}

function formatDeleteBlockers(json: { message?: string; blockers?: Record<string, number> }, t: T) {
  if (!json?.blockers) return json?.message ?? t("organizations.deleteError");

  const blockers = Object.entries(json.blockers)
    .filter(([key, value]) => key !== "exists" && Number(value) > 0)
    .map(([key, value]) => `${t(`organizations.blockers.${key}`)}: ${value}`)
    .join(" · ");

  return blockers
    ? `${json.message ?? t("organizations.deleteError")} ${blockers}`
    : (json.message ?? t("organizations.deleteError"));
}

// During hydration there is no reliable browser zone yet. Keep the first render identical.
const subscribe = () => () => {};
function useDirectoryDate() {
  const locale = useLocale();
  const zone = useSyncExternalStore(subscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => null);
  return (iso:string) => zone ? formatSignalEvidenceDateV1(iso, locale, zone) : "…";
}

function organizationStatusOptions(t: T) {
  return [
    { value: "active", label: t("organizations.statusActive") },
    { value: "paused", label: t("organizations.statusPaused") },
    { value: "archived", label: t("organizations.statusArchived") }
  ];
}

function roleOptions(t: T) {
  return ROLES.map((role) => ({ value: role, label: t(`roles.${role}`) }));
}

function OrganizationSelect({ organizations, t }: { organizations: Organization[]; t: T }) {
  const [organizationId, setOrganizationId] = useState("");
  return (
    <UiSelectField
      label={t("invite.organization")}
      name="organization_id"
      onChange={setOrganizationId}
      options={[{ value: "", label: t("invite.orgPlaceholder") }, ...organizations.map((organization) => ({ value: organization.id, label: organization.name }))]}
      value={organizationId}
    />
  );
}
