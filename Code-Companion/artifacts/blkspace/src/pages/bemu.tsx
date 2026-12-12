import { useEffect, useMemo, useState } from "react";
import { Link } from "wouter";
import { AppShell } from "@/components/layout/AppShell";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import {
  BadgeCheck,
  Flame,
  Gift,
  Package,
  Search,
  ShoppingBag,
  Sparkles,
  Store,
  TicketPercent,
  Truck,
  Wallet,
} from "lucide-react";
import { getCurrentHandle } from "@/lib/auth";
import { BEMU_CATEGORIES, BEMU_PRODUCTS, type BemuCategory } from "@/lib/bemu-catalog";
import {
  BEMU_PROMOS,
  BLKBUCKS,
  applyPromo,
  applyReferralCode,
  awardPurchasePoints,
  claimDailyStreak,
  getBemuRewards,
  redeemBemuPoints,
} from "@/lib/bemu-rewards";
import { useTauriMarketplace, useAppBuyMarketplaceListing } from "@/hooks/use-app-data";
import { itemTypeLabel, shopBuyerLine } from "@/lib/myyard-catalog";

type CartLine = { id: string; title: string; priceWb: number; qty: number; seller: string; source: "catalog" | "yard" };

const CART_KEY = "blkspace_bemu_cart_v1";

function loadCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(CART_KEY);
    return raw ? (JSON.parse(raw) as CartLine[]) : [];
  } catch {
    return [];
  }
}
function saveCart(lines: CartLine[]) {
  localStorage.setItem(CART_KEY, JSON.stringify(lines));
}

