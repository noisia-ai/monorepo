"use client";

import { useEffect, useState } from "react";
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
import { UiStack } from "./ui/UiSheet";

type Edition = Awaited<ReturnType<typeof readStories>>;
type ReaderProps = {
  team: boolean;
  target?: DraftTarget;
  initial: number;
  open: (token?: string) => Promise<Edition>;
  detail?: (locator: string, token?: string) => Promise<ResolvedQuote[] | undefined>;
};

export function StoryReading({ team, target, initial, open, detail }: ReaderProps) {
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
      const path = location.pathname.replace(/\/historias\/\d+\/?$/, "");
      const n = Number(location.pathname.match(/\/historias\/(\d+)\/?$/)?.[1] ?? initial);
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
        <UiLinkButton href={view.fallback}>{stories("full")}</UiLinkButton>
      </UiStack>
    );
  const { edition, path, n, hash } = view;
  return (
    <UiStoryPlayer
      {...edition}
      initialStory={n - 1}
      role={team ? "team" : "client"}
      shared={!team}
      storiesHref={path + "/historias"}
      studyHref={path}
      onStudy={(index, slide) => {
        rememberMode("page");
        const url = pagePath(path, index + 1, target, hash, slide);
        if (slide) router.push(url);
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

export function StoryEntry({
  draft,
  shared,
  automatic = true,
}: {
  draft?: DraftTarget;
  shared: boolean;
  automatic?: boolean;
}) {
  const t = useTranslations("StudyStories");
  const router = useRouter();
  const study = draft?.study,
    revision = draft?.revision;
  useEffect(() => {
    if (!automatic || !opensStories()) return;
    const target = study && revision !== undefined ? { study, revision } : undefined;
    router.replace(storyPath(location.pathname, 1, target, shared ? location.hash : ""));
  }, [automatic, router, study, revision, shared]);
  return (
    <UiButton
      onClick={() => {
        const from = new URLSearchParams(location.search).get("fromStory") ?? "";
        rememberMode("stories");
        router.push(
          storyPath(
            location.pathname,
            /^[1-9]\d?$/.test(from) ? Number(from) : 1,
            draft,
            shared ? location.hash : "",
          ),
        );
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
      <StoryEntry draft={{ study, revision }} shared={false} automatic={false} />
      <UiStudyPage page={page} mode="read" initialSlide={slide} preserveFragment />
      <UiButton onClick={() => router.replace(location.pathname + "?view=page&study=" + study)}>
        {t("edit")}
      </UiButton>
    </UiStack>
  );
}
