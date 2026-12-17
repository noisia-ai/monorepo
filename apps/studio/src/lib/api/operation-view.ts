/** Browser contract for operational screens. The usage ledger has its own, separate reader. */
export type OperationView<T> = T extends Date
  ? T
  : T extends readonly (infer V)[]
    ? OperationView<V>[]
    : T extends object
      ? {
          [K in keyof T as K extends
            | `${string}micro_usd${string}`
            | `${string}MicroUsd${string}`
            | `${string}_usd`
            | `${string}_usd_${string}`
            | "currency"
            ? never
            : K]: OperationView<T[K]>;
        }
      : T;

export function operationView<T>(value: T): OperationView<T> {
  if (Array.isArray(value)) return value.map(operationView) as OperationView<T>;
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const entries = Object.entries(value).filter(([key]) => !/micro_?usd|(?:^|_)usd(?:_|$)|currency$/iu.test(key));
    return Object.fromEntries(entries.map(([key, item]) => [key, operationView(item)])) as OperationView<T>;
  }
  return value as OperationView<T>;
}

export function operationResponse(body: unknown, status = 200) {
  return Response.json(operationView(body), { status, headers: { "Cache-Control": "private, no-store" } });
}
