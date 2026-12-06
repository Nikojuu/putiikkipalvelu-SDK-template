import { MetadataRoute } from "next";
import type { SitemapResponse } from "@putiikkipalvelu/storefront-sdk";
import { getStoreConfig, getSEOValue } from "@/lib/storeConfig";
import { storefront } from "@/lib/storefront";

/**
 * Pages that exist as code in THIS repo (src/app/.../page.tsx).
 * The backend does not know about them, so list every public page you add
 * here, e.g. { route: "/hinnasto", changeFrequency: "monthly", priority: 0.7 }.
 * Leave out private and transactional routes (cart, login, payment, ...).
 */
const STATIC_ROUTES: {
  route: string;
  changeFrequency: "daily" | "weekly" | "monthly" | "yearly";
  priority: number;
}[] = [
  { route: "", changeFrequency: "daily", priority: 1.0 },
  { route: "/products", changeFrequency: "daily", priority: 0.9 },
  { route: "/contact", changeFrequency: "monthly", priority: 0.7 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Get domain from store config with fallback
  let domain = process.env.NEXT_PUBLIC_BASE_URL || "https://example.com";
  try {
    const config = await getStoreConfig();
    domain = getSEOValue(config.seo.domain, domain);
  } catch (error) {
    console.error("Error fetching store config for sitemap:", error);
  }

  // Every product, category (with subcategories) and published CMS page
  // in one lightweight call
  let data: SitemapResponse = { products: [], categories: [], pages: [] };
  try {
    data = await storefront.sitemap.get({
      next: { revalidate: 3600 }, // Revalidate every hour
    });
  } catch (error) {
    console.error("Error fetching sitemap data:", error);
  }

  const staticUrls: MetadataRoute.Sitemap = STATIC_ROUTES.map(
    ({ route, changeFrequency, priority }) => ({
      url: `${domain}${route}`,
      changeFrequency,
      priority,
    })
  );

  // Published CMS pages (about, gallery, legal pages, ...) are rendered by the
  // (storefront)/[slug] route. If your store removes that route, remove
  // pageUrls too — otherwise the sitemap lists URLs that return 404.
  const pageUrls: MetadataRoute.Sitemap = data.pages.map((page) => ({
    url: `${domain}/${page.slug}`,
    lastModified: page.updatedAt,
  }));

  const categoryUrls: MetadataRoute.Sitemap = data.categories.map(
    (category) => ({
      url: `${domain}/products/${category.path}`,
    })
  );

  const productUrls: MetadataRoute.Sitemap = data.products.map((product) => ({
    url: `${domain}/product/${product.slug}`,
    lastModified: product.updatedAt,
  }));

  // A CMS page can share a slug with a built-in route (e.g. "contact"):
  // list each URL only once
  const seen = new Set<string>();
  return [...staticUrls, ...pageUrls, ...categoryUrls, ...productUrls].filter(
    (entry) => {
      if (seen.has(entry.url)) return false;
      seen.add(entry.url);
      return true;
    }
  );
}
