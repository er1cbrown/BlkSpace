import { Switch, Route, Router as WouterRouter } from "wouter";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/not-found";

import LandingPage from "@/pages/landing";
import WelcomePage from "@/pages/welcome";
import { isFirstRun, verifySessionOnBoot } from "@/lib/auth";
import { OfflineSyncProvider } from "@/lib/offline-sync";
import { GuestModeProvider, useGuestMode } from "@/lib/guest-mode";
import { GuestCTA } from "@/components/social/GuestCTA";
import { UiPrefsProvider } from "@/components/ui-prefs/UiPrefsProvider";
import { BLoader } from "@/components/brand/BLoader";
import { LabLocked, useLabUnlocked } from "@/components/lab/LabGate";
import React, { useEffect } from "react";

// Lazy load non-initial pages so a bad import/module in one of them
// doesn't break the initial landing/welcome render (common cause of blank "no display").
const FeedPage = React.lazy(() => import("@/pages/feed"));
const ModPage = React.lazy(() => import("@/pages/mod"));
const PostPage = React.lazy(() => import("@/pages/post"));
const ProfilePage = React.lazy(() => import("@/pages/profile"));
const RelaysPage = React.lazy(() => import("@/pages/relays"));
const ArchitecturePage = React.lazy(() => import("@/pages/architecture"));
const LoginPage = React.lazy(() => import("@/pages/login"));
const SignupPage = React.lazy(() => import("@/pages/signup"));
const RecoverPage = React.lazy(() => import("@/pages/recover"));
const SettingsPage = React.lazy(() => import("@/pages/settings"));
const NotificationsPage = React.lazy(() => import("@/pages/notifications"));
const CommunitiesPage = React.lazy(() => import("@/pages/communities"));
const CommunityPage = React.lazy(() => import("@/pages/community"));
const SearchPage = React.lazy(() => import("@/pages/search"));
const WalletPage = React.lazy(() => import("@/pages/wallet"));
const MediaPage = React.lazy(() => import("@/pages/media"));
const CreatePage = React.lazy(() => import("@/pages/create"));
const LibraryPage = React.lazy(() => import("@/pages/library"));
const LeaderboardPage = React.lazy(() => import("@/pages/leaderboard"));
const MeshTestPage = React.lazy(() => import("@/pages/mesh-test"));
const ConnectPage = React.lazy(() => import("@/pages/connect"));
const HubPage = React.lazy(() => import("@/pages/hub"));
const FocusPage = React.lazy(() => import("@/pages/focus"));
const McatPage = React.lazy(() => import("@/pages/mcat"));
const ClinyardPage = React.lazy(() => import("@/pages/clinyard"));
const EyeExamPage = React.lazy(() => import("@/pages/eye-exam"));
const FacultyPage = React.lazy(() => import("@/pages/faculty"));
const MessagesPage = React.lazy(() => import("@/pages/messages"));
const PlayPage = React.lazy(() => import("@/pages/play"));
const ArcadePage = React.lazy(() => import("@/pages/arcade"));
const TypeversePage = React.lazy(() => import("@/pages/typeverse"));
const ScripturePage = React.lazy(() => import("@/pages/scripture"));
const LogosDeckPage = React.lazy(() => import("@/pages/logosdeck"));
const CrossoverDeckPage = React.lazy(() => import("@/pages/crossoverdeck"));
const CyberdeckPage = React.lazy(() => import("@/pages/cyberdeck"));
const MapsPage = React.lazy(() => import("@/pages/maps"));
const AudioPage = React.lazy(() => import("@/pages/audio"));
const WeixSoundPage = React.lazy(() => import("@/pages/weixsound"));
const LogosDecksPage = React.lazy(() => import("@/pages/logosdecks"));
const IdePage = React.lazy(() => import("@/pages/ide"));
const RollbackPage = React.lazy(() => import("@/pages/rollback"));
const TermsPage = React.lazy(() => import("@/pages/terms"));
const BlkshiPage = React.lazy(() => import("@/pages/blkshi"));
const BemuPage = React.lazy(() => import("@/pages/bemu"));
const HubDoorPage = React.lazy(() => import("@/pages/hub-door"));
const HeritagePage = React.lazy(() => import("@/pages/heritage"));
const YardHotelPage = React.lazy(() => import("@/pages/yard-hotel"));

function LabOnly({ component: Page }: { component: React.ComponentType }) {
  const open = useLabUnlocked();
  if (!open) return <LabLocked />;
  return <Page />;
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: 1,
    },
  },
});

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error("Tauri App ErrorBoundary caught:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      const msg = this.state.error?.message || "";
      const isChunk =
        /Failed to fetch dynamically imported module|Loading chunk|Importing a module script failed/i.test(
          msg,
        );
      return (
        <div
          style={{
            padding: 24,
            background: isChunk ? "#0c0a09" : "#1c0a0a",
            color: isChunk ? "#fafaf9" : "#fecaca",
            fontFamily: "system-ui, sans-serif",
            height: "100vh",
            overflow: "auto",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            gap: 12,
          }}
        >
          <div
            style={{
              fontSize: 48,
              fontWeight: 800,
              color: "#f97316",
              letterSpacing: "-0.06em",
            }}
          >
            BK
          </div>
          <h1 style={{ margin: 0, fontSize: 20 }}>
            {isChunk ? "Page didn’t load" : "Something went wrong"}
          </h1>
          <p style={{ margin: 0, opacity: 0.7, maxWidth: 420, fontSize: 14 }}>
            {isChunk
              ? "The dev server may have restarted or a route chunk failed. Reload usually fixes it."
              : "Open DevTools (right-click → Inspect) for the full stack."}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: 8,
              padding: "10px 20px",
              borderRadius: 999,
              border: "none",
              background: "#f97316",
              color: "#fff",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Reload BKSPC
          </button>
          {!isChunk && (
            <pre
              style={{
                marginTop: 16,
                textAlign: "left",
                fontSize: 11,
                fontFamily: "monospace",
                whiteSpace: "pre-wrap",
                maxWidth: "90%",
                opacity: 0.8,
              }}
            >
              {this.state.error?.stack || msg}
            </pre>
          )}
        </div>
      );
    }
    return this.props.children;
  }
}

