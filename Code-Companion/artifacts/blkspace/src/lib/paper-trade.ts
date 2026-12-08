/**
 * Local-only paper trading simulation. NO real money, NO chain, NO orders.
 * Used to practice the BKSPC/BI9 flow until real mints/contracts + liquidity exist.
 */
export type PaperAsset = "BKSPC" | "BI9";

export type PaperTrade = {
  id: string;
  at: number;
  asset: PaperAsset;
  side: "buy" | "sell";
  usd: number;
  qty: number;
  price: number;
};

export type PaperBook = {
  cashUsd: number;
  holdings: Record<PaperAsset, number>;
  avgCost: Record<PaperAsset, number>;
  trades: PaperTrade[];
  prices: Record<PaperAsset, number>;
};

const KEY = "bkspc_paper_trade_v1";

export const PAPER_DEFAULTS: PaperBook = {
  cashUsd: 300,
  holdings: { BKSPC: 0, BI9: 0 },
  avgCost: { BKSPC: 0, BI9: 0 },
  trades: [],
  prices: { BKSPC: 0.01, BI9: 0.001 }, // mock prices only
};

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

export function loadPaperBook(): PaperBook {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(PAPER_DEFAULTS);
    const p = JSON.parse(raw) as Partial<PaperBook>;
    return {
      cashUsd: typeof p.cashUsd === "number" ? p.cashUsd : PAPER_DEFAULTS.cashUsd,
      holdings: { ...PAPER_DEFAULTS.holdings, ...(p.holdings || {}) },
      avgCost: { ...PAPER_DEFAULTS.avgCost, ...(p.avgCost || {}) },
      trades: Array.isArray(p.trades) ? p.trades.slice(0, 200) : [],
      prices: { ...PAPER_DEFAULTS.prices, ...(p.prices || {}) },
    };
  } catch {
    return structuredClone(PAPER_DEFAULTS);
  }
}

export function savePaperBook(book: PaperBook) {
  localStorage.setItem(KEY, JSON.stringify(book));
}

export function resetPaperBook(): PaperBook {
  const b = structuredClone(PAPER_DEFAULTS);
  savePaperBook(b);
  return b;
}

export function setPaperPrice(book: PaperBook, asset: PaperAsset, price: number): PaperBook {
  const next = structuredClone(book);
  next.prices[asset] = clamp(price, 0.000001, 1_000_000);
  savePaperBook(next);
  return next;
}

/** Random-walk tick for simulation only. */
export function tickPaperPrices(book: PaperBook): PaperBook {
  const next = structuredClone(book);
  (Object.keys(next.prices) as PaperAsset[]).forEach((a) => {
    const pct = (Math.random() - 0.5) * 0.12; // +/-6%
    next.prices[a] = Math.max(0.000001, Number((next.prices[a] * (1 + pct)).toFixed(6)));
  });
  savePaperBook(next);
  return next;
}

export function paperTrade(
  book: PaperBook,
  asset: PaperAsset,
  side: "buy" | "sell",
  usd: number,
): PaperBook {
  const amount = Number(usd);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error("Enter a USD amount.");
  const next = structuredClone(book);
  const price = next.prices[asset];
  if (!(price > 0)) throw new Error("Price unavailable.");
  const qty = amount / price;
  if (side === "buy") {
    if (amount > next.cashUsd + 1e-9) throw new Error("Not enough paper cash.");
    const prevQty = next.holdings[asset];
    const prevCost = next.avgCost[asset] * prevQty;
    next.cashUsd = Number((next.cashUsd - amount).toFixed(6));
    next.holdings[asset] = Number((prevQty + qty).toFixed(8));
    next.avgCost[asset] = next.holdings[asset] > 0 ? (prevCost + amount) / next.holdings[asset] : 0;
  } else {
    if (qty > next.holdings[asset] + 1e-9) throw new Error("Not enough paper holdings.");
    next.holdings[asset] = Number((next.holdings[asset] - qty).toFixed(8));
    next.cashUsd = Number((next.cashUsd + amount).toFixed(6));
    if (next.holdings[asset] <= 0) { next.holdings[asset] = 0; next.avgCost[asset] = 0; }
  }
  next.trades.unshift({
    id: `pt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    at: Date.now(),
    asset,
    side,
    usd: Number(amount.toFixed(6)),
    qty: Number(qty.toFixed(8)),
    price,
  });
  next.trades = next.trades.slice(0, 200);
  savePaperBook(next);
  return next;
}

export function holdingValueUsd(book: PaperBook, asset: PaperAsset): number {
  return book.holdings[asset] * book.prices[asset];
}

export function totalValueUsd(book: PaperBook): number {
  return book.cashUsd + holdingValueUsd(book, "BKSPC") + holdingValueUsd(book, "BI9");
}

export function pnlUsd(book: PaperBook): number {
  return totalValueUsd(book) - PAPER_DEFAULTS.cashUsd;
}
