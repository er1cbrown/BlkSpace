/**
 * BlkCore finance books.
 *
 * WeixBucks (WB) price yard listings and are in-app practice points only.
 * BKSPC is the only settlement path for earned WB (explicit withdrawal,
 * only when a funded mint is configured). BI9 is recorded as an Ethereum
 * treasury book; undeployed/empty address means not buyable/mintable here.
 *
 * Decision: docs/canonical-chain-decision.md. Contract: BI9.sol cap 0.
 */
import { BRAND } from "@/lib/brand";

export const BLKCORE_BOOKS = {
  weixBucks: {
    symbol: "WB" as const,
    name: "WeixBucks",
    pricesYardSale: true,
    settlesWeixBucks: false,
    acceptsWeixBucks: true,
  },
  bkspc: {
    symbol: "BKSPC" as const,
    name: "BKSPC Coin",
    chain: "Solana",
    pricesYardSale: false,
    settlesWeixBucks: true,
    wbRatio: 1000,
    explicitWithdrawalOnly: true,
  },
  externalMerch: {
    provider: "shopify" as const,
    pricesYardSale: false,
    settlesWeixBucks: false,
    note: "External USD checkout link; separate from WB/BKSPC.",
  },
  bi9: {
    symbol: BRAND.bi9Symbol,
    name: BRAND.bi9Name,
    chain: BRAND.bi9Chain,
    chainId: Number((import.meta.env.VITE_BI9_CHAIN_ID as string | undefined) || 1) || 1,
    standard: "ERC-20" as const,
    deployed: Boolean(((import.meta.env.VITE_BI9_CONTRACT as string | undefined) || "").trim()),
    contract: (((import.meta.env.VITE_BI9_CONTRACT as string | undefined) || "").trim()),
    cap: 0,
    minterSet: false,
    totalSupply: 0,
    pricesYardSale: false,
    settlesWeixBucks: false,
    acceptsWeixBucks: false,
    paysWeixBucks: false,
  },
} as const;

/** Yard Sale listings are denominated in WeixBucks. */
export function listingPriceSymbol(): "WB" {
  return "WB";
}

/** BI9 and BKSPC cannot be the price of a BlkCore listing. */
export function bookCanPriceYardSale(symbol: string): boolean {
  if (symbol === BLKCORE_BOOKS.bi9.symbol) return false;
  if (symbol === BLKCORE_BOOKS.bkspc.symbol) return false;
  return symbol === BLKCORE_BOOKS.weixBucks.symbol;
}