function Router() {
  const firstRun = isFirstRun();
  return (
    <React.Suspense
      fallback={<BLoader fullScreen label="Opening yard" size="lg" />}
    >
      <Switch>
        <Route path="/" component={firstRun ? WelcomePage : LandingPage} />
        <Route path="/welcome" component={WelcomePage} />
        <Route path="/feed" component={FeedPage} />
        <Route path="/mod" component={ModPage} />
        <Route path="/posts/:id" component={PostPage} />
        <Route path="/profile/:handle" component={ProfilePage} />
        <Route
          path="/relays"
          component={() => <LabOnly component={RelaysPage} />}
        />
        <Route
          path="/architecture"
          component={() => <LabOnly component={ArchitecturePage} />}
        />
        <Route path="/terms" component={TermsPage} />
        <Route path="/bemu" component={BemuPage} />
        <Route path="/blkshi" component={BlkshiPage} />
        <Route path="/login" component={LoginPage} />
        <Route path="/signup" component={SignupPage} />
        <Route
          path="/settings"
          component={() => <GuestRoute component={SettingsPage} />}
        />
        <Route path="/recover" component={RecoverPage} />
        <Route path="/notifications" component={NotificationsPage} />
        <Route path="/communities" component={CommunitiesPage} />
        <Route path="/communities/:id" component={CommunityPage} />
        <Route path="/connect" component={ConnectPage} />
        <Route path="/connect/me" component={ConnectPage} />
        <Route path="/connect/inbox" component={ConnectPage} />
        <Route path="/connect/orgs/:id" component={ConnectPage} />
        <Route path="/connect/opportunities/:id" component={ConnectPage} />
        <Route path="/search" component={SearchPage} />
        <Route
          path="/wallet"
          component={() => <GuestRoute component={WalletPage} />}
        />
        <Route
          path="/create"
          component={() => <GuestRoute component={CreatePage} />}
        />
        <Route
          path="/library"
          component={() => <GuestRoute component={LibraryPage} />}
        />
        <Route path="/leaderboard" component={LeaderboardPage} />
        <Route path="/media" component={MediaPage} />
        <Route path="/hub/room" component={YardHotelPage} />
        <Route path="/heritage" component={HeritagePage} />
        <Route path="/hub/:handle/:slug" component={HubDoorPage} />
        <Route path="/hub/:handle" component={HubDoorPage} />
        <Route path="/hub" component={HubPage} />
        <Route path="/arcade" component={ArcadePage} />
        <Route path="/typeverse" component={TypeversePage} />
        <Route path="/scripture" component={ScripturePage} />
        <Route path="/logosdeck" component={LogosDeckPage} />
        <Route path="/crossoverdeck" component={CrossoverDeckPage} />
        <Route path="/cyberdeck" component={CyberdeckPage} />
        <Route path="/maps" component={MapsPage} />
        <Route path="/audio" component={AudioPage} />
        <Route path="/weixsound" component={WeixSoundPage} />
        <Route path="/logosdecks" component={LogosDecksPage} />
        <Route path="/ide" component={IdePage} />
        <Route path="/play" component={PlayPage} />
        <Route
          path="/rollback"
          component={() => <LabOnly component={RollbackPage} />}
        />
        <Route path="/focus" component={FocusPage} />
        <Route path="/mcat" component={McatPage} />
        <Route path="/clinyard" component={ClinyardPage} />
        {/* Aliases — people search "yard clinic" / medtech drills */}
        <Route path="/yardclinic" component={ClinyardPage} />
        <Route path="/yard-clinic" component={ClinyardPage} />
        <Route path="/eye-exam" component={EyeExamPage} />
        <Route path="/eyeexam" component={EyeExamPage} />
        <Route path="/faculty" component={FacultyPage} />
        <Route
          path="/messages"
          component={() => <GuestRoute component={MessagesPage} />}
        />
        <Route
          path="/mesh-test"
          component={() => <LabOnly component={MeshTestPage} />}
        />
        <Route component={NotFound} />
      </Switch>
    </React.Suspense>
  );
}

/** Route wrapper that shows a "Create free account" prompt to guests. */
function GuestRoute({ component: Comp }: { component: React.ComponentType }) {
  const { isGuest } = useGuestMode();
  if (isGuest) return <GuestCTA fullPage />;
  return <Comp />;
}

function SessionBoot() {
  useEffect(() => {
    void verifySessionOnBoot();
  }, []);
  return null;
}

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
        <QueryClientProvider client={queryClient}>
          <OfflineSyncProvider>
            <GuestModeProvider>
              <UiPrefsProvider>
                <TooltipProvider>
                  <SessionBoot />
                  <WouterRouter
                    base={(import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "")}
                  >
                    <Router />
                  </WouterRouter>
                  <Toaster />
                </TooltipProvider>
              </UiPrefsProvider>
            </GuestModeProvider>
          </OfflineSyncProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;
