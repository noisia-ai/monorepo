import type { ConnectorMention } from "@noisia/db";

export type RecordData = Record<string, unknown>;
export function object(value: unknown): RecordData {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as RecordData) : {};
}
function scalar(value: unknown) {
  if (typeof value === "number" && Number.isSafeInteger(value)) return String(value);
  if (typeof value === "string") return value.replaceAll("\0", "").trim() || undefined;
}
export function field(row: RecordData, ...names: string[]) {
  for (const name of names) {
    const value = scalar(row[name]);
    if (value) return value;
  }
}
function metric(row: RecordData, ...names: string[]) {
  const value = Number(field(row, ...names)?.replaceAll(",", ""));
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

// Relative labels are approximate. Clamp month ends instead of rolling March 31 into March.
function absolute(value: string | undefined, anchor: number) {
  if (!value) return;
  value = value.replace(/^streamed\s+/iu, "");
  if (/^(yesterday|ayer)$/iu.test(value)) return new Date(anchor - 86400000).toISOString();
  const relative =
    /^(?:hace )?(\d+|a|an|un|una) (second|segundo|minute|minuto|hour|hora|day|día|week|semana|month|mes|year|año)(?:s|es)?(?: ago)?$/iu.exec(
      value,
    );
  if (relative) {
    const n = Number(relative[1]) || 1;
    const unit = relative[2]!.toLowerCase();
    const date = new Date(anchor);
    if (["month", "mes", "year", "año"].includes(unit)) {
      const day = date.getUTCDate();
      date.setUTCMonth(date.getUTCMonth() - n * (["month", "mes"].includes(unit) ? 1 : 12), 1);
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      date.setUTCDate(Math.min(day, last));
    } else {
      const seconds = (
        {
          second: 1,
          segundo: 1,
          minute: 60,
          minuto: 60,
          hour: 3600,
          hora: 3600,
          day: 86400,
          día: 86400,
          week: 604800,
          semana: 604800,
        } as Record<string, number>
      )[unit]!;
      date.setTime(anchor - n * seconds * 1000);
    }
    return Number.isFinite(+date) ? date.toISOString() : undefined;
  }
  const epoch = /^(\d{10}|\d{13})(?:\.\d+)?$/.exec(value);
  const zoned = /([zZ]|[+-]\d{2}:?\d{2}|GMT|UTC)$/.test(value);
  const time = epoch ? Number(value) * (epoch[1]!.length === 10 ? 1000 : 1) : Date.parse(zoned ? value : value + "Z");
  return Number.isFinite(time) ? new Date(time).toISOString() : undefined;
}

export type Parent = { id: string; url?: string; activity: number };
export function normalizeMonid(
  raw: RecordData,
  platform: string,
  anchor: number,
  parent?: Parent,
): ConnectorMention | undefined {
  const row = object(raw.aweme_info ?? raw);
  const author = object(row.author ?? row.owner ?? row.user ?? row.channel ?? row.source);
  const stats = { ...row, ...object(row.statistics ?? row.stats) };
  const link = field(row, "url", "link", "permalink", "share_url", "webVideoUrl", "video_url", "review_url");
  const id =
    field(
      row,
      "comment_id",
      "commentId",
      "review_id",
      "reviewId",
      "id",
      "aweme_id",
      "cid",
      "tweet_id",
      "post_id",
      "video_id",
      "videoId",
      "shortcode",
    ) ?? link;
  const published = absolute(
    field(
      Object.fromEntries(Object.entries(row).map(([key, v]) => [key, typeof v === "number" ? String(v) : v])),
      "createdUtc",
      "posted_at",
      "postedAt",
      "published_at",
      "created_at",
      "created_time",
      "create_time",
      "createTime",
      "createdAt",
      "date",
      "timestamp",
      "taken_at",
      "published_date",
      "published",
      "publishedAt",
      "publishedTime",
      "published_time",
      "time",
    ),
    anchor,
  );
  if (!id || !published) return;
  const name =
    field(
      row,
      "author_username",
      "username",
      "ownerUsername",
      "author",
      "authorName",
      "channel",
      "source",
      "author_name",
    ) ?? field(author, "username", "unique_id", "uniqueId", "screen_name", "name", "nickname", "title", "display_name");
  let url = link ?? parent?.url;
  if (!url && platform === "youtube") url = "https://www.youtube.com/watch?v=" + encodeURIComponent(id);
  if (!url && platform === "tiktok" && name)
    url = "https://www.tiktok.com/@" + encodeURIComponent(name) + "/video/" + encodeURIComponent(id);
  return {
    id,
    platform,
    published,
    author: name,
    type: parent ? "comment" : "post",
    thread: parent?.id ?? id,
    url: url && /^https?:\/\//i.test(url) ? url : undefined,
    title: field(row, "title"),
    text:
      field(row, "text", "desc", "caption", "body", "full_text", "content", "description", "summary", "title") ?? "",
    language: field(row, "language", "lang", "captionLanguage", "text_language", "comment_language"),
    country:
      field(row, "region", "country", "authorRegion", "author_region", "user_region", "userRegion") ??
      field(author, "region", "country"),
    likes: metric(
      stats,
      "like_count",
      "likes",
      "likesCount",
      "likeCount",
      "reactionCount",
      "reaction_count",
      "digg_count",
      "diggCount",
      "favorite_count",
    ),
    comments: metric(
      stats,
      "comment_count",
      "comments",
      "commentsCount",
      "commentCount",
      "reply_count",
      "replyCount",
      "reply_comment_total",
      "num_comments",
      "replies",
    ),
    shares: metric(
      stats,
      "share_count",
      "shares",
      "shareCount",
      "sharesCount",
      "retweet_count",
      "retweetCount",
      "reposts",
    ),
    views: metric(stats, "view_count", "views", "play_count", "video_view_count", "viewCount", "playCount"),
    followers: metric(row, "author_follower_count", "authorFollowers") ?? metric(author, "followers", "follower_count"),
    rating: metric(row, "rating", "stars"),
  };
}
