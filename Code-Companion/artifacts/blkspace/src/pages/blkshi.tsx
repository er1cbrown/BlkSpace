import { useEffect, useState } from "react";
import { Link } from "wouter";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LinkDeskCard } from "@/components/media/LinkDeskCard";
import { LinkSpace } from "@/components/media/LinkSpace";
import { SendmeLaneCard } from "@/components/weixnet/SendmeLaneCard";
import { listMixtapes } from "@/lib/audio-mixtapes";
import { Bi9BookCard } from "@/components/economy/Bi9BookCard";
import { getBkspcConfig } from "@/lib/bkspc-config";
import { BLKCORE_BOOKS } from "@/lib/blkcore-finance";
import { PaperTradePanel } from "@/components/economy/PaperTradePanel";

type LaneStatus = {
  chainSocket: string;
  nostr?: { reachable?: boolean; relays?: { url: string; ok: boolean }[] };
  bi9?: { reachable?: boolean; chainId?: number | null; contract?: string; deployed?: boolean; trades?: boolean; cashOut?: boolean; executionLive?: boolean; detail?: string };
  bkspc?: {
    reachable?: boolean;
    health?: string;
    cluster?: string;
    mint?: string;
    configured?: boolean;
    trades?: boolean;
    cashOut?: boolean;
    executionLive?: boolean;
    detail?: string;
  };
  iroh?: { relayHttp?: boolean; localNode?: boolean; detail?: string };
  sendme?: { installed?: boolean; detail?: string };
  rns?: {
    installed?: boolean;
    localTcp?: boolean;
    listen?: string;
    detail?: string;
  };
  lane?: { social?: string; file?: string; detail?: string };
};

