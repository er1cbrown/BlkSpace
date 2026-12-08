import { AppShell } from "@/components/layout/AppShell";
import { useRoute } from "wouter";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardFooter,
  CardDescription,
} from "@/components/ui/card";
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  MapPin,
  GraduationCap,
  CalendarDays,
  Coins,
  MessageSquare,
  Heart,
  Repeat2,
  Music,
  Palette,
  Users,
  Store,
  Award,
  ExternalLink,
  Github,
} from "lucide-react";
import { Link } from "wouter";
import { ShareCardButton } from "@/components/social/ShareCardButton";
import { isSafeHttpUrl } from "@/lib/amalgamation-meta";
import { getWebProfilePatch } from "@/lib/web-userspace";
import {
  useAppGetUser,
  useAppGetUserPosts,
  useTauriToggleFollow,
  useTauriGetFollowing,
  useTauriUpdateProfileCustomization,
} from "@/hooks/use-app-data";
import { SafeContent } from "@/components/ui/safe-content";
import { MediaDisplay } from "@/components/ui/media-display";
import { getCurrentHandle, getSessionToken, getStoredPubkey } from "@/lib/auth";
import { useGuestMode } from "@/lib/guest-mode";
import { useRequiresWallet } from "@/hooks/use-requires-wallet";
import {
  isTauri,
  tauriGetBlobBytes,
  tauriGetBlobMetadata,
  tauriListUserBlobs,
  type TauriBlobInfo,
} from "@/lib/tauri-api";
import { toast } from "sonner";
import { ProfileGrid } from "@/components/profile/ProfileGrid";
import { ProfileRelayList } from "@/components/profile/ProfileRelayList";
import { TopFriends, type TopFriend } from "@/components/profile/TopFriends";
import { ProProfileTab } from "@/components/profile/ProProfileTab";
import { ProfileMusicPlayer } from "@/components/profile/ProfileMusicPlayer";
import { KarmaBadge } from "@/components/economy/KarmaBadge";
import {
  useTauriUpdateProProfile,
  useTauriUpdateTopFriends,
  useTauriListWallPosts,
  useTauriCreateWallPost,
  useTauriApproveWallPost,
  useTauriUpdateProfileLayout,
  useYardFriends,
  useYardLinks,
  useYardLook,
  useYardPro,
  useYardSong,
  useYardWall,
} from "@/hooks/use-app-data";
import { showEarnFromResult } from "@/components/economy/EarnToast";
import { Badge } from "@/components/ui/badge";
import {
  parseMyYardLayout,
  mergeMyYardLayout,
  serializeMyYardLayout,
  DEFAULT_AESTHETIC,
  normalizeTape,
  type MyYardLayout,
} from "@/lib/myyard-layout";
import { loadLocalMyYard, saveLocalMyYard } from "@/lib/myyard-storage";
import { applySharedLook, saveSharedYardLook } from "@/lib/yard-look";
import { saveYardWallNote } from "@/lib/yard-wall";
import { saveSharedFriends } from "@/lib/yard-friends";
import { saveSharedPro } from "@/lib/yard-pro";
import { useQueryClient } from "@tanstack/react-query";
import { getYardTheme } from "@/lib/yard-themes";
import { LogosDeckPlayer } from "@/components/profile/LogosDeckPlayer";
import { ScriptureStudyCard } from "@/components/profile/ScriptureStudyCard";
import { StudioPanel } from "@/components/profile/StudioPanel";
import { getFacultyBadge } from "@/lib/faculty-desk";
import {
  ProfileAestheticShell,
  MyYardBanner,
} from "@/components/profile/ProfileAestheticShell";
import { ProfileGallery } from "@/components/profile/ProfileGallery";
import { CustomizeStation } from "@/components/profile/CustomizeStation";

import { YardCredCard } from "@/components/profile/YardCredCard";

type ThemeKey = "classic" | "pro" | "vibrant" | "myspace";

function themeKeyFromId(id: number): ThemeKey {
  if (id === 1) return "pro";
  if (id === 2) return "vibrant";
  if (id === 3) return "myspace";
  return "classic";
}

