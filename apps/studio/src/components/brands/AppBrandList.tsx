import { UiList } from "@/components/ui/UiList";
import { UiSheet, UiSection } from "@/components/ui/UiSheet";
import { UiChipRow } from "@/components/ui/UiTag";
import { UiEmpty } from "@/components/ui/UiEmpty";
import { UiButton, UiLinkButton } from "@/components/ui/UiButton";
import { getTranslations } from "next-intl/server";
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
export async function AppBrandList({
  brands,
  paging,
  total,
}: {
  brands: AppBrandListItem[];
  paging?: AppListPaging | null;
  total?: number;
}) {
  const t = await getTranslations("App.brands");
  const title = t("listTitle", { count: total ?? brands.length });
  function pageLink(href: string | null, key: "previous" | "next") {
    return href ? (
      <UiLinkButton href={href}>{t(`pagination.${key}`)}</UiLinkButton>
    ) : (
      <UiButton disabled>{t(`pagination.${key}`)}</UiButton>
    );
  }
  return (
    <UiSheet>
      <UiSection title={title}>
        {brands.length === 0 ? (
          <UiEmpty>
            {t("emptyTitle")} {t("emptyBody")}
          </UiEmpty>
        ) : (
          <UiList
            label={title}
            items={brands.map((brand) => ({
              id: brand.slug,
              title: brand.name,
              description: brand.industry ?? undefined,
              href: brand.href,
              trailing: t("open"),
            }))}
          />
        )}
        {paging && (
          <nav aria-label={t("pagination.label")}>
            <UiChipRow>
              {pageLink(paging.previousHref, "previous")}
              {t("pagination.position", { page: paging.page, total: paging.totalPages })}
              {pageLink(paging.nextHref, "next")}
            </UiChipRow>
          </nav>
        )}
      </UiSection>
    </UiSheet>
  );
}
