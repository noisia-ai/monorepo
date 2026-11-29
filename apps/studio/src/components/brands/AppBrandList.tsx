import Link from "next/link";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr";
import { getTranslations } from "next-intl/server";

import { AdminResourceSection } from "@/components/admin/AdminWorkspacePrimitives";
import type { AppListPaging } from "@/lib/navigation/app-list-paging";

export type AppBrandListItem = {
  href: string;
  industry: string | null;
  name: string;
  slug: string;
};

/**
 * Brands the person may open, each linking into the single app. `total` is
 * how many there are in all, which is more than `brands` when the list has
 * several pages.
 */
export async function AppBrandList({ brands, paging, total }: {
  brands: AppBrandListItem[];
  paging?: AppListPaging | null;
  total?: number;
}) {
  const t = await getTranslations("App.brands");
  return (
    <AdminResourceSection title={t("listTitle", { count: total ?? brands.length })}>
      {brands.length === 0 ? (
        <div className="admin-empty"><strong>{t("emptyTitle")}</strong><p>{t("emptyBody")}</p></div>
      ) : (
        <ul className="admin-resource-list">
          {brands.map((brand) => (
            <li className="admin-resource-row" key={brand.slug}>
              <div className="admin-resource-row__main">
                <strong>{brand.name}</strong>
                {brand.industry ? <span className="admin-resource-row__secondary">{brand.industry}</span> : null}
              </div>
              <div className="admin-resource-row__actions">
                <Link className="admin-button" href={brand.href} prefetch={false}>
                  {t("open")}<ArrowRight aria-hidden size={14} />
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
      {paging ? (
        <nav aria-label={t("pagination.label")} className="admin-pagination">
          <Link aria-disabled={!paging.previousHref} className="admin-button" href={paging.previousHref ?? "#"} prefetch={false}>
            {t("pagination.previous")}
          </Link>
          <span>{t("pagination.position", { page: paging.page, total: paging.totalPages })}</span>
          <Link aria-disabled={!paging.nextHref} className="admin-button" href={paging.nextHref ?? "#"} prefetch={false}>
            {t("pagination.next")}
          </Link>
        </nav>
      ) : null}
    </AdminResourceSection>
  );
}
