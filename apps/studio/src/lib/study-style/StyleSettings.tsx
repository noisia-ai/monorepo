"use client";

import Image from "next/image";
import { formatSignalEvidenceDateV1 } from "../../components/signal-v2/signal-evidence-date";
import { useState, useSyncExternalStore } from "react";
import { UiPage } from "../../components/ui/primitives/surfaces";
import { UiButton } from "../../components/ui/UiButton";
import { UiField, UiTextArea, UiTextInput, UiSwitch } from "../../components/ui/UiField";
import { UiSelectOne } from "../../components/ui/UiChoice";
import {
  UiSection,
  UiSheet,
  UiProperties,
  UiProperty,
  UiStack,
  UiFormGrid,
  UiDisclosure,
} from "../../components/ui/UiSheet";
import { UiChipRow, UiTag } from "../../components/ui/UiTag";
import { UiNotice, UiMessage } from "../../components/ui/UiFeedback";
import { UiTabs } from "../../components/ui/UiTabs";
import { UiList } from "../../components/ui/UiList";
import { RuleReview, QuarterlyReview } from "./RuleReview";
import type { Screen, StyleAction } from "./settings";
import type { Changes } from "./layers";
import { localizedRule } from "./rule-label";
import { editorialDefaults } from "./rules";

type View = Screen["active"][number];
type Words = Record<string, string>;
type Props = { initial: Screen; action: StyleAction; locale: string; words: Words };
const colors = ["background", "ink", "muted", "up", "down"] as const;
function patchLabels(change: Changes, t: (key: string) => string) {
  return Object.entries(change.tokens ?? {}).flatMap(([key, value]) => {
    if (typeof value === "object" && value && !Array.isArray(value))
      return Object.entries(value).map(
        ([field, v]) => t(field) + " · " + (typeof v === "boolean" ? t(v ? "yes" : "no") : String(v)),
      );
    return [
      t(key) +
        " · " +
        (key === "logo" || key === "co_brand"
          ? t(!value ? "ninguno" : String(value).startsWith("a_") ? "white" : String(value))
          : typeof value === "boolean"
            ? t(value ? "yes" : "no")
            : String(value)),
    ];
  });
}
function Summary({ style, logo, t }: { style: View["effective"]; logo: string | null; t: (key: string) => string }) {
  const { theme, settings } = style;
  const url = theme.logo === "noisia" ? "/assets/logos/logo_black.svg" : logo;
  return (
    <UiProperties>
      <UiProperty label={t("logo")}>
        {url ? (
          <Image unoptimized src={url} width={92} height={32} alt={t(theme.logo === "noisia" ? "noisia" : "white")} />
        ) : (
          t(theme.logo === "ninguno" ? "ninguno" : "white")
        )}
      </UiProperty>
      <UiProperty label={t("firma")}>{theme.firma || t("none")}</UiProperty>
      {settings.contact && <UiProperty label={t("contact")}>{settings.contact}</UiProperty>}
      <UiProperty label={t("palette")}>
        <UiChipRow>
          {colors.map((key) => (
            <UiTag key={key}>
              <Image
                alt={t(key)}
                width={14}
                height={14}
                unoptimized
                src={
                  "data:image/svg+xml," +
                  encodeURIComponent(
                    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14"><circle cx="7" cy="7" r="6" fill="${theme.palette[key]}" stroke="${theme.palette.muted}"/></svg>`,
                  )
                }
              />
              {theme.palette[key]}
            </UiTag>
          ))}
        </UiChipRow>
      </UiProperty>
      <UiProperty label={t("image")}>
        {theme.image.no_photos ? t("none") : theme.image.style + " · " + theme.image.count}
      </UiProperty>
      <UiProperty label={t("backgrounds")}>{t(theme.backgrounds ? "yes" : "no")}</UiProperty>
    </UiProperties>
  );
}
const subscribe = () => () => {};
export function StyleSettings({ initial, action, locale, words }: Props) {
  const [screen, setScreen] = useState(initial);
  const [layer, select] = useState(initial.active[0]!.layer);
  const view = screen.active.find((row) => row.layer === layer)!;
  const { local, effective } = view;
  const [request, setRequest] = useState("");
  const [pending, setPending] = useState(false);
  const [reviewNotice, setReviewNotice] = useState(false);
  const [notice, setNotice] = useState("");
  const [affected, setAffected] = useState<string | null>();
  const editable = screen.admin || layer === "marca";
  const [proposal, show] = useState<Awaited<ReturnType<StyleAction>>["proposal"]>();
  const [manual, edit] = useState<Changes>({});
  const [lists, setLists] = useState<Partial<Record<keyof typeof editorialDefaults, string>>>({});
  const t = (key: string) => words[key] ?? key;
  const zone = useSyncExternalStore(subscribe, () => Intl.DateTimeFormat().resolvedOptions().timeZone, () => null);
  const date = (iso: string) => zone ? formatSignalEvidenceDateV1(iso, locale, zone) : "…";
  function clear() {
    show(undefined);
    edit({});
    setLists({});
    setRequest("");
  }
  async function send(input: Parameters<StyleAction>[0]) {
    setReviewNotice(input.action === "review");
    setPending(true);
    setNotice("");
    try {
      const result = await action(input);
      if (result.error) {
        setNotice(result.error);
        setAffected(result.brand);
      }
      if (result.pauses) setScreen({ ...screen, pauses: result.pauses });
      if (result.proposal) {
        select(result.proposal.capa);
        show(result.proposal);
      }
      if (result.screen) {
        setScreen(result.screen);
        clear();
        setNotice(
          result.alreadyApproved
            ? "alreadyApproved"
            : input.action === "review" && !input.approve
              ? "discarded"
              : "saved",
        );
      }
    } catch {
      setNotice("invalid");
    } finally {
      setPending(false);
    }
  }
  const apply = (change: Changes | number, reason: string) =>
    send({ action: "apply", layer, revision: local.revision, reason, change });
  const label = (k: string) => (k.startsWith("rules.") ? t("rules") : k.split(".").map(t).join(" · "));
  const locks = manual.locks ?? local.locks ?? [];
  const lockList = (keys: string[]) =>
    keys.length ? (
      <UiChipRow>
        {keys.map((k) => (
          <UiTag key={k}>{label(k)}</UiTag>
        ))}
      </UiChipRow>
    ) : (
      t("none")
    );
  const onToken = (value: Changes["tokens"]) => edit({ ...manual, tokens: { ...manual.tokens, ...value } });
  const message = notice && (
    <UiNotice tone={notice === "saved" || notice === "discarded" || notice === "alreadyApproved" ? "success" : "error"}>
      {t(notice)}
      {notice === "contrast" && affected ? " " + affected : ""}
    </UiNotice>
  );
  const source = proposal?.preview.theme.logo;
  return (
    <UiPage measure="settings" title={t("title")} subtitle={t("subtitle")} busy={pending}>
      <UiStack gap={4}>
        {screen.active.length > 1 && (
          <UiTabs
            label={t("layer")}
            value={layer}
            items={screen.active.map((v) => ({
              id: v.layer,
              label: t(v.layer),
              panelId: "style-layer",
            }))}
            onChange={(key) => {
              if (!pending) {
                select(key);
                clear();
                setNotice("");
              }
            }}
          />
        )}
        <UiSheet id="style-layer">
          <UiSection title={t(layer)} description={t(layer + "Hint")}>
            <Summary style={effective} logo={view.logo} t={t} />
            <UiProperties>
              <UiProperty label={t("local")}>{patchLabels(local, t).join(", ") || t("inherited")}</UiProperty>
              <UiProperty label={t("locks")}>{lockList(effective.locks)}</UiProperty>
            </UiProperties>
          </UiSection>
          {editable ? (
            <UiSection title={t("customize")}>
              <UiStack>
                <UiField label={t("ask")} htmlFor="style-request" hint={!request.trim() ? t("suggestHint") : undefined}>
                  <UiTextArea
                    id="style-request"
                    rows={2}
                    value={request}
                    maxLength={2000}
                    placeholder={t("hint")}
                    disabled={pending}
                    onChange={(v) => {
                      setRequest(v);
                      show(undefined);
                    }}
                  />
                </UiField>
                <UiChipRow>
                  <UiButton
                    busy={pending}
                    disabled={!request.trim()}
                    onClick={() => send({ action: "suggest", layer, request })}
                  >
                    {t("suggest")}
                  </UiButton>
                </UiChipRow>
                {!reviewNotice && message}
                {screen.pauses
                  .filter((p) => p.layer === layer)
                  .map((p) => (
                    <UiChipRow key={p.id}>
                      {p.name ?? t("cap")}
                      <UiButton disabled={pending} onClick={() => send({ action: "continue", id: p.id })}>
                        {t("continue")}
                      </UiButton>
                    </UiChipRow>
                  ))}
                {proposal && (
                  <UiStack>
                    <UiMessage author="agent" name={t("preview")}>
                      {proposal.explicacion}
                    </UiMessage>
                    <Summary
                      style={proposal.preview}
                      t={t}
                      logo={
                        screen.marks.find((m) => m.key === source)?.url ??
                        (source === effective.theme.logo ? view.logo : null)
                      }
                    />
                    {proposal.slides.length === 0 ? (
                      <UiNotice>{t("previewUnavailable")}</UiNotice>
                    ) : (
                      <UiSection title={t("sample")}>
                        <UiStack>
                          {proposal.slides.map((src, i) => (
                            <svg
                              key={i}
                              role="img"
                              aria-label={t("slide") + " " + (i + 1)}
                              width="100%"
                              viewBox="0 0 1280 720"
                            >
                              <image href={src} width={1280} height={720} />
                            </svg>
                          ))}
                        </UiStack>
                      </UiSection>
                    )}
                    {patchLabels(proposal.cambios, t).join(", ")}
                    {proposal.cambios.locks && lockList(proposal.cambios.locks)}
                    {proposal.cambios.rules?.map((r) => (
                      <UiMessage key={r.id}>{r.text}</UiMessage>
                    ))}
                    {proposal.ejemplos.map((v, i) => (
                      <UiMessage key={i}>{v}</UiMessage>
                    ))}
                    <UiChipRow>
                      <UiButton
                        disabled={pending}
                        variant="primary"
                        onClick={() => apply(proposal.cambios, proposal.explicacion)}
                      >
                        {t("apply")}
                      </UiButton>
                      <UiButton variant="quiet" onClick={() => show(undefined)}>
                        {t("cancel")}
                      </UiButton>
                    </UiChipRow>
                  </UiStack>
                )}
                <UiDisclosure title={t("manual")}>
                  <UiFormGrid>
                    <UiField label={t("logo")} htmlFor="style-logo">
                      <UiSelectOne
                        id="style-logo"
                        value={manual.tokens?.logo ?? effective.theme.logo}
                        replaceOnly
                        onChange={(logo) => onToken({ logo })}
                        words={{ remove: () => t("cancel"), custom: (v) => v, empty: t("none") }}
                        options={[
                          { value: "noisia", label: t("noisia") },
                          { value: "ninguno", label: t("ninguno") },
                          ...screen.marks.map((m) => ({ value: m.key, label: m.name })),
                        ]}
                      />
                    </UiField>
                    <UiField label={t("firma")} htmlFor="style-sign">
                      <UiTextInput
                        id="style-sign"
                        maxLength={70}
                        value={manual.tokens?.firma ?? effective.theme.firma}
                        onChange={(firma) => onToken({ firma })}
                      />
                    </UiField>
                    {colors.map((k) => (
                      <UiField key={k} label={t(k)} htmlFor={"style-" + k}>
                        <UiTextInput
                          id={"style-" + k}
                          value={manual.tokens?.palette?.[k] ?? effective.theme.palette[k]}
                          maxLength={7}
                          onChange={(value) => onToken({ palette: { ...manual.tokens?.palette, [k]: value } })}
                        />
                      </UiField>
                    ))}
                    <UiSwitch
                      label={t("no_photos")}
                      checked={manual.tokens?.image?.no_photos ?? effective.theme.image.no_photos}
                      onChange={(no_photos) => onToken({ image: { no_photos } })}
                    />
                  </UiFormGrid>
                  {screen.admin &&
                    (["proporciones", "metadiscurso"] as const).map((id) => {
                      const rule = effective.rules.find((r) => r.id === id);
                      const words = rule?.check.params?.words;
                      const value = lists[id] ?? (Array.isArray(words) ? words : editorialDefaults[id]).join("\n");
                      return (
                        <UiField key={id} htmlFor={"style-" + id} label={t(id)}>
                          <UiTextArea
                            id={"style-" + id}
                            rows={4}
                            value={value}
                            disabled={pending}
                            maxLength={10100}
                            onChange={(text) => {
                              setLists({ ...lists, [id]: text });
                              const rules = (manual.rules ?? local.rules).filter((r) => r.id !== id);
                              const words = text
                                .split("\n")
                                .map((word) => word.trim())
                                .filter(Boolean);
                              rules.push({
                                id,
                                layer,
                                status: "aprobada",
                                text: t(id),
                                check: { kind: "gate", gate: id, params: { words } },
                              });
                              edit({ ...manual, rules });
                            }}
                          />
                        </UiField>
                      );
                    })}
                  {screen.admin && (
                    <UiSection title={t("locks")} description={t("lockHint")}>
                      <UiFormGrid>
                        {["logo", "firma", "palette", "image", "rules", "backgrounds"].map((k) => (
                          <UiSwitch
                            key={k}
                            label={t(k)}
                            checked={locks.includes(k)}
                            onChange={(on) =>
                              edit({ ...manual, locks: on ? [...locks, k] : locks.filter((v) => v !== k) })
                            }
                          />
                        ))}
                      </UiFormGrid>
                    </UiSection>
                  )}
                  <UiButton
                    disabled={pending || !Object.keys(manual).length}
                    onClick={() => apply(manual, t("manual"))}
                  >
                    {t("save")}
                  </UiButton>
                </UiDisclosure>
              </UiStack>
            </UiSection>
          ) : (
            <UiNotice>{t("study_forbidden")}</UiNotice>
          )}
          <UiSection title={t("rules")}>
            <UiList
              label={t("rules")}
              items={effective.rules.map((r) => ({
                id: r.id,
                title: localizedRule(r,words),
                trailing: <UiChipRow>
                  <UiTag>{t(r.check.kind)}</UiTag>
                  {view.evidence?.[r.id] ? t("corrections") + " · " + view.evidence[r.id] : null}
                </UiChipRow>,
                description:
                  t(r.layer) + " · " + (view.hits[r.id] ? t("triggered") + " " + date(view.hits[r.id]!) : t("never")),
              }))}
            />
          </UiSection>
          {screen.admin && (
            <UiSection title={t("proposals")}>
              <UiStack>
                {reviewNotice && message}
                {screen.review.length
                  ? screen.review.map((item) => (
                      <RuleReview
                        key={item.id}
                        item={item}
                        t={t}
                        pending={pending}
                        global={!!screen.quarter}
                        send={send}
                      />
                    ))
                  : t("none")}
              </UiStack>
            </UiSection>
          )}
          {screen.quarter && <QuarterlyReview data={screen.quarter} t={t} />}
          <UiSection title={t("history")}>
            <UiStack>
              {!view.history.length && t("inherited")}
              {view.history.map((r) => (
                <UiSection
                  key={r.revision}
                  title={t("revision") + " " + r.revision + " · " + date(r.date)}
                  description={r.reason}
                  actions={
                    editable &&
                    r.revision !== local.revision && (
                      <UiButton disabled={pending} onClick={() => apply(r.revision, t("revert") + " " + r.revision)}>
                        {t("revert")}
                      </UiButton>
                    )
                  }
                />
              ))}
            </UiStack>
          </UiSection>
          {layer === "marca" &&
            screen.logos.map((c) => (
              <UiSection key={c.key} title={c.name} description={c.source}>
                <UiChipRow>
                  <Image unoptimized src={c.url} alt={c.name} width={100} height={48} />
                  <UiButton disabled={pending} onClick={() => send({ action: "logo", key: c.key })}>
                    {t("approveLogo")}
                  </UiButton>
                </UiChipRow>
              </UiSection>
            ))}
          {layer === "marca" &&
            screen.pending
              .filter((p) => screen.admin || (!p.change.rules && !p.change.locks))
              .map((p) => (
                <UiSection key={p.key} title={p.name} description={patchLabels(p.change, t).join(", ")}>
                  {p.change.rules?.map((r) => (
                    <UiMessage key={r.id}>{r.text}</UiMessage>
                  ))}
                  {p.change.locks && lockList(p.change.locks)}
                  <UiButton disabled={pending} onClick={() => send({ action: "confirm", key: p.key })}>
                    {t("apply")}
                  </UiButton>
                </UiSection>
              ))}
        </UiSheet>
      </UiStack>
    </UiPage>
  );
}
