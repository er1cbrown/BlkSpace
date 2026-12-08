import { useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  holdingValueUsd,
  loadPaperBook,
  paperTrade,
  pnlUsd,
  resetPaperBook,
  setPaperPrice,
  tickPaperPrices,
  totalValueUsd,
  type PaperAsset,
} from "@/lib/paper-trade";
import { getBkspcConfig } from "@/lib/bkspc-config";
import { BLKCORE_BOOKS } from "@/lib/blkcore-finance";
import { toast } from "sonner";

const ASSETS: PaperAsset[] = ["BKSPC", "BI9"];

export function PaperTradePanel() {
  const [book, setBook] = useState(loadPaperBook);
  const [asset, setAsset] = useState<PaperAsset>("BKSPC");
  const [usd, setUsd] = useState("25");
  const [priceDraft, setPriceDraft] = useState(String(book.prices[asset]));
  const cfg = getBkspcConfig();
  const bi9 = BLKCORE_BOOKS.bi9;

  const pnl = useMemo(() => pnlUsd(book), [book]);
  const total = useMemo(() => totalValueUsd(book), [book]);

  const run = (side: "buy" | "sell") => {
    try {
      const next = paperTrade(book, asset, side, Number(usd));
      setBook(next);
      toast.success(`${side === "buy" ? "Bought" : "Sold"} ${asset} (paper)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Trade failed");
    }
  };

  const applyPrice = () => {
    const n = Number(priceDraft);
    if (!Number.isFinite(n) || n <= 0) { toast.error("Enter a valid price"); return; }
    const next = setPaperPrice(book, asset, n);
    setBook(next);
  };

  const onAsset = (a: PaperAsset) => {
    setAsset(a);
    setPriceDraft(String(book.prices[a]));
  };

  return (
    <Card className="border-primary/10">
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2 flex-wrap">
          Paper trade (simulation)
          <Badge variant="outline" className="text-[10px]">no real money</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Local-only practice. Uses mock prices, not real liquidity. BKSPC live mint: {cfg.isMintConfigured ? "configured" : "not configured"}.
          BI9 contract: {bi9.deployed ? "configured" : "not deployed"}.
        </p>
        <div className="grid grid-cols-3 gap-2 text-xs">
          <div className="rounded-md border p-2"><p className="text-muted-foreground">Paper cash</p><p className="font-bold">${book.cashUsd.toFixed(2)}</p></div>
          <div className="rounded-md border p-2"><p className="text-muted-foreground">Total value</p><p className="font-bold">${total.toFixed(2)}</p></div>
          <div className="rounded-md border p-2"><p className="text-muted-foreground">PnL</p><p className={`font-bold ${pnl >= 0 ? "text-emerald-600" : "text-red-500"}`}>{pnl >= 0 ? "+" : ""}${pnl.toFixed(2)}</p></div>
        </div>

        <div className="flex gap-2 flex-wrap">
          {ASSETS.map((a) => (
            <Button key={a} size="sm" variant={asset === a ? "default" : "outline"} onClick={() => onAsset(a)}>{a}</Button>
          ))}
          <Button size="sm" variant="outline" onClick={() => setBook(tickPaperPrices(book))}>Tick prices</Button>
          <Button size="sm" variant="ghost" onClick={() => { setBook(resetPaperBook()); setPriceDraft(String(PAPER_DEFAULTS_PRICE(asset))); }}>Reset</Button>
        </div>

        <div className="rounded-md border p-2 space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="font-medium">{asset} mock price: ${book.prices[asset].toFixed(6)}</p>
            <p className="text-xs text-muted-foreground">you hold {book.holdings[asset].toFixed(6)} (${holdingValueUsd(book, asset).toFixed(2)})</p>
          </div>
          <div className="flex gap-2 flex-wrap items-end">
            <label className="text-xs">Set price (USD)
              <Input className="h-8 w-32 mt-1" value={priceDraft} onChange={(e) => setPriceDraft(e.target.value)} />
            </label>
            <Button size="sm" variant="outline" onClick={applyPrice}>Set</Button>
            <label className="text-xs">Amount (USD)
              <Input className="h-8 w-28 mt-1" value={usd} onChange={(e) => setUsd(e.target.value)} />
            </label>
            <Button size="sm" onClick={() => run("buy")}>Buy (paper)</Button>
            <Button size="sm" variant="secondary" onClick={() => run("sell")}>Sell (paper)</Button>
          </div>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium">Recent paper trades</p>
          {book.trades.length === 0 ? (
            <p className="text-xs text-muted-foreground">No trades yet.</p>
          ) : (
            <ul className="text-xs text-muted-foreground space-y-1 max-h-40 overflow-auto">
              {book.trades.slice(0, 8).map((t) => (
                <li key={t.id}>
                  {new Date(t.at).toLocaleTimeString()} · {t.side} {t.asset} · ${t.usd.toFixed(2)} @ ${t.price.toFixed(6)} ({t.qty.toFixed(6)})
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function PAPER_DEFAULTS_PRICE(asset: PaperAsset) {
  return asset === "BKSPC" ? 0.01 : 0.001;
}
