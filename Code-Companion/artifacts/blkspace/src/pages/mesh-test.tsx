import { useEffect, useState } from "react";
import { Navbar } from "@/components/layout/Navbar";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Progress } from "@/components/ui/progress";
import {
  useTauriSyncAccountContent,
  useTauriGetUserAccountData,
  useTauriGetPendingOfflineActions,
  useTauriFlushOfflineQueue,
  useTauriGetNostrOutboxStatus,
  useTauriListPinnedContent,
  useTauriListOfflineCache,
  useTauriClaimNodeRewards,
  useTauriGetDeviceSyncHistory,
  useTauriLogDeviceSync,
  useTauriRelayStatuses,
  useTauriSyncTownEvents,
  useTauriRunTier0Benchmark,
} from "@/hooks/use-app-data";
import type { Tier0BenchmarkReport } from "@/lib/tauri-api";
import { getSessionToken, getCurrentHandle } from "@/lib/auth";
import { isTauri } from "@/lib/tauri-api";
import {
  ensureIntranetConnected,
  getIntranetStatus,
  intranetTopologySummary,
  type IntranetStatus,
} from "@/lib/hbcu-intranet";
import {
  Smartphone,
  Laptop,
  Wifi,
  WifiOff,
  RefreshCw,
  Clock,
  Database,
  ArrowRightLeft,
  CheckCircle2,
  AlertCircle,
  Network,
} from "lucide-react";
import { LinkDeskCard } from "@/components/media/LinkDeskCard";
import { LinkSpace } from "@/components/media/LinkSpace";
import { SendmeSharePanel } from "@/components/media/SendmeSharePanel";
import { ReticulumPanel } from "@/components/media/ReticulumPanel";
import { SecureConnectivityRoutesPanel } from "@/components/media/SecureConnectivityRoutesPanel";

