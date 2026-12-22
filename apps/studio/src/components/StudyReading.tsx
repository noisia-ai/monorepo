"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { DraftTarget, readStories } from "../lib/study-agent/stories";
import type { ResolvedPage, ResolvedQuote } from "../lib/study-spec/resolved";
import { opensStories, pagePath, rememberMode, storyPath } from "../lib/study-stories/navigation";
import { UiStoryPlayer } from "./ui/UiStoryPlayer";
import { UiStudyPage } from "./ui/UiStudyPage";
import { UiNotice } from "./ui/UiFeedback";
import { UiSkeleton } from "./ui/UiEmpty";
import { UiButton, UiLinkButton } from "./ui/UiButton";
import { UiChipRow } from "./ui/UiTag";
import { UiStack } from "./ui/UiSheet";

// A server action can still be settling when a shared reader switches views.
// Give the destination its own document so its navigation cannot be discarded
// by an update to the previous tree. Keep the share token in the fragment.
function openShared(href: string, replace: boolean) {
  const destination = new URL(href, location.href);
  if (destination.origin !== location.origin) throw new Error("invalid_study_destination");
  if (replace) location.replace(destination.href);
  else location.assign(destination.href);
}

// Automatic redirects follow a server read. Let the current document finish
// a paint before unloading it, and cancel the redirect if the link changes.
function redirectShared(href: string) {
  const source = location.href;
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      if (location.href === source) openShared(href, true);
    });
  });
  return () => cancelAnimationFrame(frame);
}

type Edition = Awaited<ReturnType<typeof readStories>>;
type ReaderProps = {
  studyId:string;
  team: boolean;
  target?: DraftTarget;
  initial: number;
  open: (token?: string) => Promise<Edition>;
  detail?: (locator: string, token?: string) => Promise<ResolvedQuote[] | undefined>;
};

export function StoryReading({ studyId, team, target, initial, open, detail }: ReaderProps) {
  const t = useTranslations("StudyExample");
  const stories = useTranslations("StudyStories");
  const router = useRouter();
  const study = target?.study,
    revision = target?.revision;
  const [view, show] = useState<
    | {
        edition: NonNullable<Edition>;
        hash: string;
        path: string;
        n: number;
      }
    | { fallback: string }
  >();
  useEffect(() => {
    let sequence = 0;
    function hide() {
      sequence++;
      show(undefined);
    }
    function read() {
      hide();
      const request = sequence;
      const hash = team ? "" : location.hash;
      const path = location.pathname.replace(/\/historias\/[^/]+\/\d+\/?$/, "");
      const n = Number(location.pathname.match(/\/historias\/[^/]+\/(\d+)\/?$/)?.[1] ?? initial);
      const draft = study !== undefined && revision !== undefined ? { study, revision } : undefined;
      const fallback = pagePath(path, n, draft, hash);
      if (!team && !/^#[\w-]{43}$/.test(hash)) {
        show({ fallback });
        return;
      }
      void open(hash.slice(1) || undefined)
        .catch(() => undefined)
        .then((edition) => {
          if (sequence !== request) return;
          if (!edition?.resolved.stories[n - 1]) {
            show({ fallback });
            return;
          }
          show({ edition, hash, path, n });
        });
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) read();
    }
    read();
    window.addEventListener("hashchange", read);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      sequence++;
      window.removeEventListener("hashchange", read);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [initial, open, team, study, revision]);
  if (view === undefined) return <UiSkeleton label={t("loading")} />;
  if ("fallback" in view)
    return (
      <UiStack>
        <UiNotice tone="warning">{t("error")}</UiNotice>
        <UiChipRow><UiLinkButton href={view.fallback}>{stories("full")}</UiLinkButton></UiChipRow>
      </UiStack>
    );
  const { edition, path, n, hash } = view;
  return (
    <UiStoryPlayer
      {...edition}
      initialStory={n - 1}
      role={team ? "team" : "client"}
      shared={!team}
      storiesHref={path + "/historias/" + studyId}
      studyHref={path}
      onStudy={(index, slide) => {
        rememberMode("page");
        const url = pagePath(path, index + 1, target, hash, slide);
        if (!team) openShared(url, !slide);
        else if (slide) router.push(url);
        else router.replace(url);
      }}
      onDrill={
        detail
          ? async (locator) => {
              const rows = await detail(locator, hash.slice(1) || undefined);
              if (!rows) throw Error("unavailable");
              return rows;
            }
          : undefined
      }
    />
  );
}

// The page keys this component by brand and position. Refreshing the shell may
// replace the server action reference while its first lookup is still pending.
export function StoryRedirect({ latest }: { latest: (token: string) => Promise<string | undefined> }) {
  const t = useTranslations("StudyExample");
  const resolve = useRef(latest);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let request = 0;
    let cancel: (() => void) | undefined;
    function read() {
      cancel?.();
      const id = ++request;
      const hash = location.hash;
      if (!/^#[\w-]{43}$/.test(hash)) {
        setFailed(true);
        return;
      }
      setFailed(false);
      void resolve.current(hash.slice(1)).catch(() => undefined).then((href) => {
        if (id !== request || location.hash !== hash) return;
        if (!href) {
          setFailed(true);
          return;
        }
        cancel = redirectShared(href + hash);
      });
    }
    read();
    window.addEventListener("hashchange", read);
    return () => {
      request++;
      cancel?.();
      window.removeEventListener("hashchange", read);
    };
  }, []);
  return failed ? <UiNotice tone="warning">{t("error")}</UiNotice> : <UiSkeleton label={t("loading")} />;
}

export function StoryEntry({
  study, revision,
  shared,
  automatic = true,
}: {
  study:string;revision?:number;
  shared: boolean;
  automatic?: boolean;
}) {
  const t = useTranslations("StudyStories");
  const router = useRouter();

  useEffect(() => {
    if (!automatic || !opensStories()) return;
    const target = {study,revision};
    const href = storyPath(location.pathname, 1, target, shared ? location.hash : "");
    if (shared) return redirectShared(href);
    router.replace(href);
  }, [automatic, router, study, revision, shared]);
  return (
    <UiButton
      onClick={() => {
        const from = new URLSearchParams(location.search).get("fromStory") ?? "";
        rememberMode("stories");
        const href = storyPath(
          location.pathname,
          /^[1-9]\d?$/.test(from) ? Number(from) : 1,
          {study,revision},
          shared ? location.hash : "",
        );
        if (shared) openShared(href, false);
        else router.push(href);
      }}
    >
      {t("open")}
    </UiButton>
  );
}

// A return from a draft story must keep its revision, even if the editor has since advanced.
export function DraftReading({ page, study, revision }: { page: ResolvedPage } & DraftTarget) {
  const t = useTranslations("StudyStories");
  const router = useRouter();
  const [slide, setSlide] = useState<string>();
  useEffect(() => setSlide(new URLSearchParams(location.search).get("slide") ?? undefined), []);
  return (
    <UiStack>
      <StoryEntry study={study} revision={revision} shared={false} automatic={false} />
      <UiStudyPage page={page} initialSlide={slide} preserveFragment />
      <UiButton onClick={() => router.replace(location.pathname + "?view=page&study=" + study)}>
        {t("edit")}
      </UiButton>
    </UiStack>
  );
}
