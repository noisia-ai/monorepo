export const APP_LIST_PAGE_SIZE = 50;

/** The page a list address asks for. Anything that is not a positive whole number is the first page. */
export function appListPage(value: string | string[] | undefined) {
  const text = Array.isArray(value) ? value[0] : value;
  return text && /^[1-9]\d{0,5}$/u.test(text) ? Number(text) : 1;
}

/**
 * The links to the pages around this one, or null when everything fits in one
 * page. A page past the end still gets a way back.
 */
export function appListPaging(args: { basePath: string; page: number; pageSize?: number; total: number }) {
  const totalPages = Math.max(1, Math.ceil(args.total / (args.pageSize ?? APP_LIST_PAGE_SIZE)));
  if (totalPages === 1 && args.page === 1) return null;
  const href = (page: number) => (page <= 1 ? args.basePath : `${args.basePath}?page=${page}`);
  return {
    page: args.page,
    totalPages,
    previousHref: args.page > 1 ? href(Math.min(args.page - 1, totalPages)) : null,
    nextHref: args.page < totalPages ? href(args.page + 1) : null
  };
}

export type AppListPaging = NonNullable<ReturnType<typeof appListPaging>>;

/**
 * The order of a list a person reads: by the name they see, ignoring case and accents, then by a key that never ties.
 * A list cut into pages needs it: without an order, the same row can show on two pages and another on none.
 */
export function byListName<Row>(name: (row: Row) => string, key: (row: Row) => string) {
  return (a: Row, b: Row) => name(a).localeCompare(name(b), "en", { sensitivity: "base", numeric: true })
    || key(a).localeCompare(key(b), "en");
}
