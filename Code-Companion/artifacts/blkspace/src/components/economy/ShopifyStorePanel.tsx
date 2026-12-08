import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { getShopifyConfig } from "@/lib/shopify-store";
import { ExternalLink, ShoppingBag } from "lucide-react";

export function ShopifyStorePanel() {
  const shop = getShopifyConfig();
  return (
    <Card className="border-primary/10">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2">
          <ShoppingBag className="w-4 h-4 text-primary" />
          Merch shop
          <Badge variant={shop.enabled ? "secondary" : "outline"} className="text-[10px]">
            {shop.enabled ? "live link" : "setup needed"}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Real-world merch checkout (Shopify/external). This is separate from WB/BKSPC settlement.
        </p>
        {shop.enabled ? (
          <div className="space-y-2">
            <a
              href={shop.shopUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 underline"
            >
              Open {shop.storeName} <ExternalLink className="w-3.5 h-3.5" />
            </a>
            {shop.products.length > 0 && (
              <div className="space-y-1">
                {shop.products.map((p) => (
                  <a
                    key={p.id}
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between rounded-md border px-3 py-2 hover:bg-muted/40"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">{p.title}</p>
                      {p.note && <p className="text-xs text-muted-foreground truncate">{p.note}</p>}
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0 ml-3">
                      {p.priceLabel || "View"} ↗
                    </span>
                  </a>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="text-xs text-muted-foreground space-y-1">
            <p>Not configured. Set env vars to enable:</p>
            <p className="font-mono">VITE_SHOPIFY_STORE_URL=https://your-store.myshopify.com</p>
            <p className="font-mono">VITE_SHOPIFY_STORE_NAME=BKSPC Shop</p>
            <p className="font-mono">VITE_SHOPIFY_PRODUCTS=[{`{"title":"Tee","url":"https://...","priceLabel":"$40"}`}]</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
