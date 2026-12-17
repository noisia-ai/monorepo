// The billing clock is PostgreSQL's. A quote obtained in the last second
// of a five-minute window can expire during the fixture's next round trip.
// Refresh the read once, never retry an authorization or its side effects.
export async function syntheticQuoteWindow<T extends {
  quote_status: string; quoted_at: string; quote_expires_at: string | null;
}>(read: () => Promise<T>, wait: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms))) {
  const value = await read();
  if (value.quote_status !== "quoted" || !value.quote_expires_at) return value;
  const remaining = Date.parse(value.quote_expires_at) - Date.parse(value.quoted_at);
  if (!Number.isFinite(remaining) || remaining > 1000) return value;
  await wait(Math.max(0, remaining) + 10);
  return read();
}
