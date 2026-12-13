import {
  SiBluesky,
  SiFacebook,
  SiGoogle,
  SiInstagram,
  SiPinterest,
  SiReddit,
  SiTelegram,
  SiTiktok,
  SiWhatsapp,
  SiX,
  SiYoutube
} from "@icons-pack/react-simple-icons";
import { GlobeHemisphereWest, Newspaper, Rss, Star } from "@phosphor-icons/react/ssr";
import type { ReactNode } from "react";

export function SignalSourceIcon({
  label,
  platform,
  size = 15
}: {
  label?: string;
  platform: string | null;
  size?: number;
}) {
  const normalized = (platform ?? "").trim().toLowerCase();
  const accessibleLabel = label ?? platform ?? "Web";
  const common = {
    "aria-label": accessibleLabel,
    color: "currentColor",
    role: "img" as const,
    size
  };

  let icon: ReactNode;
  if (normalized.includes("facebook")) icon = <SiFacebook {...common} />;
  else if (normalized.includes("instagram")) icon = <SiInstagram {...common} />;
  else if (normalized === "x" || normalized === "tweet" || normalized === "quote_tweet" || normalized.includes("twitter")) icon = <SiX {...common} />;
  else if (normalized.includes("tiktok")) icon = <SiTiktok {...common} />;
  else if (normalized.includes("youtube")) icon = <SiYoutube {...common} />;
  else if (normalized.includes("reddit")) icon = <SiReddit {...common} />;
  else if (normalized.includes("telegram")) icon = <SiTelegram {...common} />;
  else if (normalized.includes("whatsapp")) icon = <SiWhatsapp {...common} />;
  else if (normalized.includes("pinterest")) icon = <SiPinterest {...common} />;
  else if (normalized.includes("bluesky")) icon = <SiBluesky {...common} />;
  else if (normalized.includes("google")) icon = <SiGoogle {...common} />;
  else if (normalized.includes("review")) {
    icon = <Star aria-label={accessibleLabel} role="img" size={size} weight="fill" />;
  }
  else if (normalized.includes("news") || normalized.includes("press")) {
    icon = <Newspaper aria-label={accessibleLabel} role="img" size={size} />;
  }
  else if (normalized.includes("rss") || normalized.includes("blog")) {
    icon = <Rss aria-label={accessibleLabel} role="img" size={size} />;
  } else {
    icon = <GlobeHemisphereWest aria-label={accessibleLabel} role="img" size={size} />;
  }

  return (
    <span
      className="ui-source-icon"
      style={{ height: size, width: size }}
    >
      {icon}
    </span>
  );
}

type Props = {
  value: string | null | undefined;
  label?: string;
  compact?: boolean;
};

export function SourceToken({ value, label, compact = false }: Props) {
  return (
    <span className={compact ? "source-token source-token--compact" : "source-token"}>
      <SignalSourceIcon platform={value ?? null} />
      <span>{label ?? sourceLabel(value)}</span>
    </span>
  );
}

export function sourceLabel(value: string | null | undefined) {
  const normalized = normalizeSource(value);
  if (normalized === "tweet") return "Tweet";
  if (normalized === "quote_tweet") return "Quote tweet";
  if (normalized === "comment" || normalized === "comments") return "Comentario";
  if (normalized === "post") return "Post";
  if (normalized === "video") return "Video";
  if (normalized === "reels" || normalized === "reel") return "Reel";
  if (normalized === "unknown") return "Fuente desconocida";
  return titleize(normalized);
}

function normalizeSource(value: string | null | undefined) {
  return (value ?? "unknown").trim().toLowerCase().replace(/\s+/g, "_");
}

function titleize(value: string) {
  return value
    .replace(/_/g, " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}