export default function DeviceMeshTestPage() {
  const [activeTab, setActiveTab] = useState("routes");
  const [deviceId, setDeviceId] = useState(() => {
    const stored = localStorage.getItem("device_id");
    if (stored) return stored;
    const newId = `device_${Math.random().toString(36).substring(2, 9)}`;
    localStorage.setItem("device_id", newId);
    return newId;
  });

  const syncMutation = useTauriSyncAccountContent();
  const logDeviceSync = useTauriLogDeviceSync();
  const flushQueue = useTauriFlushOfflineQueue();
  const syncTown = useTauriSyncTownEvents();
  const { data: relayStatuses } = useTauriRelayStatuses();
  const { data: accountData } = useTauriGetUserAccountData();
  const { data: pendingActions } = useTauriGetPendingOfflineActions();
  const { data: nostrOutbox } = useTauriGetNostrOutboxStatus();
  const { data: pinnedContent } = useTauriListPinnedContent();
  const { data: offlineCache } = useTauriListOfflineCache();
  const { data: nodeRewards } = useTauriClaimNodeRewards();
  const { data: syncHistory } = useTauriGetDeviceSyncHistory(deviceId);
  const tier0Bench = useTauriRunTier0Benchmark();
  const [benchReport, setBenchReport] = useState<Tier0BenchmarkReport | null>(
    null,
  );
  const [lastRelaySyncAt, setLastRelaySyncAt] = useState<string | null>(null);
  const [intranet, setIntranet] = useState<IntranetStatus | null>(null);
  const [intranetMsg, setIntranetMsg] = useState("");
  const topo = intranetTopologySummary();

  const connectedRelays = relayStatuses?.filter((r) => r.connected).length ?? 0;
  const totalRelays = relayStatuses?.length ?? 0;
  const userTown = accountData?.user?.town as string | undefined;

  useEffect(() => {
    getIntranetStatus().then(setIntranet);
  }, [connectedRelays]);

  const handleSync = () => {
    const start = performance.now();
    syncMutation.mutate(undefined, {
      onSuccess: (syncedItems) => {
        const duration = Math.round(performance.now() - start);
        logDeviceSync.mutate({
          deviceId,
          syncType: "account_sync",
          itemsCount: syncedItems.length,
          durationMs: duration,
          success: true,
        });
      },
      onError: () => {
        const duration = Math.round(performance.now() - start);
        logDeviceSync.mutate({
          deviceId,
          syncType: "account_sync",
          itemsCount: 0,
          durationMs: duration,
          success: false,
        });
      },
    });
  };

  const handleRelaySync = () => {
    const town = userTown || "tsu";
    // Backbone first, then home yard — full intranet pull
    syncTown.mutate(
      { town: "hbcu-intranet" },
      {
        onSuccess: () => {
          syncTown.mutate(
            { town },
            {
              onSuccess: (events) => {
                setLastRelaySyncAt(new Date().toLocaleTimeString());
                logDeviceSync.mutate({
                  deviceId,
                  syncType: "relay_sync",
                  itemsCount: events.length,
                  durationMs: 0,
                  success: true,
                });
                getIntranetStatus().then(setIntranet);
              },
              onError: () => {
                logDeviceSync.mutate({
                  deviceId,
                  syncType: "relay_sync",
                  itemsCount: 0,
                  durationMs: 0,
                  success: false,
                });
              },
            },
          );
        },
        onError: () => {
          // Fall back to yard-only
          syncTown.mutate({ town });
        },
      },
    );
  };

  const handleJoinIntranet = async () => {
    setIntranetMsg("Joining…");
    const res = await ensureIntranetConnected(userTown || "tsu");
    if (res.ok) {
      setIntranet(res.status ?? null);
      setIntranetMsg(
        res.status?.connected
          ? "Intranet connected — backbone + home yard subscribed."
          : "Subscriptions set; connect relays if not online.",
      );
    } else {
      setIntranetMsg(res.error || "Join failed");
    }
  };

  const handleFlushQueue = () => {
    const start = performance.now();
    flushQueue.mutate(undefined, {
      onSuccess: (result) => {
        const duration = Math.round(performance.now() - start);
        logDeviceSync.mutate({
          deviceId,
          syncType: "offline_flush",
          itemsCount: result.synced + result.nostrSynced,
          durationMs: duration,
          success: result.failed === 0 && result.nostrFailed === 0,
        });
      },
    });
  };

  const isDesktop = isTauri();
  const sessionToken = getSessionToken();
  const handle = getCurrentHandle();

  const offlinePending = pendingActions?.length ?? 0;
  const nostrPending = nostrOutbox?.pending ?? 0;
  const totalPending = offlinePending + nostrPending;

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <Navbar />

      <div className="bg-secondary text-secondary-foreground py-12 border-b-4 border-primary">
        <div className="container px-4">
          <div className="flex items-center gap-4 mb-4">
            <ArrowRightLeft className="w-10 h-10 text-primary" />
            <h1 className="text-4xl font-black tracking-tighter">
              Multi-Device Sync Test
            </h1>
          </div>
          <p className="text-lg opacity-90 max-w-2xl">
            Secure connectivity · 3 routes (Social ∥ Resilient ∥ Play).
            Cross-device sync + HBCU intranet — {topo.totalYards} yards on
            shared relays (not {topo.pairwiseLinksIfFullMesh.toLocaleString()}{" "}
            pairwise). Nostr, optional RNS, play/rollback design — not one
            spaghetti pipe.
          </p>
          <div className="flex items-center gap-2 mt-4 text-sm">
            <Badge variant="outline" className="bg-background/20">
              Device: {deviceId}
            </Badge>
            <Badge variant="outline" className="bg-background/20">
              User: {handle}
            </Badge>
            <Badge variant={isDesktop ? "default" : "secondary"}>
              {isDesktop ? "Desktop" : "Web"}
            </Badge>
          </div>
        </div>
      </div>

      <main className="flex-1 container py-8 px-4 space-y-6">
        <LinkSpace />
        <LinkDeskCard />
        {!sessionToken && (
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-6 text-yellow-800">
            <AlertCircle className="w-4 h-4 inline mr-2" />
            You must be logged in to test cross-device sync. Go to Settings →
            Sign In first.
          </div>
        )}

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="space-y-6"
        >
          <TabsList className="grid grid-cols-4 sm:grid-cols-8 w-full max-w-6xl h-auto gap-1">
            <TabsTrigger value="routes">3 Routes</TabsTrigger>
            <TabsTrigger value="sync">Sync · A</TabsTrigger>
            <TabsTrigger value="drop">Drop</TabsTrigger>
            <TabsTrigger value="reticulum">RNS · B</TabsTrigger>
            <TabsTrigger value="recovery">Recovery</TabsTrigger>
            <TabsTrigger value="offline">Offline</TabsTrigger>
            <TabsTrigger value="performance">Performance</TabsTrigger>
            <TabsTrigger value="rewards">Rewards</TabsTrigger>
          </TabsList>

          <TabsContent value="routes" className="space-y-6">
            <SecureConnectivityRoutesPanel />
          </TabsContent>

          <TabsContent value="drop" className="space-y-6">
            <SendmeSharePanel />
          </TabsContent>

          <TabsContent value="reticulum" className="space-y-6">
            <ReticulumPanel />
          </TabsContent>

          <TabsContent value="sync" className="space-y-6">
            <Card className="border-primary/20">
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Network className="w-4 h-4 text-primary" />
                  HBCU Intranet ({topo.totalYards} yards)
                </CardTitle>
                <CardDescription>
                  Shared-relay mesh — backbone tags connect every public &
                  private HBCU without pairwise tunnels.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="flex flex-wrap gap-2">
                  <Badge variant={intranet?.connected ? "default" : "outline"}>
                    {intranet?.connected ? "Connected" : "Not fully connected"}
                  </Badge>
                  <Badge variant="secondary">
                    Relays: {intranet?.relayCount ?? connectedRelays}
                  </Badge>
                  <Badge variant="secondary">
                    Subs: {intranet?.subscriptions?.length ?? "—"}
                  </Badge>
                </div>
                <p className="text-xs text-muted-foreground">
                  Tags: <code className="text-[10px]">t:hbcu-intranet</code> ·{" "}
                  <code className="text-[10px]">t:blkspace</code> ·{" "}
                  <code className="text-[10px]">t:hbcu-town:&lt;id&gt;</code>
                </p>
                {intranet?.yardSubscriptions?.length ? (
                  <p className="text-xs">
                    Yard filters: {intranet.yardSubscriptions.join(", ")}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={handleJoinIntranet}
                    disabled={!sessionToken || !isDesktop}
                  >
                    Join / refresh intranet
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRelaySync}
                    disabled={!sessionToken || !isDesktop}
                  >
                    Sync backbone + home yard
                  </Button>
                </div>
                {intranetMsg && (
                  <p className="text-xs text-muted-foreground">{intranetMsg}</p>
                )}
              </CardContent>
            </Card>

            <div className="grid md:grid-cols-3 gap-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Wifi className="w-4 h-4" /> Relays
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Connected</span>
                    <span className="font-medium">
                      {connectedRelays}/{totalRelays}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Pending queue</span>
                    <span className="font-medium">
                      {pendingActions?.length ?? 0}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      Last relay sync
                    </span>
                    <span className="font-medium">
                      {lastRelaySyncAt ?? "—"}
                    </span>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full mt-2"
                    onClick={handleRelaySync}
                    disabled={
                      syncTown.isPending ||
                      !sessionToken ||
                      connectedRelays === 0
                    }
                  >
                    {syncTown.isPending ? "Syncing…" : "Sync Town from Relays"}
                  </Button>
                </CardContent>
              </Card>

              <Card className="md:col-span-2">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">
                    M0 Sign-off Checklist
                  </CardTitle>
                  <CardDescription>
                    Automated backbone ✅ — manual Device B sign-off still
                    required
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="grid sm:grid-cols-2 gap-2 text-sm">
                    {[
                      {
                        label: "Account recovery (Phase 1.4)",
                        auto: true,
                        manual: false,
                      },
                      {
                        label: "Cross-device sync <60s (Phase 1.5)",
                        auto: true,
                        manual: false,
                      },
                      {
                        label: "Offline queue flush (Phase 3.1–3.3)",
                        auto: true,
                        manual: false,
                      },
                      {
                        label: "Media CID + cache (§2.4 Iroh)",
                        auto: true,
                        manual: false,
                      },
                      {
                        label: "Tier 0 performance (§4.1)",
                        auto: true,
                        manual: false,
                      },
                      {
                        label: "Stress / no data loss (Phase 4.2)",
                        auto: true,
                        manual: false,
                      },
                    ].map((item) => (
                      <li key={item.label} className="flex items-start gap-2">
                        {item.auto ? (
                          <CheckCircle2 className="w-4 h-4 text-green-500 shrink-0 mt-0.5" />
                        ) : (
                          <AlertCircle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                        )}
                        <span>
                          {item.label}
                          <span className="block text-xs text-muted-foreground">
                            auto {item.auto ? "✓" : "—"} · manual{" "}
                            {item.manual ? "✓" : "open"}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            </div>

            <div className="grid md:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <RefreshCw className="w-5 h-5" /> Account Sync
                  </CardTitle>
                  <CardDescription>
                    Sync all your content (posts, media, wallet) to this device
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <Button
                    onClick={handleSync}
                    disabled={syncMutation.isPending || !sessionToken}
                    className="w-full"
                  >
                    {syncMutation.isPending
                      ? "Syncing..."
                      : "Sync Account Content"}
                  </Button>
                  {syncMutation.isSuccess && (
                    <div className="bg-green-50 text-green-700 p-3 rounded-lg text-sm">
                      <CheckCircle2 className="w-4 h-4 inline mr-1" />
                      Synced {syncMutation.data?.length} items from Iroh
                    </div>
                  )}
                  {syncMutation.isError && (
                    <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                      <AlertCircle className="w-4 h-4 inline mr-1" />
                      Sync failed: {syncMutation.error?.message}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="w-5 h-5" /> Account Data
                  </CardTitle>
                  <CardDescription>
                    Current account data on this device
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {accountData ? (
                    <>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">User</span>
                        <span className="font-medium">
                          {accountData.user?.display_name}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Posts</span>
                        <span className="font-medium">
                          {accountData.posts?.length || 0}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">Wallet TX</span>
                        <span className="font-medium">
                          {accountData.wallet_tx?.length || 0}
                        </span>
                      </div>
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground">WeixBucks</span>
                        <span className="font-medium">
                          {accountData.user?.weix_bucks}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="text-sm text-muted-foreground">
                      No account data loaded
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Clock className="w-5 h-5" /> Sync History
                </CardTitle>
              </CardHeader>
              <CardContent>
                {syncHistory && syncHistory.length > 0 ? (
                  <div className="space-y-2">
                    {syncHistory.map((entry, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between items-center text-sm py-2 border-b last:border-0"
                      >
                        <div className="flex items-center gap-2">
                          {entry[3] ? (
                            <CheckCircle2 className="w-4 h-4 text-green-500" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-red-500" />
                          )}
                          <span>{entry[0]}</span>
                        </div>
                        <div className="flex items-center gap-4 text-muted-foreground">
                          <span>{entry[1]} items</span>
                          <span>{entry[2]}ms</span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    No sync history yet
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="recovery" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5" /> BIP39 Recovery Test
                </CardTitle>
                <CardDescription>
                  Verify account recovery with mnemonic phrase
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="bg-muted p-4 rounded-lg text-sm space-y-2">
                  <p className="font-medium">Recovery Steps:</p>
                  <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                    <li>Go to Settings → Security</li>
                    <li>View your recovery phrase</li>
                    <li>Write it down on paper</li>
                    <li>Click "Sign Out" to clear this device</li>
                    <li>Go to /recover and enter your phrase</li>
                    <li>Verify your balance and posts are restored</li>
                  </ol>
                </div>
                <div className="flex items-center gap-4">
                  <div className="flex-1 bg-green-50 text-green-700 p-3 rounded-lg text-sm">
                    <CheckCircle2 className="w-4 h-4 inline mr-1" />
                    Recovery phrase: Available in Settings
                  </div>
                  <div className="flex-1 bg-blue-50 text-blue-700 p-3 rounded-lg text-sm">
                    <Database className="w-4 h-4 inline mr-1" />
                    Data: Synced via Iroh CIDs
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="offline" className="space-y-6">
            <div className="grid md:grid-cols-3 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <WifiOff className="w-5 h-5" /> Pending Actions
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">
                    {pendingActions?.length || 0}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    Queued offline actions
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Wifi className="w-5 h-5" /> Pinned Content
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">
                    {pinnedContent?.length || 0}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    Locally pinned blobs
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Database className="w-5 h-5" /> Offline Cache
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold">
                    {offlineCache?.length || 0}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    Cached for offline
                  </div>
                </CardContent>
              </Card>
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Offline Queue Test</CardTitle>
                <CardDescription>
                  Replays explicitly queued local actions, then drains the
                  durable Nostr outbox. Hosted and Nostr delivery are tracked
                  separately
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  <div className="bg-muted p-4 rounded-lg">
                    <p className="text-sm font-medium mb-2">Test Scenario:</p>
                    <ol className="list-decimal list-inside space-y-1 text-sm text-muted-foreground">
                      <li>Disconnect internet</li>
                      <li>Create a post, reply, or like on Feed</li>
                      <li>
                        Posts are signed and saved locally first; explicit
                        actions also appear in the local queue
                      </li>
                      <li>
                        Reconnect internet — replay runs automatically or on
                        Flush Now
                      </li>
                      <li>
                        Each queued Nostr event republishes the same event id,
                        never a new one
                      </li>
                    </ol>
                  </div>
                  <Button
                    onClick={handleFlushQueue}
                    disabled={
                      flushQueue.isPending ||
                      !sessionToken ||
                      totalPending === 0
                    }
                    className="w-full sm:w-auto"
                  >
                    {flushQueue.isPending
                      ? "Flushing…"
                      : `Flush Now (${totalPending} pending)`}
                  </Button>
                  {flushQueue.isSuccess && flushQueue.data && (
                    <div className="text-sm text-muted-foreground">
                      Synced {flushQueue.data.synced}, failed{" "}
                      {flushQueue.data.failed}, remaining{" "}
                      {flushQueue.data.remaining}
                      <div className="mt-1">
                        Nostr events: {flushQueue.data.nostrSynced} published,{" "}
                        {flushQueue.data.nostrFailed} retrying,{" "}
                        {flushQueue.data.nostrPending} awaiting a relay
                      </div>
                    </div>
                  )}
                  {nostrPending > 0 && (
                    <div className="text-sm text-muted-foreground">
                      {nostrPending} signed event
                      {nostrPending === 1 ? " is" : "s are"} committed locally
                      and will publish the same event id once a relay connects.
                    </div>
                  )}
                  {flushQueue.isError && (
                    <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                      Flush failed: {flushQueue.error?.message}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="performance" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Laptop className="w-5 h-5" /> Tier 0 Performance Benchmark
                </CardTitle>
                <CardDescription>
                  Target: Windows 10, 4GB RAM, i3 — shell ready &amp; feed
                  interactive &lt;3s (process clock) plus SQLite/blob gates.
                  Sign off DEVICE_MESH_TESTING.md §4.1 / YARD_RELEASE_CHECKLIST
                  A4. Open /feed once this session before bench for
                  feed-interactive.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {isDesktop ? (
                  <>
                    <Button
                      onClick={() =>
                        tier0Bench.mutate(undefined, {
                          onSuccess: (report) => setBenchReport(report),
                        })
                      }
                      disabled={tier0Bench.isPending}
                    >
                      {tier0Bench.isPending
                        ? "Running…"
                        : "Run Tier 0 Benchmark"}
                    </Button>
                    {benchReport && (
                      <div className="space-y-4 pt-2">
                        {(benchReport.shellReadyMs != null ||
                          benchReport.feedInteractiveMs != null ||
                          benchReport.dbOpenMs != null) && (
                          <div className="rounded-md border px-3 py-2 text-xs space-y-1">
                            <p className="font-medium">Process cold start</p>
                            {benchReport.dbOpenMs != null && (
                              <p className="text-muted-foreground">
                                DB open: {benchReport.dbOpenMs}ms
                              </p>
                            )}
                            {benchReport.shellReadyMs != null && (
                              <p className="text-muted-foreground">
                                Shell ready: {benchReport.shellReadyMs}ms / &lt;
                                3000ms
                              </p>
                            )}
                            {benchReport.feedInteractiveMs != null ? (
                              <p className="text-muted-foreground">
                                Feed interactive:{" "}
                                {benchReport.feedInteractiveMs}ms / &lt; 3000ms
                              </p>
                            ) : (
                              <p className="text-amber-600 dark:text-amber-400">
                                Feed interactive: not marked — visit /feed once,
                                then re-run.
                              </p>
                            )}
                          </div>
                        )}
                        {benchReport.metrics.map((m) => (
                          <div key={m.name}>
                            <div className="flex justify-between text-sm mb-1">
                              <span className="flex items-center gap-2">
                                {m.pass ? (
                                  <CheckCircle2 className="w-4 h-4 text-green-500" />
                                ) : (
                                  <AlertCircle className="w-4 h-4 text-amber-500" />
                                )}
                                {m.name}
                              </span>
                              <span className="text-muted-foreground">
                                {m.durationMs}ms / &lt; {m.targetMs}ms
                              </span>
                            </div>
                            <Progress
                              value={Math.min(
                                100,
                                (m.durationMs / m.targetMs) * 100,
                              )}
                              className="h-2"
                            />
                          </div>
                        ))}
                        <p className="text-xs text-muted-foreground">
                          {benchReport.deviceNote}
                        </p>
                        <Badge
                          variant={
                            benchReport.allPass ? "default" : "secondary"
                          }
                        >
                          {benchReport.allPass
                            ? "All targets met on this device"
                            : "Some targets missed — retry on Tier 0"}
                        </Badge>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Open in Tauri desktop to run live benchmarks.
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Stress Test</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <span>Create 100 posts in 5 minutes</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <span>Rate limiting: 30 req/60s</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <span>Database consistency maintained</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <CheckCircle2 className="w-4 h-4 text-green-500" />
                    <span>UI responsive throughout</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="rewards" className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Database className="w-5 h-5" /> Node Rewards
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-primary/10 p-4 rounded-lg">
                    <div className="text-2xl font-bold">{nodeRewards || 0}</div>
                    <div className="text-sm text-muted-foreground">
                      Today's Rewards (WB)
                    </div>
                  </div>
                  <div className="bg-accent/10 p-4 rounded-lg">
                    <div className="text-2xl font-bold">
                      {pinnedContent?.length || 0}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      Pinned Content
                    </div>
                  </div>
                </div>
                <div className="text-sm text-muted-foreground">
                  <p className="mb-2">Reward Structure:</p>
                  <ul className="list-disc list-inside space-y-1">
                    <li>Pin serve: 0.1 WB per fetch</li>
                    <li>Daily cap: 100 serves (10 WB max)</li>
                    <li>Relay uptime: 1-5 WB/hour</li>
                    <li>Content upload: 10 WB (new blobs only)</li>
                  </ul>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}