export default function BemuPage() {
  const handle = getCurrentHandle() || "guest";
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<BemuCategory | "all">("all");
  const [cart, setCart] = useState<CartLine[]>(() => loadCart());
  const [rewards, setRewards] = useState(() => getBemuRewards(handle));
  const [promoCode, setPromoCode] = useState("");
  const [refCode, setRefCode] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<{ code: string; discountWb: number; bonusPoints: number } | null>(null);
  const [redeemPoints, setRedeemPoints] = useState(0);
  const { data: yardListings = [] } = useTauriMarketplace();
  const buyYard = useAppBuyMarketplaceListing();

  useEffect(() => { saveCart(cart); }, [cart]);
  useEffect(() => { setRewards(getBemuRewards(handle)); }, [handle]);

  const products = useMemo(() => {
    const q = query.trim().toLowerCase();
    return BEMU_PRODUCTS.filter((p) => {
      if (category !== "all" && p.category !== category) return false;
      if (!q) return true;
      return [p.title, p.seller, p.category, p.tag, p.blurb].join(" ").toLowerCase().includes(q);
    });
  }, [query, category]);

  const yardPicks = useMemo(() => {
    return (yardListings as any[]).filter((l) => !l.soldTo).slice(0, 6);
  }, [yardListings]);

  const subtotal = cart.reduce((s, l) => s + l.priceWb * l.qty, 0);
  const promoDiscount = appliedPromo?.discountWb || 0;
  const pointsDiscount = Math.min(subtotal - promoDiscount, Math.floor(redeemPoints * BLKBUCKS.redeem.pointValueWb));
  const total = Math.max(0, subtotal - promoDiscount - pointsDiscount);
  const earnPreview = Math.floor(total * BLKBUCKS.earn.purchasePerWb);

  function addToCart(line: Omit<CartLine, "qty">) {
    setCart((prev) => {
      const found = prev.find((p) => p.id === line.id);
      if (found) return prev.map((p) => p.id === line.id ? { ...p, qty: p.qty + 1 } : p);
      return [...prev, { ...line, qty: 1 }];
    });
    toast.success("Added to BEMU cart");
  }

  function updateQty(id: string, qty: number) {
    setCart((prev) => prev.map((p) => p.id === id ? { ...p, qty: Math.max(1, qty) } : p));
  }
  function removeLine(id: string) { setCart((prev) => prev.filter((p) => p.id !== id)); }

  function onClaimStreak() {
    const res = claimDailyStreak(handle);
    setRewards(res.state);
    if (res.claimed) toast.success(`+${res.points} BlkBucks claimed`);
    else toast("Streak already claimed today");
  }

  function onApplyPromo() {
    const res = applyPromo(handle, promoCode, subtotal);
    setRewards(res.state);
    if (!res.ok) { toast.error(res.message); return; }
    setAppliedPromo({ code: promoCode.trim().toUpperCase(), discountWb: res.discountWb, bonusPoints: res.bonusPoints });
    toast.success(`Promo applied: ${res.message}`);
  }

  function onApplyReferral() {
    const res = applyReferralCode(handle, refCode);
    setRewards(res.state);
    if (res.applied) toast.success(res.message); else toast.error(res.message);
  }

  async function checkout() {
    if (cart.length === 0) { toast.error("Cart is empty"); return; }
    if (subtotal <= 0) return;
    const redeemRes = redeemBemuPoints(handle, redeemPoints, subtotal - promoDiscount);
    const finalTotal = Math.max(0, subtotal - promoDiscount - redeemRes.discountWb);
    const next = awardPurchasePoints(handle, finalTotal);
    setRewards(next);
    setCart([]);
    setAppliedPromo(null);
    setRedeemPoints(0);
    saveCart([]);
    toast.success(`BEMU order placed (demo). Paid ${finalTotal} WB · earned ${Math.floor(finalTotal * BLKBUCKS.earn.purchasePerWb)} BB`);
    if (redeemRes.discountWb > 0) toast(`Redeemed ${redeemRes.redeemed} BB for -${redeemRes.discountWb} WB`);
  }

  async function buyYardListing(listing: any) {
    try {
      await buyYard.mutateAsync(listing.id);
      const next = awardPurchasePoints(handle, Number(listing.price || 0));
      setRewards(next);
      toast.success(`Bought on Yard Sale. +${Math.floor(Number(listing.price || 0) * BLKBUCKS.earn.purchasePerWb)} BB`);
    } catch (e: any) {
      toast.error(e?.message || "Could not buy listing");
    }
  }

  return (
    <AppShell wide>
      <div className="mx-auto max-w-7xl space-y-4">
        <div className="rounded-2xl border bg-gradient-to-r from-orange-500/15 via-background to-amber-500/10 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-black">B</div>
                <div>
                  <h1 className="text-2xl font-black tracking-tight">BEMU</h1>
                  <p className="text-xs text-muted-foreground">Black-owned marketplace for goods, services, and digital drops.</p>
                </div>
                <Badge className="ml-2">beta</Badge>
              </div>
              <p className="max-w-2xl text-sm text-muted-foreground">
                Shop Black-owned sellers, book services, and earn <span className="font-semibold text-foreground">BlkBucks</span> rewards.
                Dual currency: <span className="font-semibold text-foreground">WB</span> for checkout + <span className="font-semibold text-foreground">BB</span> for promos/perks (no cash-out).
              </p>
              <div className="flex flex-wrap gap-2 text-xs">
                <Badge variant="secondary" className="gap-1"><BadgeCheck className="h-3 w-3" /> Verified sellers</Badge>
                <Badge variant="secondary" className="gap-1"><Truck className="h-3 w-3" /> Goods + services</Badge>
                <Badge variant="secondary" className="gap-1"><Gift className="h-3 w-3" /> Rewards + streaks</Badge>
                <Badge variant="secondary" className="gap-1"><TicketPercent className="h-3 w-3" /> Promos & drops</Badge>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:min-w-[420px]">
              <Stat label="BlkBucks" value={`${rewards.points} BB`} />
              <Stat label="Streak" value={`${rewards.streakDays} days`} />
              <Stat label="Cart" value={`${cart.reduce((a,b)=>a+b.qty,0)} items`} />
              <Stat label="Subtotal" value={`${subtotal} WB`} />
            </div>
          </div>
        </div>

        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            <Card>
              <CardContent className="p-3 space-y-3">
                <div className="flex flex-col gap-2 md:flex-row">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search fashion, beauty, tech, books, services..." className="pl-9" />
                  </div>
                  <Button variant="outline" onClick={onClaimStreak} className="gap-2"><Flame className="h-4 w-4" /> Claim daily streak</Button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {BEMU_CATEGORIES.map((c) => (
                    <Button key={c.id} size="sm" variant={category === c.id ? "default" : "outline"} onClick={() => setCategory(c.id)} className="rounded-full">
                      {c.label}
                    </Button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((p) => (
                <Card key={p.id} className="overflow-hidden border-primary/10">
                  <div className="aspect-[4/3] bg-muted overflow-hidden">
                    <img src={p.image} alt={p.title} className="h-full w-full object-cover" loading="lazy" />
                  </div>
                  <CardContent className="p-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold leading-tight">{p.title}</p>
                        <p className="text-xs text-muted-foreground flex items-center gap-1">{p.seller} {p.verified && <BadgeCheck className="h-3 w-3 text-primary" />}</p>
                      </div>
                      <Badge variant="secondary" className="capitalize">{p.tag}</Badge>
                    </div>
                    <p className="text-xs text-muted-foreground line-clamp-2">{p.blurb}</p>
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span className="capitalize">{p.kind}</span>
                      <span>★ {p.rating} ({p.reviews})</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-baseline gap-2">
                        <span className="text-lg font-bold">{p.priceWb} <span className="text-xs font-medium text-muted-foreground">WB</span></span>
                        {p.compareAtWb && <span className="text-xs text-muted-foreground line-through">{p.compareAtWb} WB</span>}
                      </div>
                      <span className="text-[11px] text-muted-foreground">{p.delivery}</span>
                    </div>
                    <div className="flex gap-2">
                      <Button size="sm" className="flex-1" onClick={() => addToCart({ id: p.id, title: p.title, priceWb: p.priceWb, seller: p.seller, source: "catalog" })}>
                        Add to cart
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => { addToCart({ id: p.id, title: p.title, priceWb: p.priceWb, seller: p.seller, source: "catalog" }); toast("Checkout from cart when ready"); }}>
                        <ShoppingBag className="h-4 w-4" />
                      </Button>
                    </div>
                    <p className="text-[10px] text-muted-foreground">Earn +{Math.max(1, Math.floor(p.priceWb * BLKBUCKS.earn.purchasePerWb))} BB</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-bold flex items-center gap-2"><Store className="h-4 w-4 text-primary" /> From Yard Sale sellers</h2>
                    <p className="text-xs text-muted-foreground">Real listings from your BlkSpace marketplace, with BEMU rewards.</p>
                  </div>
                  <Link href="/wallet"><Button size="sm" variant="outline">Open full marketplace</Button></Link>
                </div>
                {yardPicks.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No active Yard Sale listings yet. List one from Wallet/Yard Sale.</p>
                ) : (
                  <div className="grid gap-2 md:grid-cols-2">
                    {yardPicks.map((item: any) => (
                      <div key={item.id} className="rounded-lg border p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium text-sm truncate">{item.title}</p>
                          <p className="text-xs text-muted-foreground truncate">@{item.sellerHandle} · {itemTypeLabel(item.itemType)}</p>
                          <p className="text-[10px] text-muted-foreground mt-1 line-clamp-1">{shopBuyerLine(item)}</p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-semibold text-sm">{item.price} WB</p>
                          <Button size="sm" variant="secondary" className="mt-1" disabled={buyYard.isPending} onClick={() => buyYardListing(item)}>Buy</Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <Card className="border-primary/20">
              <CardContent className="p-4 space-y-3">
                <h2 className="font-bold flex items-center gap-2"><Wallet className="h-4 w-4 text-primary" /> Cart / Checkout</h2>
                {cart.length === 0 ? <p className="text-sm text-muted-foreground">Your cart is empty.</p> : (
                  <div className="space-y-2">
                    {cart.map((line) => (
                      <div key={line.id} className="flex items-center gap-2 text-sm">
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-medium">{line.title}</p>
                          <p className="text-[11px] text-muted-foreground">{line.seller} · {line.priceWb} WB</p>
                        </div>
                        <Input type="number" min={1} value={line.qty} onChange={(e)=>updateQty(line.id, Number(e.target.value||1))} className="w-16 h-8" />
                        <Button size="sm" variant="ghost" onClick={() => removeLine(line.id)}>×</Button>
                      </div>
                    ))}
                  </div>
                )}
                <div className="border-t pt-3 space-y-1 text-sm">
                  <Row label="Subtotal" value={`${subtotal} WB`} />
                  <Row label="Promo" value={`-${promoDiscount} WB`} />
                  <Row label="BlkBucks discount" value={`-${pointsDiscount} WB`} />
                  <Row label="Total" value={`${total} WB`} bold />
                  <p className="text-[11px] text-muted-foreground">You’ll earn about {earnPreview} BB on this order.</p>
                </div>
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <Input placeholder="Promo code" value={promoCode} onChange={(e)=>setPromoCode(e.target.value)} />
                    <Button variant="outline" onClick={onApplyPromo}>Apply</Button>
                  </div>
                  <div className="flex gap-2">
                    <Input type="number" min={0} max={rewards.points} placeholder="Redeem BB" value={redeemPoints || ""} onChange={(e)=>setRedeemPoints(Math.max(0, Number(e.target.value||0)))} />
                    <Button variant="outline" onClick={()=>setRedeemPoints(Math.min(rewards.points, Math.floor((subtotal-promoDiscount) * BLKBUCKS.redeem.maxPercentOfOrder / BLKBUCKS.redeem.pointValueWb)))}>Max</Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">BB redeem: 10 BB = 1 WB off, max 20% of order. No cash-out.</p>
                </div>
                <Button className="w-full" onClick={checkout} disabled={cart.length===0}>Checkout (demo WB)</Button>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-3">
                <h3 className="font-semibold flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> Rewards & promos</h3>
                <div className="text-xs text-muted-foreground space-y-1">
                  <p>Balance: <span className="font-semibold text-foreground">{rewards.points} BB</span> · lifetime {rewards.lifetimeEarned}</p>
                  <p>Referral code: <span className="font-mono text-foreground">{rewards.referralCode}</span></p>
                </div>
                <div className="flex gap-2">
                  <Input placeholder="Enter referral code" value={refCode} onChange={(e)=>setRefCode(e.target.value)} />
                  <Button variant="outline" onClick={onApplyReferral}>Apply</Button>
                </div>
                <div className="space-y-2">
                  {BEMU_PROMOS.map((promo) => (
                    <button key={promo.id} className="w-full text-left rounded-lg border p-2 hover:bg-muted/40" onClick={() => setPromoCode(promo.code)}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium">{promo.title}</p>
                        <Badge variant="outline">{promo.code}</Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{promo.description}</p>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-4 space-y-2">
                <h3 className="font-semibold flex items-center gap-2"><Package className="h-4 w-4 text-primary" /> Seller / trust</h3>
                <ul className="text-xs text-muted-foreground space-y-1">
                  <li>• Verified Black-owned seller badges (manual/partner verification).</li>
                  <li>• Goods, digital products, and services in one cart.</li>
                  <li>• WB checkout now; BB rewards for retention (closed-loop).</li>
                  <li>• Use Yard Sale for P2P escrow offers; BEMU for storefront discovery.</li>
                </ul>
                <div className="flex gap-2 pt-1">
                  <Link href="/communities" className="flex-1"><Button size="sm" variant="outline" className="w-full">Find sellers</Button></Link>
                  <Link href="/wallet" className="flex-1"><Button size="sm" variant="outline" className="w-full">List item</Button></Link>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border bg-background/70 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="font-bold">{value}</p>
    </div>
  );
}
function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return <div className={`flex items-center justify-between ${bold ? "font-semibold" : ""}`}><span className="text-muted-foreground">{label}</span><span>{value}</span></div>;
}