export default function ProfilePage() {
  const [, params] = useRoute("/profile/:handle");
  const handle = params?.handle || "";

  const { isGuest } = useGuestMode();
  const { requireWallet } = useRequiresWallet();
  const currentUser = getCurrentHandle();
  const isOwnProfile = !isGuest && (handle === currentUser || !handle);

  const { data: user, isLoading } = useAppGetUser(handle || currentUser);
  const { data: posts, isLoading: postsLoading } = useAppGetUserPosts(
    handle || currentUser,
    currentUser,
  );
  const toggleFollowMut = useTauriToggleFollow();
  const updateCustomization = useTauriUpdateProfileCustomization();
  const updateProProfile = useTauriUpdateProProfile();
  const updateTopFriends = useTauriUpdateTopFriends();
  const { data: wallPostsApi = [] } = useTauriListWallPosts(
    handle || currentUser,
  );
  const createWallPost = useTauriCreateWallPost();
  const approveWallPost = useTauriApproveWallPost();
  const updateProfileLayout = useTauriUpdateProfileLayout();
  const { data: remoteFollowing = [] } = useTauriGetFollowing(!isOwnProfile);
  const queryClient = useQueryClient();
  const { data: sharedLook = null } = useYardLook(handle || currentUser);
  const { data: sharedWall = [] } = useYardWall(handle || currentUser);
  const { data: sharedSong = null } = useYardSong(handle || currentUser);
  const { data: sharedLinks = null } = useYardLinks(handle || currentUser);
  const { data: sharedFriends = [] } = useYardFriends(handle || currentUser);
  const { data: sharedPro = null } = useYardPro(handle || currentUser);
  const [localTrackName, setLocalTrackName] = useState("");

  const [profileTheme, setProfileTheme] = useState<ThemeKey>("classic");
  const [profileSong, setProfileSong] = useState<string | null>(null);
  const [audioBlobs, setAudioBlobs] = useState<TauriBlobInfo[]>([]);
  const [imageBlobs, setImageBlobs] = useState<TauriBlobInfo[]>([]);
  const [localLayoutOverride, setLocalLayoutOverride] =
    useState<MyYardLayout | null>(null);
  const [profileTab, setProfileTab] = useState("grid");
  const profileTabsRef = useRef<HTMLDivElement>(null);
  const [srcById, setSrcById] = useState<Record<string, string>>({});
  const srcByIdRef = useRef<Record<string, string>>({});
  const inflightTracks = useRef<Set<string>>(new Set());
  const [wallText, setWallText] = useState("");
  const [wallSending, setWallSending] = useState(false);
  const [isFollowing, setIsFollowing] = useState<boolean>(false);

  const themeClasses = {
    classic: "border-primary/30 bg-card",
    pro: "border-slate-700 bg-slate-950 text-slate-100",
    vibrant: "border-orange-400 bg-orange-50 text-orange-950",
    myspace:
      "border-fuchsia-600 bg-gradient-to-br from-purple-900 to-black text-white border-4",
  };

  const profileHandle = handle || currentUser;

  const myyardLayout = useMemo(() => {
    if (localLayoutOverride) return localLayoutOverride;
    const fromDb = parseMyYardLayout(
      (user as { profileLayoutJson?: string })?.profileLayoutJson,
    );
    const local = loadLocalMyYard(profileHandle);
    // Prefer richer local aesthetic if DB is empty shell
    if (
      local &&
      !fromDb.aesthetic?.mood &&
      !fromDb.aesthetic?.about &&
      !fromDb.aesthetic?.galleryHashes?.length &&
      !fromDb.aesthetic?.customCss
    ) {
      return local;
    }
    if (local?.aesthetic && fromDb.aesthetic) {
      return mergeMyYardLayout(fromDb, {
        aesthetic: {
          ...fromDb.aesthetic,
          ...local.aesthetic,
          galleryDataUrls: {
            ...fromDb.aesthetic.galleryDataUrls,
            ...local.aesthetic.galleryDataUrls,
          },
        },
      });
    }
    return local || fromDb;
  }, [user, localLayoutOverride, profileHandle]);

  const shownLayout = useMemo(() => {
    if (isTauri() || localLayoutOverride) return myyardLayout;
    return applySharedLook(myyardLayout, sharedLook);
  }, [myyardLayout, sharedLook, localLayoutOverride]);

  const aesthetic = shownLayout.aesthetic || DEFAULT_AESTHETIC;

  useEffect(() => {
    setLocalLayoutOverride(null);
  }, [profileHandle]);

  const yardPack = myyardLayout.yardPackId
    ? getYardTheme(myyardLayout.yardPackId)
    : null;

  const tapeIds = useMemo(
    () => normalizeTape(aesthetic.playlistHashes, profileSong),
    [aesthetic.playlistHashes, profileSong],
  );
  const currentSongBlob = audioBlobs.find((b) => b.hash === profileSong);

  const requestTrack = useCallback(
    (id: string) => {
      if (!id || srcByIdRef.current[id] || inflightTracks.current.has(id)) {
        return;
      }
      inflightTracks.current.add(id);
      if (isSafeHttpUrl(id)) {
        inflightTracks.current.delete(id);
        srcByIdRef.current[id] = id;
        setSrcById((p) => ({ ...p, [id]: id }));
        return;
      }
      if (!isTauri()) {
        void import("@/lib/profile-music-web").then(
          ({ loadWebProfileTape }) => {
            const rec = loadWebProfileTape(profileHandle).find(
              (t) => t.id === id,
            );
            inflightTracks.current.delete(id);
            if (!rec?.dataUrl) return;
            srcByIdRef.current[id] = rec.dataUrl;
            setSrcById((p) => ({ ...p, [id]: rec.dataUrl }));
          },
        );
        return;
      }
      const token = getSessionToken() || "";
      Promise.all([
        tauriGetBlobMetadata(token, id).catch(() => null),
        tauriGetBlobBytes(token, id),
      ])
        .then(([meta, b64]) => {
          inflightTracks.current.delete(id);
          if (!b64) return;
          const mime = meta?.mimeType || "audio/mpeg";
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
          srcByIdRef.current[id] = url;
          setSrcById((p) => ({ ...p, [id]: url }));
        })
        .catch(() => {
          inflightTracks.current.delete(id);
        });
    },
    [profileHandle],
  );

  useEffect(() => {
    return () => {
      for (const url of Object.values(srcByIdRef.current)) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      }
    };
  }, []);

  const tapeTracks = tapeIds.map((id) => ({
    id,
    src: srcById[id] ?? null,
    name: audioBlobs.find((b) => b.hash === id)?.filename,
  }));
  const audioSrc =
    (profileSong && srcById[profileSong]) || tapeTracks[0]?.src || null;

  const profilePubkey = useMemo(() => {
    const fromUser = user?.pubkey?.trim() ?? "";
    if (fromUser.length === 64) return fromUser;
    if (isOwnProfile) {
      const stored = getStoredPubkey()?.trim() ?? "";
      if (stored.length === 64) return stored;
    }
    return "";
  }, [user?.pubkey, isOwnProfile]);

  useEffect(() => {
    if (!user) return;
    setProfileTheme(themeKeyFromId((user as any).themeId ?? 0));
    const mh = (user as any).musicHash as string | undefined;
    if (mh && mh.length > 0) {
      setProfileSong(mh);
      return;
    }
    // Web: restore browser-local profile song when account field empty
    if (!isTauri()) {
      void import("@/lib/profile-music-web").then(({ loadWebProfileTape }) => {
        const tape = loadWebProfileTape(profileHandle);
        if (tape[0]) setProfileSong(tape[0].id);
        else setProfileSong(null);
      });
      return;
    }
    setProfileSong(null);
  }, [user, profileHandle]);

  useEffect(() => {
    if (isTauri() || !profileHandle) return;
    let cancel = false;
    const load = () => {
      void import("@/lib/profile-music-web").then(({ loadWebProfileTape }) => {
        if (cancel) return;
        setLocalTrackName(loadWebProfileTape(profileHandle)[0]?.trackName || "");
      });
    };
    load();
    const onMusic = (event: Event) => {
      const detail = (event as CustomEvent<{ handle?: string }>).detail;
      if (!detail?.handle || detail.handle === profileHandle) load();
    };
    window.addEventListener("blkspace-profile-music", onMusic);
    return () => {
      cancel = true;
      window.removeEventListener("blkspace-profile-music", onMusic);
    };
  }, [profileHandle]);

  const shownSongName = isTauri()
    ? currentSongBlob?.filename || ""
    : localTrackName || sharedSong?.trackName || sharedLinks?.trackName || "";
  const sharedPhotos = isTauri() ? [] : sharedLinks?.photos || [];
  const sharedAudio = isTauri() ? "" : sharedLinks?.audioUrl || "";
  const shownTapeIds =
    tapeIds.length > 0 ? tapeIds : sharedAudio ? [sharedAudio] : [];
  const shownTapeTracks = shownTapeIds.map((id) => ({
    id,
    src: id === sharedAudio ? sharedAudio : (srcById[id] ?? null),
    name:
      audioBlobs.find((b) => b.hash === id)?.filename ||
      (id === sharedAudio ? sharedLinks?.trackName || undefined : undefined),
  }));
  const shownAudioSrc =
    (profileSong && srcById[profileSong]) || shownTapeTracks[0]?.src || null;

  useEffect(() => {
    if (!isTauri()) return;
    const token = getSessionToken();
    if (!token) return;
    tauriListUserBlobs(token)
      .then((blobs) => {
        setAudioBlobs(blobs.filter((b) => b.mimeType.startsWith("audio/")));
        setImageBlobs(blobs.filter((b) => b.mimeType.startsWith("image/")));
      })
      .catch(() => {
        setAudioBlobs([]);
        setImageBlobs([]);
      });
  }, [isOwnProfile, user?.handle]);

  const persistMyYardLayout = (next: MyYardLayout) => {
    setLocalLayoutOverride(next);
    saveLocalMyYard(profileHandle, next);
    if (!isTauri()) {
      void saveSharedYardLook(profileHandle, next)
        .then(() => {
          toast.success("The page look stays on the yard.");
          void queryClient.invalidateQueries({
            queryKey: ["yard", "look", profileHandle],
          });
        })
        .catch((err) => {
          const message = err instanceof Error ? err.message : "";
          if (message.includes("Sign in again")) {
            toast.success("MyYard look saved in this browser");
            return;
          }
          toast.error(message || "Could not save that to the yard.");
        });
      return;
    }
    updateProfileLayout.mutate(serializeMyYardLayout(next), {
      onSuccess: () => toast.success("MyYard look saved"),
      onError: (e) => toast.error(String(e)),
    });
  };

  const saveCustomization = (theme: ThemeKey, music: string | null) => {
    setProfileTheme(theme);
    setProfileSong(music);
    if (!isTauri()) {
      toast.success("Theme & music saved locally");
      return;
    }
    updateCustomization.mutate(
      { theme, musicHash: music || "" },
      {
        onSuccess: () => toast.success("Theme & music saved"),
        onError: (e) => toast.error(String(e)),
      },
    );
  };

  const saveStation = (next: {
    layout: MyYardLayout;
    theme: ThemeKey;
    musicHash: string | null;
  }) => {
    persistMyYardLayout(next.layout);
    saveCustomization(next.theme, next.musicHash);
  };

  useEffect(() => {
    const target = handle || currentUser;
    const saved = localStorage.getItem("blkspace_followed") || "[]";
    const local: string[] = JSON.parse(saved);
    const merged = new Set([...local, ...remoteFollowing]);
    setIsFollowing(merged.has(target));
  }, [handle, currentUser, remoteFollowing]);

  // Load lead track. Extra tape tracks load lazily via onNeedTrack (only if 2+).
  useEffect(() => {
    const lead = tapeIds[0] || sharedAudio || profileSong;
    if (lead) requestTrack(lead);
  }, [tapeIds, sharedAudio, profileSong, requestTrack]);

  // Banner image from blob hash
  useEffect(() => {
    const hash = aesthetic.bannerImageHash;
    if (!hash || aesthetic.bannerImageDataUrl || !isTauri()) return;
    const token = getSessionToken();
    if (!token) return;
    tauriGetBlobBytes(token, hash)
      .then((b64) => {
        if (!b64) {
          // The hash is stored but the bytes are gone. Say so rather than
          // rendering a profile that silently lost its banner.
          console.warn(
            `[profile] banner hash ${hash} has no stored bytes; showing without banner`,
          );
          return;
        }
        setLocalLayoutOverride((prev) => {
          const base = prev || myyardLayout;
          return mergeMyYardLayout(base, {
            aesthetic: {
              ...(base.aesthetic || DEFAULT_AESTHETIC),
              bannerImageDataUrl: `data:image/jpeg;base64,${b64}`,
            },
          });
        });
      })
      .catch((err) => {
        console.error("[profile] failed to load banner image:", err);
      });
  }, [aesthetic.bannerImageHash, aesthetic.bannerImageDataUrl]);

  const topFriends: TopFriend[] = (() => {
    try {
      return JSON.parse((user as any)?.topFriendsJson || "[]");
    } catch {
      return [];
    }
  })();
  const shownFriends = isTauri() ? topFriends : sharedFriends;

  const pendingWallPosts = isTauri()
    ? wallPostsApi.filter((p) => !p.approved)
    : [];
  const approvedWallPosts = isTauri()
    ? wallPostsApi.filter((p) => p.approved)
    : sharedWall;

  return (
    <AppShell wide>
      {isLoading ? (
        <div className="h-64 bg-muted/50 animate-pulse rounded-2xl mb-8"></div>
      ) : user ? (
        <ProfileAestheticShell
          aesthetic={aesthetic}
          themeClassName={themeClasses[profileTheme]}
        >
          {/* Header Banner — fully customizable */}
          <MyYardBanner aesthetic={aesthetic}>
            {yardPack && (
              <div className="absolute top-3 left-3 text-xs text-white/90 font-medium drop-shadow z-10">
                {yardPack.mascot} · {yardPack.name} pack
              </div>
            )}
            <div className="absolute -bottom-14 left-8 flex items-end gap-4 z-10">
              <Avatar className="h-28 w-28 border-4 border-card ring-2 ring-primary/30 myyard-accent-border">
                <AvatarImage src={user.avatarUrl || ""} />
                <AvatarFallback className="text-4xl bg-primary/80">
                  {user.displayName?.charAt(0) ?? "?"}
                </AvatarFallback>
              </Avatar>
              {(shownTapeIds.length > 0 && aesthetic.showMusic) ||
              sharedAudio ? (
                <div className="mb-2 w-[min(18rem,calc(100vw-7rem))]">
                  <ProfileMusicPlayer
                    hash={shownTapeIds[0] || profileSong}
                    src={shownAudioSrc}
                    trackName={
                      shownSongName ||
                      currentSongBlob?.filename ||
                      (profileSong
                        ? `${profileSong.slice(0, 8)}…`
                        : "Profile song")
                    }
                    subtitle="Now playing"
                    compact
                    tracks={shownTapeTracks}
                    onNeedTrack={requestTrack}
                  />
                </div>
              ) : null}
            </div>
            <div className="absolute top-4 right-4 flex gap-2 z-10">
              {isOwnProfile && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    setProfileTab("customize");
                    profileTabsRef.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "start",
                    });
                  }}
                >
                  <Palette className="w-4 h-4 mr-1" /> Customize
                </Button>
              )}
              {!isOwnProfile && (
                <Button
                  variant={isFollowing ? "secondary" : "outline"}
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    if (!requireWallet("follow creators")) return;
                    const target = handle || currentUser;
                    const syncLocalFollow = (nowFollowing: boolean) => {
                      const saved =
                        localStorage.getItem("blkspace_followed") || "[]";
                      let f: string[] = JSON.parse(saved);
                      if (nowFollowing) {
                        if (!f.includes(target)) f.push(target);
                      } else {
                        f = f.filter((x: string) => x !== target);
                      }
                      localStorage.setItem(
                        "blkspace_followed",
                        JSON.stringify(f),
                      );
                      setIsFollowing(nowFollowing);
                    };
                    toggleFollowMut.mutate(
                      { followedHandle: target },
                      {
                        onSuccess: (nowFollowing) => {
                          syncLocalFollow(nowFollowing);
                          toast.success(
                            nowFollowing ? "Followed" : "Unfollowed",
                          );
                        },
                        onError: (e) => toast.error(String(e)),
                      },
                    );
                  }}
                  disabled={toggleFollowMut.isPending}
                >
                  {isFollowing ? "Following" : "Follow"}
                </Button>
              )}
            </div>
          </MyYardBanner>

          <div className="pt-16 px-6 sm:px-8 pb-8">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h1 className="myyard-name text-4xl font-bold tracking-tighter">
                  {user.displayName ?? "Unknown"}
                </h1>
                <p className="text-xl text-muted-foreground">
                  @{user.handle ?? "unknown"}
                </p>
                {!isTauri() && (
                  <p className="text-[10px] text-muted-foreground mt-1">
                    The page look stays on the yard.
                  </p>
                )}
                {aesthetic.mood ? (
                  <p className="myyard-mood text-sm mt-1 myyard-accent-text font-medium">
                    <span>{aesthetic.mood}</span>
                  </p>
                ) : null}
                {getFacultyBadge(user.handle ?? currentUser) && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    <Badge className="bg-violet-600/90 text-white text-xs">
                      Faculty
                    </Badge>
                    <Badge
                      variant="outline"
                      className="text-[10px] max-w-[220px] truncate"
                    >
                      {getFacultyBadge(user.handle ?? currentUser)?.institution}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground self-center">
                      self-attested
                    </span>
                  </div>
                )}
              </div>
              <div className="text-right text-sm text-muted-foreground">
                <div>{user.university}</div>
                <div className="flex items-center gap-1 justify-end">
                  <MapPin className="w-3.5 h-3.5" /> {user.town}
                </div>
              </div>
            </div>

            <p className="text-lg mb-2 max-w-2xl">
              {user.bio || "No bio yet. Edit to tell your story."}
            </p>
            {(() => {
              const patch =
                handle === currentUser || !handle ? getWebProfilePatch() : {};
              const github =
                (user as { githubUrl?: string }).githubUrl ||
                patch.githubUrl ||
                "";
              const x = (user as { xUrl?: string }).xUrl || patch.xUrl || "";
              const web =
                (user as { websiteUrl?: string }).websiteUrl ||
                patch.websiteUrl ||
                "";
              const links = [
                { label: "GitHub", href: github, icon: Github },
                { label: "X", href: x, icon: ExternalLink },
                { label: "Site", href: web, icon: ExternalLink },
              ].filter((l) => l.href && isSafeHttpUrl(l.href));
              if (!links.length && !isOwnProfile) return null;
              return (
                <div className="flex flex-wrap items-center gap-2 mb-3">
                  {links.map((l) => (
                    <a
                      key={l.label}
                      href={l.href}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                      >
                        <l.icon className="w-3.5 h-3.5" />
                        {l.label}
                      </Button>
                    </a>
                  ))}
                  <ShareCardButton
                    variant="outline"
                    share={{
                      kind: "profile",
                      authorHandle: user.handle,
                      body: user.bio || "",
                      path: `/profile/${user.handle}`,
                    }}
                  />
                  {isOwnProfile && links.length === 0 && (
                    <Link href="/settings">
                      <Button size="sm" variant="ghost" className="h-7 text-xs">
                        Add GitHub / X links
                      </Button>
                    </Link>
                  )}
                </div>
              );
            })()}
            {aesthetic.about ? (
              <p className="myyard-about text-sm text-muted-foreground mb-4 max-w-2xl whitespace-pre-wrap">
                {aesthetic.about}
              </p>
            ) : (
              <div className="mb-4" />
            )}

            {!isOwnProfile && (
              <div className="mb-6 rounded-xl border border-primary/25 bg-primary/5 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <p className="text-sm flex-1">
                  Want a page like this? Yours can have a banner, photos, and a
                  song — it won’t copy theirs.
                </p>
                {isGuest || !currentUser ? (
                  <Link href="/welcome">
                    <Button className="rounded-full shrink-0">
                      Make your own page
                    </Button>
                  </Link>
                ) : (
                  <Link href={`/profile/${currentUser}`}>
                    <Button className="rounded-full shrink-0">
                      Customize your page
                    </Button>
                  </Link>
                )}
              </div>
            )}

            {/* Stats like FB + WeixBucks */}
            <div className="flex flex-wrap gap-8 py-4 border-t border-b mb-6 text-sm">
              <div>
                <span className="font-bold text-xl">
                  {user.followersCount ?? 0}
                </span>{" "}
                <span className="text-muted-foreground">followers</span>
              </div>
              <div>
                <span className="font-bold text-xl">
                  {user.followingCount ?? 0}
                </span>{" "}
                <span className="text-muted-foreground">following</span>
              </div>
              <div className="flex-1" />
              <div className="font-bold text-primary flex items-center gap-2 text-xl">
                <Coins className="w-5 h-5" /> {user.weixBucks?.toLocaleString()}{" "}
                WB
              </div>
              <KarmaBadge
                postKarma={(user as any).postKarma ?? 0}
                commentKarma={(user as any).commentKarma ?? 0}
              />
            </div>

            <ProfileRelayList
              pubkey={profilePubkey}
              isOwnProfile={isOwnProfile}
              displayName={user.displayName ?? user.handle ?? "User"}
            />

            {(aesthetic.showGallery || sharedPhotos.length > 0) && (
              <ProfileGallery
                aesthetic={aesthetic}
                links={sharedPhotos}
                emptyHint={
                  isOwnProfile
                    ? "Add photos in Customize → Photos so visitors see your gallery."
                    : undefined
                }
              />
            )}

            {aesthetic.showTopFriends && (
              <div className="mb-6">
                <TopFriends
                  friends={shownFriends}
                  showDefaults={isTauri()}
                  editable={isOwnProfile}
                  onEdit={() => {
                    const handles = prompt(
                      "Top friends (comma handles)",
                      shownFriends.map((f) => f.handle).join(","),
                    );
                    if (handles == null) return;
                    const next = handles
                      .split(",")
                      .map((h) => h.trim())
                      .filter(Boolean)
                      .slice(0, 8)
                      .map((h, i) => ({
                        handle: h,
                        label: h.split("_")[0] || `Friend ${i + 1}`,
                      }));
                    if (isTauri()) {
                      updateTopFriends.mutate(JSON.stringify(next));
                      toast.success("Top friends updated");
                      return;
                    }
                    const page = user.handle || profileHandle;
                    void saveSharedFriends(
                      page,
                      next.map((friend) => friend.handle),
                    )
                      .then(() => {
                        toast.success("Top friends stay on the yard.");
                        void queryClient.invalidateQueries({
                          queryKey: ["yard", "friends", page],
                        });
                      })
                      .catch((err) => {
                        toast.error(
                          err instanceof Error
                            ? err.message
                            : "Could not save that to the yard.",
                        );
                      });
                  }}
                />
              </div>
            )}

            {myyardLayout.modules?.logosDeck && (
              <div className="mb-6">
                <LogosDeckPlayer
                  setTitle={myyardLayout.logosDeck?.setTitle}
                  audioHash={myyardLayout.logosDeck?.audioHash}
                  trackIds={myyardLayout.logosDeck?.trackIds}
                  readOnly={!isOwnProfile}
                />
              </div>
            )}

            {myyardLayout.modules?.bibleNlp && (
              <ScriptureStudyCard
                handle={user.handle || ""}
                readOnly={!isOwnProfile}
              />
            )}

            <div ref={profileTabsRef}>
              <Tabs
                value={profileTab}
                onValueChange={setProfileTab}
                className="mt-2"
              >
                <TabsList className="mb-4 w-full justify-start flex-wrap h-auto">
                  <TabsTrigger value="grid">Photos</TabsTrigger>
                  <TabsTrigger value="wall">Wall</TabsTrigger>
                  <TabsTrigger value="posts">Posts</TabsTrigger>
                  <TabsTrigger value="music">Music</TabsTrigger>
                  <TabsTrigger value="pro">Pro</TabsTrigger>
                  <TabsTrigger value="cred" className="gap-1">
                    <Award className="w-3.5 h-3.5" />
                    Cred
                  </TabsTrigger>
                  <TabsTrigger value="studio">Studio</TabsTrigger>
                  {isOwnProfile && (
                    <TabsTrigger value="customize" className="gap-1">
                      <Palette className="w-3.5 h-3.5" />
                      Customize
                    </TabsTrigger>
                  )}
                </TabsList>

                <TabsContent value="grid">
                  <ProfileGrid
                    posts={(posts as any) || []}
                    handle={user.handle}
                  />
                </TabsContent>

                <TabsContent value="pro">
                  <ProProfileTab
                    key={user.handle || profileHandle}
                    initialJson={
                      isTauri()
                        ? (user as any).proProfileJson
                        : sharedPro
                          ? JSON.stringify(sharedPro)
                          : (user as any).proProfileJson
                    }
                    isOwn={isOwnProfile}
                    onSave={async (json) => {
                      if (isTauri()) {
                        updateProProfile.mutate(json);
                        return;
                      }
                      const page = user.handle || profileHandle;
                      await saveSharedPro(page, json);
                      await queryClient.invalidateQueries({
                        queryKey: ["yard", "pro", page],
                      });
                    }}
                  />
                </TabsContent>

                <TabsContent value="cred">
                  <YardCredCard handle={user.handle} />
                </TabsContent>

                <TabsContent value="studio">
                  <StudioPanel
                    profileHandle={user.handle}
                    isOwn={isOwnProfile}
                  />
                </TabsContent>

                <TabsContent value="wall" className="space-y-4">
                  <div className="mb-3">
                    <div className="text-sm text-muted-foreground flex items-center gap-2">
                      <Users className="w-4 h-4" /> Write on {user.displayName}'s
                      wall
                    </div>
                    {!isTauri() && (
                      <p className="text-[10px] text-muted-foreground mt-1">
                        Notes on this page stay on the yard.
                      </p>
                    )}
                  </div>

                  {isOwnProfile && isTauri() && pendingWallPosts.length > 0 && (
                    <div className="space-y-3 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5">
                      <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                        Pending approval ({pendingWallPosts.length})
                      </p>
                      {pendingWallPosts.map((post) => (
                        <Card
                          key={post.id}
                          className="border-amber-500/20 bg-background/80"
                        >
                          <CardContent className="pt-4">
                            <SafeContent text={post.content} />
                            <div className="flex flex-wrap items-center justify-between gap-2 mt-3">
                              <span className="text-xs text-muted-foreground">
                                @{post.authorHandle} •{" "}
                                {new Date(post.createdAt).toLocaleDateString()}
                              </span>
                              <Button
                                size="sm"
                                disabled={approveWallPost.isPending}
                                onClick={() =>
                                  approveWallPost.mutate(post.id, {
                                    onSuccess: (result) => {
                                      if (result.approved && result.earn) {
                                        showEarnFromResult(
                                          result.earn,
                                          "Wall post approved",
                                        );
                                      }
                                    },
                                    onError: (e) => toast.error(String(e)),
                                  })
                                }
                              >
                                Approve
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}

                  {approvedWallPosts.length > 0 ? (
                    approvedWallPosts.map((post: any) => (
                      <Card key={post.id} className="border-border/60">
                        <CardContent className="pt-4">
                          <SafeContent text={post.content} />
                          <div className="text-xs text-muted-foreground mt-3 flex items-center gap-2">
                            <span>
                              — {post.authorDisplayName ?? post.authorHandle} •{" "}
                              {new Date(post.createdAt).toLocaleDateString()}
                            </span>
                            {post.approved === false && (
                              <Badge variant="outline" className="text-[10px]">
                                Pending
                              </Badge>
                            )}
                          </div>
                        </CardContent>
                      </Card>
                    ))
                  ) : (
                    <div className="text-muted-foreground text-sm py-8 text-center border rounded-xl">
                      No wall posts yet. Be the first!
                    </div>
                  )}

                  {/* Visitor wall composer (real chat feel on profile) */}
                  {!isOwnProfile && !isGuest && (
                    <div className="mt-4 border-t pt-4">
                      <div className="text-xs text-muted-foreground mb-2">
                        {isTauri()
                          ? `Write on ${user.displayName}'s wall — posts await owner approval before appearing publicly.`
                          : `Write on ${user.displayName}'s wall. The note stays on the yard.`}
                      </div>
                      <Textarea
                        placeholder="Say something nice..."
                        value={wallText}
                        onChange={(e) => setWallText(e.target.value)}
                        className="mb-2"
                      />
                      <Button
                        size="sm"
                        onClick={() => {
                          if (!wallText.trim()) return;
                          if (isTauri()) {
                            createWallPost.mutate(
                              {
                                wallOwner: handle || currentUser,
                                content: wallText.trim(),
                              },
                              {
                                onSuccess: (result) => {
                                  setWallText("");
                                  if (result.wallPost.approved && result.earn) {
                                    showEarnFromResult(
                                      result.earn,
                                      "Wall post published",
                                    );
                                  } else {
                                    toast.success(
                                      "Wall post submitted — awaiting approval",
                                    );
                                  }
                                },
                              },
                            );
                            return;
                          }
                          const page = user.handle;
                          const text = wallText.trim();
                          setWallSending(true);
                          void saveYardWallNote(page, text)
                            .then(() => {
                              setWallText("");
                              toast.success("The note stays on the yard.");
                              void queryClient.invalidateQueries({
                                queryKey: ["yard", "wall", page],
                              });
                            })
                            .catch((err) => {
                              toast.error(
                                err instanceof Error
                                  ? err.message
                                  : "Could not save that to the yard.",
                              );
                            })
                            .finally(() => setWallSending(false));
                        }}
                        disabled={wallSending || createWallPost.isPending}
                      >
                        Post to Wall
                      </Button>
                    </div>
                  )}

                  {isOwnProfile && pendingWallPosts.length === 0 && (
                    <div className="text-xs text-center text-muted-foreground mt-4">
                      {isTauri()
                        ? "Visitors can write on your wall — you approve before they go live."
                        : "Notes on this page stay on the yard."}
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="posts">
                  <h3 className="font-semibold mb-3">Recent Posts</h3>
                  {postsLoading ? (
                    <div className="space-y-3 animate-pulse">
                      <div className="h-24 bg-muted/50 rounded-xl" />
                    </div>
                  ) : Array.isArray(posts) && posts.length ? (
                    posts.slice(0, 5).map((post: any) => (
                      <Card key={post.id} className="border-border/50">
                        <CardContent className="pt-4">
                          <SafeContent
                            text={post.content}
                            className="text-[15px]"
                          />
                          <div className="flex gap-4 text-xs mt-3 text-muted-foreground">
                            <span>❤️ {post.likesCount}</span>
                            <span>💬 {post.repliesCount}</span>
                            <Link
                              href={`/posts/${post.id}`}
                              className="hover:underline"
                            >
                              View thread →
                            </Link>
                          </div>
                        </CardContent>
                      </Card>
                    ))
                  ) : (
                    <div className="text-center py-8 text-muted-foreground border rounded">
                      No posts yet.
                    </div>
                  )}
                </TabsContent>

                <TabsContent value="music">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <Music className="w-8 h-8 text-primary" />
                      <div>
                        <div className="font-semibold text-xl">
                          {shownTapeIds.length > 1
                            ? "Profile tape"
                            : "Profile Song"}
                        </div>
                        <div className="text-sm text-muted-foreground">
                          {isTauri()
                            ? shownTapeIds.length > 1
                              ? "Visitors hear your tape — skip only when 2+ tracks"
                              : "MyYard classic — visitors hear your vibe"
                            : sharedAudio
                              ? "The song link stays on the yard. A second laptop still needs Turso."
                              : "The song name stays on the yard."}
                        </div>
                      </div>
                    </div>

                    <Card className="border-primary/30">
                      <CardContent className="pt-5 pb-4">
                        <div className="font-medium mb-1">
                          {shownSongName ||
                            (profileSong ? "Uploaded track" : "No song set")}
                        </div>
                        <div className="text-sm text-muted-foreground mb-3">
                          {sharedAudio && !isTauri()
                            ? "The song link stays on the yard. A second laptop still needs Turso."
                            : shownSongName && !isTauri() && !shownAudioSrc
                              ? "The audio stays in the browser that set it."
                              : profileSong
                                ? isTauri()
                                  ? `hash ${profileSong.slice(0, 12)}…`
                                  : "The audio stays in this browser."
                                : isTauri()
                                  ? "Upload audio on Media to set your profile song"
                                  : "Use Customize → Music to name a song in this browser"}
                        </div>

                        <div className="bg-muted/40 p-3 rounded-lg">
                          <ProfileMusicPlayer
                            hash={shownTapeIds[0] || profileSong}
                            src={shownAudioSrc}
                            trackName={
                              currentSongBlob?.filename ||
                              sharedLinks?.trackName ||
                              (profileSong ? "Uploaded track" : null) ||
                              undefined
                            }
                            subtitle={
                              shownTapeIds.length > 1
                                ? "Your tape"
                                : profileSong || sharedAudio
                                  ? isOwnProfile
                                    ? "Your profile song"
                                    : "Profile song"
                                  : "No song set yet"
                            }
                            tracks={shownTapeTracks}
                            onNeedTrack={requestTrack}
                          />
                          <p className="text-[10px] text-center mt-2 text-muted-foreground">
                            {isTauri()
                              ? "Profile song — local / Iroh blobs when uploaded"
                              : sharedAudio
                                ? "The song link stays on the yard. A second laptop still needs Turso."
                                : "The song name stays on the yard."}
                          </p>
                        </div>

                        {isOwnProfile && (
                          <div className="mt-4 flex flex-wrap gap-2">
                            {audioBlobs.length === 0 && isTauri() ? (
                              <p className="text-sm text-muted-foreground w-full">
                                Upload audio on the Media page to set a profile
                                song.
                              </p>
                            ) : audioBlobs.length === 0 ? (
                              <p className="text-sm text-muted-foreground w-full">
                                Open Customize → Music to upload a profile song
                                for this browser preview.
                              </p>
                            ) : (
                              audioBlobs.map((blob) => (
                                <Button
                                  key={blob.hash}
                                  size="sm"
                                  variant={
                                    profileSong === blob.hash
                                      ? "default"
                                      : "outline"
                                  }
                                  onClick={() => {
                                    persistMyYardLayout(
                                      mergeMyYardLayout(myyardLayout, {
                                        aesthetic: {
                                          ...aesthetic,
                                          playlistHashes: [blob.hash],
                                        },
                                      }),
                                    );
                                    saveCustomization(profileTheme, blob.hash);
                                  }}
                                  disabled={updateCustomization.isPending}
                                >
                                  {profileSong === blob.hash ? "✓ " : ""}
                                  {blob.filename}
                                </Button>
                              ))
                            )}
                            {profileSong && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  persistMyYardLayout(
                                    mergeMyYardLayout(myyardLayout, {
                                      aesthetic: {
                                        ...aesthetic,
                                        playlistHashes: [],
                                      },
                                    }),
                                  );
                                  saveCustomization(profileTheme, null);
                                }}
                                disabled={updateCustomization.isPending}
                              >
                                Clear profile song
                              </Button>
                            )}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </div>
                </TabsContent>

                {isOwnProfile && (
                  <TabsContent value="customize" className="space-y-4">
                    <CustomizeStation
                      key={`station-${profileHandle}`}
                      layout={myyardLayout}
                      profileTheme={profileTheme}
                      profileSong={profileSong}
                      audioBlobs={audioBlobs}
                      imageBlobs={imageBlobs}
                      saving={
                        updateProfileLayout.isPending ||
                        updateCustomization.isPending
                      }
                      onSave={saveStation}
                    />
                    <Button variant="outline" size="sm" asChild>
                      <Link href="/wallet">
                        <Store className="w-4 h-4 mr-1" />
                        Yard Sale — sell from MyYard
                      </Link>
                    </Button>
                  </TabsContent>
                )}
              </Tabs>
            </div>
          </div>
        </ProfileAestheticShell>
      ) : (
        <div className="text-center py-20 text-muted-foreground">
          Profile not found.
        </div>
      )}
    </AppShell>
  );
}
