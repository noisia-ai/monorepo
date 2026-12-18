export function publicSource(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
      !/^[a-z0-9.-]+\.[a-z]{2,}$/u.test(url.hostname) || /\.(?:local|internal)$/u.test(url.hostname)) return;
    return url.origin + url.pathname;
  } catch { return; }
}
