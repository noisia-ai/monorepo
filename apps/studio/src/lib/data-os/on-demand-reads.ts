/**
 * Reads that a person asks for with a button and that take long. What was asked for is kept here, outside the component
 * that shows it: a section that is mounted again while the read is in flight finds it still going, and finds its answer
 * afterwards, instead of losing it and asking twice. The key says what the answer is of; under another key it is stale.
 */
export type OnDemandReadV1<T> = { data: T | null; pending: Promise<void> | null; error: string | null };

const NOTHING = { data: null, pending: null, error: null };

export function createOnDemandReadsV1<T>(read: (endpoint: string) => Promise<T>) {
  const entries = new Map<string, { key: string } & OnDemandReadV1<T>>();
  return {
    /** What is known of this endpoint under this key. Reading it changes nothing. */
    peek(endpoint: string, key: string | null): OnDemandReadV1<T> {
      const entry = entries.get(endpoint);
      return entry && entry.key === key ? entry : NOTHING;
    },
    /** Asks once: a read already in flight under this key is followed, and an answer already here is kept. */
    request(endpoint: string, key: string): Promise<void> {
      const known = entries.get(endpoint);
      if (known && known.key === key && (known.pending || known.data !== null)) return known.pending ?? Promise.resolve();
      const entry: { key: string } & OnDemandReadV1<T> = { key, data: null, pending: null, error: null };
      // An answer that arrives after the key changed belongs to nobody: it is dropped.
      const settle = (change: Partial<OnDemandReadV1<T>>) => { if (entries.get(endpoint) === entry) entries.set(endpoint, { ...entry, pending: null, ...change }); };
      entry.pending = read(endpoint).then(data => settle({ data }), cause => settle({ error: cause instanceof Error ? cause.message : "request" }));
      entries.set(endpoint, entry);
      return entry.pending;
    },
  };
}
