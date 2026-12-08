/**
 * Optional external merch storefront (Shopify or any HTTPS shop).
 * This does NOT move WB/BKSPC on-chain; it only links out to a real checkout.
 */
export type ShopLink = {
  id: string;
  title: string;
  url: string;
  priceLabel?: string;
  note?: string;
};

export type ShopifyConfig = {
  enabled: boolean;
  storeName: string;
  shopUrl: string;
  products: ShopLink[];
};

function cleanUrl(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  if (!s) return "";
  try {
    const u = new URL(s);
    return u.protocol === "https:" ? u.toString().replace(/\/$/, "") : "";
  } catch {
    return "";
  }
}

export function getShopifyConfig(): ShopifyConfig {
  const shopUrl = cleanUrl(import.meta.env.VITE_SHOPIFY_STORE_URL);
  const storeName =
    ((import.meta.env.VITE_SHOPIFY_STORE_NAME as string | undefined) || "").trim() ||
    "BKSPC Shop";
  // Optional JSON list: [{"id":"1","title":"Tee","url":"https://...","priceLabel":"$40"}]
  let products: ShopLink[] = [];
  const raw = (import.meta.env.VITE_SHOPIFY_PRODUCTS as string | undefined) || "";
  if (raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        products = parsed
          .map((p: any, i: number) => ({
            id: String(p?.id || i),
            title: String(p?.title || "Item").slice(0, 80),
            url: cleanUrl(p?.url),
            priceLabel: p?.priceLabel ? String(p.priceLabel).slice(0, 40) : undefined,
            note: p?.note ? String(p.note).slice(0, 120) : undefined,
          }))
          .filter((p: ShopLink) => p.url && p.title);
      }
    } catch {
      /* ignore bad env JSON */
    }
  }
  return { enabled: Boolean(shopUrl), storeName, shopUrl, products };
}