export default function BlkshiPage() {
  const [status, setStatus] = useState<LaneStatus | null>(null);
  const [statusError, setStatusError] = useState("");

  useEffect(() => {
    let cancel = false;
    fetch("/api/weixnet/status")
      .then(async (res) => {
        if (!res.ok) throw new Error("Status route did not answer.");
        return (await res.json()) as LaneStatus;
      })
      .then((body) => {
        if (!cancel) setStatus(body);
      })
      .catch((error: unknown) => {
        if (!cancel) {
          setStatusError(
            error instanceof Error
              ? error.message
              : "Status route did not answer.",
          );
        }
      });
    return () => {
      cancel = true;
    };
  }, []);

  const relayUp = status?.nostr?.relays?.filter((row) => row.ok).length ?? 0;
  const relayTotal = status?.nostr?.relays?.length ?? 0;

  return (
    <AppShell>
      <div className="max-w-2xl space-y-4">
        <h1 className="text-2xl font-bold">BLKSHI</h1>
        <p className="text-sm text-muted-foreground">
          The finance room on bkspc.app. It sits next to the yard. It is not a
          separate website, a prediction book, or a price chart.
        </p>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Practice ledger</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <p>
              Joining a yard grants 50 WB once, in that yard only. After Yard
              Cred 15 there, the yard grants that university's mark and does not
              mint more WeixBucks. A tip still pays the published fee into the
              yard pool. An empty pool pays 0.
            </p>
            <p>
              Yard Cred is reputation. It is not spendable and it does not
              convert into WeixBucks.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Audio editions / NFT ledger</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <p>
              A mixtape listed from Audio is a BlkCore catalog row: a copy count
              priced in WeixBucks. BLKSHI shows that row. It does not take the
              trade. An on-chain NFT mint only happens in the desktop/Tauri flow when explicitly minted.
            </p>
            {listMixtapes().length === 0 ? (
              <p>No audio editions on this device.</p>
            ) : (
              <ul className="space-y-1">
                {listMixtapes().map((mix) => (
                  <li key={mix.id}>
                    {mix.title} · {mix.priceWb > 0 ? `${mix.priceWb} WB` : "free"} · {mix.editionSize} copies
                    {mix.listingId ? ` · sale #${mix.listingId}` : " · not listed"} · chain NFT: {mix.listingId ? "only if minted in desktop" : "n/a"}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-4">
              <Link href="/audio" className="underline text-sm">Open Audio</Link>
              <Link href="/wallet" className="underline text-sm">Open Wallet/Ledger</Link>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Settlement status</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            {(() => {
              const bk = getBkspcConfig();
              const bi9 = BLKCORE_BOOKS.bi9;
              return (
                <>
                  <p>
                    WeixBucks (WB) are in-yard practice points. They are not
                    cash and not sold for USD.
                  </p>
                  <p>
                    BKSPC (Solana): {bk.isMintConfigured ? `mint ${bk.mint}` : "mint not configured"}.
                    {bk.isMintConfigured
                      ? ` Settlement rule: ${bk.ratio.toLocaleString()} WB = 1 BKSPC by explicit withdrawal.`
                      : " WB→BKSPC settlement/cash-out remains gated until a funded mint is wired."}
                    {status?.bkspc?.reachable ? ` RPC: reachable (${status.bkspc.cluster ?? bk.cluster}).` : " RPC: not reachable."}
                    {` Real-money execution: ${status?.bkspc?.executionLive ? "live" : "not wired"}.`}
                  </p>
                  <p>
                    {bi9.name} ({bi9.symbol}, {bi9.chain} ERC-20): {bi9.deployed ? "deployed" : "not deployed"}
                    {status?.bi9?.contract ? ` (contract ${status.bi9.contract})` : ", contract address empty"}. Cap {bi9.cap}, supply {bi9.totalSupply}.
                    WB does not convert to {bi9.symbol}.
                  </p>
                  <p>
                    BlkSpace will not ask you to send SOL, HYPE, or dollars to a
                    personal wallet to “finish the coin.”
                  </p>
                </>
              );
            })()}
          </CardContent>
        </Card>
        <Bi9BookCard className="border-primary/15" />
        <PaperTradePanel />
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Learn the real markets</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-2">
            <p>
              Stocks, bonds, futures, and options are contracts. You can lose
              the money you put in. This yard does not place those trades and it
              does not promise a profit.
            </p>
            <p>
              Read the basics at{" "}
              <a
                className="underline"
                href="https://www.investor.gov/introduction-investing/investing-basics"
                target="_blank"
                rel="noreferrer"
              >
                Investor.gov
              </a>{" "}
              and{" "}
              <a
                className="underline"
                href="https://www.cftc.gov/LearnAndProtect"
                target="_blank"
                rel="noreferrer"
              >
                the CFTC Learn and Protect page
              </a>
              . Coinbase Learn is a reading room for the assets a brokerage
              lists. It is not a buy button inside BKSPC.
            </p>
            <p>
              <a
                className="underline"
                href="https://www.coinbase.com/learn"
                target="_blank"
                rel="noreferrer"
              >
                Coinbase Learn
              </a>
            </p>
            <p>
              Grants, scholarships, internships, and sponsorships pay for work
              and study. They do not depend on a coin price. Those leads live on
              Connect.
            </p>
            <Button variant="outline" asChild>
              <Link href="/connect">Open Connect</Link>
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Chain socket</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground space-y-3">
            <p>
              Real-money trading/cash-out remain gated. A reachable read socket
              is not a funded mint and does not enable execution.
            </p>
            {statusError ? <p>{statusError}</p> : null}
            {status ? (
              <ul className="space-y-1">
                <li>
                  WeixNet relays: {relayUp} of {relayTotal} answered. Text lane:{" "}
                  {status.lane?.social || "unknown"}. File lane:{" "}
                  {status.lane?.file || "unknown"}.
                </li>
                <li>
                  BI9: Ethereum{" "}
                  {status.bi9?.reachable
                    ? `chain ${status.bi9.chainId} answered`
                    : "did not answer"}
                  . {status.bi9?.deployed ? "Contract configured." : "Contract not configured."}{" "}
                  Trades {status.bi9?.trades ? "gate on" : "closed"} / cash-out {status.bi9?.cashOut ? "gate on" : "closed"} / execution {status.bi9?.executionLive ? "live" : "not wired"}.
                </li>
                <li>
                  BKSPC coin: Solana {status.bkspc?.cluster} health{" "}
                  {status.bkspc?.reachable
                    ? status.bkspc.health || "ok"
                    : "down"}
                  . {status.bkspc?.configured ? "Mint configured." : "Mint not configured."}{" "}
                  Trades {status.bkspc?.trades ? "gate on" : "closed"} / cash-out {status.bkspc?.cashOut ? "gate on" : "closed"} / execution {status.bkspc?.executionLive ? "live" : "not wired"}.
                </li>
                <li>
                  Iroh: relay HTTPS{" "}
                  {status.iroh?.relayHttp ? "answered" : "silent"}.{" "}
                  {status.iroh?.detail}
                </li>
                <li>Sendme: {status.sendme?.detail}</li>
                <li>RNS: {status.rns?.detail}</li>
              </ul>
            ) : statusError ? null : (
              <p>Checking sockets…</p>
            )}
            <Button variant="outline" asChild>
              <Link href="/terms">Read the terms</Link>
            </Button>
          </CardContent>
        </Card>
        <LinkSpace />
        <LinkDeskCard />
        <SendmeLaneCard fileLane={status?.lane?.file} />
      </div>
    </AppShell>
  );
}
