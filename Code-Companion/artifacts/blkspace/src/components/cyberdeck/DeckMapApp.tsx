import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DeckStreetMap } from "@/components/cyberdeck/DeckStreetMap";
import sampleRoads from "../../../data/deck-sample/roads.json";
import samplePois from "../../../data/deck-sample/pois.json";
import { BASEMAP_ATTRIBUTION } from "@/lib/deck-basemap";
import { cameraBlurb, nearestPoi, poisFromJson, type Poi } from "@/lib/deck-search";
import {
  camerasNear,
  formatSpeed,
  isCameraPoi,
  liveNextTurn,
  remainDurationS,
  roadLinesFromGeoJSON,
  routeProgress,
  shouldRefreshRoute,
} from "@/lib/deck-travel";
import {
  fetchDeckRoute,
  formatCoord,
  formatDistance,
  formatDuration,
  loadMapDraft,
  MAP_DRAFT_KEY,
  readPair,
  type DeckRoute,
  type LonLat,
  type MapDraft,
} from "@/lib/deck-map";
import {
  findPlace,
  loadPlaces,
  PLACES_KEY,
  routeSentence,
  savePlace,
  suggestAddresses,
  type AddressHint,
  type ResolvedStop,
  type SavedPlace,
} from "@/lib/deck-query";
import { fetchReceiverFix, readDevicePoint } from "@/lib/deck-gps";
import {
  addReport,
  loadReports,
  mergeReports,
  pruneReports,
  reportHint,
  reportLabel,
  reportMark,
  reportsNear,
  REPORTS_KEY,
  REPORT_TYPES,
  type ReportType,
  type TravelReport,
} from "@/lib/deck-reports";

function pairError(result: ReturnType<typeof readPair>, label: string): string | null {
  if (result && "error" in result) return `${label}: ${result.error}`;
  return null;
}

export function DeckMapApp() {
  const [draft, setDraft] = useState<MapDraft>(() => loadMapDraft(localStorage));
  const [places, setPlaces] = useState<SavedPlace[]>(() => loadPlaces(localStorage));
  const [sentence, setSentence] = useState("");
  const [pin, setPin] = useState<"from" | "to">("to");
  const [via, setVia] = useState<LonLat[]>([]);
  const [route, setRoute] = useState<DeckRoute | null>(null);
  const [status, setStatus] = useState("No route yet.");
  const [busy, setBusy] = useState(false);
  const [deviceNote, setDeviceNote] = useState("");
  const [following, setFollowing] = useState(false);
  const [receiverLive, setReceiverLive] = useState(false);
  const [reports, setReports] = useState<TravelReport[]>(() =>
    loadReports(localStorage),
  );
  const [dropType, setDropType] = useState<ReportType | null>(null);
  const [mapLanes, setMapLanes] = useState({ local: true, sendme: false, rns: false });
  const [mapTicket, setMapTicket] = useState("");
  const [mapDest, setMapDest] = useState("");
  const [hints, setHints] = useState<AddressHint[]>([]);
  const [hintOpen, setHintOpen] = useState(false);
  const skipSuggest = useRef(false);
  const [gpsOn, setGpsOn] = useState(false);
  const [speedMps, setSpeedMps] = useState<number | null>(null);
  const [startLabel, setStartLabel] = useState("Start");
  const [destLabel, setDestLabel] = useState("End");
  const [lockFollow, setLockFollow] = useState(false);
  const [selectedPoi, setSelectedPoi] = useState<Poi | null>(null);
  const fromRef = useRef<LonLat | null>(null);
  const toRef = useRef<LonLat | null>(null);
  const osrmRef = useRef(draft.osrmBase);
  const routeRef = useRef<DeckRoute | null>(null);
  const lastRoutedAt = useRef(0);
  const liveLock = useRef(false);
  osrmRef.current = draft.osrmBase;

  const applyGps = (point: LonLat, speed: number | null = null) => {
    setGpsOn(true);
    setStartLabel("GPS");
    if (speed !== null && Number.isFinite(speed)) setSpeedMps(speed);
    setDraft((current) => ({
      ...current,
      fromLat: formatCoord(point.lat),
      fromLon: formatCoord(point.lon),
    }));
    setDeviceNote("GPS is on. Start is this phone.");
  };

  const runRoute = async (start: LonLat, end: LonLat, silent = false) => {
    if (!silent) {
      setBusy(true);
      setStatus("Routing from start to destination.");
    } else {
      setStatus("Updating route.");
    }
    try {
      const result = await fetchDeckRoute(osrmRef.current, start, end);
      if (!result.ok) {
        if (!silent) setRoute(null);
        setStatus(result.error);
        return;
      }
      setRoute(result.route);
      lastRoutedAt.current = Date.now();
      setStatus(
        `${formatDistance(result.route.distanceM)} · ${formatDuration(result.route.durationS)}`,
      );
    } finally {
      if (!silent) setBusy(false);
    }
  };

  const followGps = (point: LonLat, speed: number | null = null) => {
    applyGps(point, speed);
    const dest = toRef.current;
    if (!dest || liveLock.current) return;
    if (
      !shouldRefreshRoute({
        line: routeRef.current?.line ?? null,
        at: point,
        lastRoutedAt: lastRoutedAt.current,
        now: Date.now(),
      })
    ) {
      return;
    }
    liveLock.current = true;
    lastRoutedAt.current = Date.now();
    void runRoute(point, dest, true).finally(() => {
      liveLock.current = false;
    });
  };

  useEffect(() => {
    localStorage.setItem(MAP_DRAFT_KEY, JSON.stringify(draft));
  }, [draft]);

  useEffect(() => {
    localStorage.setItem(PLACES_KEY, JSON.stringify(places));
  }, [places]);

  useEffect(() => {
    localStorage.setItem(REPORTS_KEY, JSON.stringify(pruneReports(reports)));
  }, [reports]);

  useEffect(() => {
    let stop = false;
    const pull = async () => {
      try {
        const res = await fetch("/api/maps/reports");
        const body = (await res.json()) as { reports?: TravelReport[] };
        if (stop || !res.ok || !Array.isArray(body.reports)) return;
        setReports((current) => mergeReports(current, body.reports || []));
        const paths = await fetch("/api/maps/paths");
        if (paths.ok) {
          const lanes = (await paths.json()) as {
            lanes?: { local?: boolean; sendme?: boolean; rns?: boolean };
          };
          if (lanes.lanes) {
            setMapLanes({
              local: true,
              sendme: Boolean(lanes.lanes.sendme),
              rns: Boolean(lanes.lanes.rns),
            });
          }
        }
      } catch {
        /* house API optional */
      }
    };
    void pull();
    const timer = setInterval(() => void pull(), 20_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!following) return;
    let stop = false;
    const pull = async () => {
      const result = await fetchReceiverFix(draft.receiverBase);
      if (stop) return;
      if (!result.ok) {
        setReceiverLive(false);
        setDeviceNote(result.error);
        return;
      }
      followGps(result.point);
      setReceiverLive(true);
      setDeviceNote("This fix is from the receiver.");
    };
    void pull();
    const timer = setInterval(() => void pull(), 2000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [following, draft.receiverBase]);

  useEffect(() => {
    const geo = navigator.geolocation;
    if (!geo?.watchPosition) return;
    const id = geo.watchPosition(
      (position) => {
        followGps(
          {
            lat: position.coords.latitude,
            lon: position.coords.longitude,
          },
          position.coords.speed,
        );
      },
      () => setGpsOn(false),
      { enableHighAccuracy: true, maximumAge: 4000, timeout: 12000 },
    );
    return () => geo.clearWatch(id);
    // Follow GPS for the life of the page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const from = useMemo(
    () => readPair(draft.fromLat, draft.fromLon),
    [draft.fromLat, draft.fromLon],
  );
  const to = useMemo(
    () => readPair(draft.toLat, draft.toLon),
    [draft.toLat, draft.toLon],
  );
  const fromPoint = from && !("error" in from) ? from : null;
  const toPoint = to && !("error" in to) ? to : null;
  fromRef.current = fromPoint;
  toRef.current = toPoint;
  routeRef.current = route;
  const progress =
    fromPoint && route ? routeProgress(route.line, fromPoint) : null;
  const nearby = fromPoint ? reportsNear(reports, fromPoint) : [];
  const roads = useMemo(() => roadLinesFromGeoJSON(sampleRoads), []);
  const pois = useMemo(() => poisFromJson(samplePois), []);
  const nearCameras = fromPoint ? camerasNear(pois, fromPoint, 500) : [];

  useEffect(() => {
    if (skipSuggest.current) {
      skipSuggest.current = false;
      setHints([]);
      setHintOpen(false);
      return;
    }
    const q = sentence.trim();
    if (q.length < 2) {
      setHints([]);
      setHintOpen(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void suggestAddresses(q, { near: fromPoint, localPois: pois }).then(
        (next) => {
          if (cancelled) return;
          setHints(next);
          setHintOpen(next.length > 0);
        },
      );
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [sentence, fromPoint, pois]);

  const setField = (key: keyof MapDraft, value: string) => {
    if (key === "fromLat" || key === "fromLon") setFollowing(false);
    setDraft((current) => ({ ...current, [key]: value }));
    setVia([]);
    setRoute(null);
    setStatus("No route yet.");
  };

  const onMapPick = (point: LonLat) => {
    if (dropType) {
      const type = dropType;
      setReports((current) => addReport(current, type, point));
      setDropType(null);
      setStatus(`${reportLabel(type)} marked on this house. It fades after 45 minutes.`);
      void fetch("/api/maps/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          type,
          lat: point.lat,
          lon: point.lon,
        }),
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json()) as { reports?: TravelReport[] };
          if (Array.isArray(body.reports)) {
            setReports((current) => mergeReports(current, body.reports || []));
          }
        })
        .catch(() => {});
      return;
    }
    const hit = nearestPoi(pois, point, 40);
    if (hit && isCameraPoi(hit)) {
      setSelectedPoi(hit);
      setStatus(cameraBlurb(hit));
      return;
    }
    if (pin === "from") writePoint("from", point);
    else setDestination(point, "Dropped pin");
  };

  const writePoint = (which: "from" | "to", point: LonLat) => {
    if (which === "to") {
      setDestination(point, destLabel === "End" ? "Dropped pin" : destLabel);
      return;
    }
    const latKey = which === "from" ? "fromLat" : "toLat";
    const lonKey = which === "from" ? "fromLon" : "toLon";
    if (which === "from") setFollowing(false);
    setDraft((current) => ({
      ...current,
      [latKey]: formatCoord(point.lat),
      [lonKey]: formatCoord(point.lon),
    }));
    setStartLabel("Start");
    setVia([]);
    setRoute(null);
    setStatus("No route yet.");
    setDeviceNote("");
  };

  const setDestination = (point: LonLat, label: string) => {
    setDestLabel(label);
    setPin("to");
    setDraft((current) => ({
      ...current,
      toLat: formatCoord(point.lat),
      toLon: formatCoord(point.lon),
    }));
    const start = fromRef.current;
    if (start) void runRoute(start, point);
    else setStatus(`Destination is ${label}. Turn on GPS or Use this device, then Go.`);
  };

  const applyStops = (stops: ResolvedStop[]) => {
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (!first || !last) return;
    setDraft((current) => ({
      ...current,
      fromLat: formatCoord(first.point.lat),
      fromLon: formatCoord(first.point.lon),
      toLat: formatCoord(last.point.lat),
      toLon: formatCoord(last.point.lon),
    }));
    setVia(stops.slice(1, -1).map((stop) => stop.point));
    setDeviceNote("");
  };

  const ensureStart = async (): Promise<LonLat | null> => {
    const existing = fromRef.current;
    if (existing) return existing;
    setStatus("Asking this phone for GPS.");
    const point = await readDevicePoint();
    if (!point) {
      setStatus("GPS did not answer. Allow location, then press Go.");
      return null;
    }
    applyGps(point);
    return point;
  };

  const goTrip = async () => {
    setHintOpen(false);
    setBusy(true);
    setStatus("Going.");
    try {
      const start = await ensureStart();
      const typed = sentence.trim();
      const end = toRef.current;
      const destAlreadyNamed = typed.length > 0 && typed === destLabel;
      if (typed && !destAlreadyNamed) {
        await askSentence(start);
        return;
      }
      if (start && end) {
        await runRoute(start, end);
        return;
      }
      if (!end) setStatus("Pick a destination, then press Go.");
    } finally {
      setBusy(false);
    }
  };

  const askRoute = async () => {
    const fromProblem = pairError(from, "Start");
    const toProblem = pairError(to, "End");
    if (fromProblem || toProblem || !fromPoint || !toPoint) {
      setStatus(fromProblem || toProblem || "Enter a start and an end.");
      setRoute(null);
      return;
    }
    setBusy(true);
    setVia([]);
    setStatus("Asking OSRM.");
    const result = await fetchDeckRoute(draft.osrmBase, fromPoint, toPoint);
    setBusy(false);
    if (!result.ok) {
      setRoute(null);
      setStatus(result.error);
      return;
    }
    setRoute(result.route);
    setStatus(
      `${formatDistance(result.route.distanceM)} · ${formatDuration(result.route.durationS)}`,
    );
  };

  const askSentence = async (here: LonLat | null = fromRef.current) => {
    const start = here ?? (await ensureStart());
    setBusy(true);
    setStatus("Looking up the address.");
    try {
    const result = await routeSentence(sentence, {
      here: start,
      places,
      geocoderBase: draft.geocoderBase,
      osrmBase: draft.osrmBase,
    });
    if (!result.ok) {
      if (result.stops) applyStops(result.stops);
      else setVia([]);
      setRoute(null);
      setStatus(result.error);
      return;
    }
    applyStops(result.stops);
    const last = result.stops[result.stops.length - 1];
    if (last) setDestLabel(last.label);
    const first = result.stops[0];
    if (first) setStartLabel(first.label);
    setRoute(result.route);
    const labels = result.stops.map((stop) => stop.label).join(" → ");
    setStatus(
      `${labels} · ${formatDistance(result.route.distanceM)} · ${formatDuration(result.route.durationS)}`,
    );
    } finally {
      setBusy(false);
    }
  };

  const pickHint = (hint: AddressHint) => {
    skipSuggest.current = true;
    setSentence(hint.label);
    setHints([]);
    setHintOpen(false);
    setDestination(hint.point, hint.label);
  };

  const clearTrip = () => {
    setRoute(null);
    setVia([]);
    setSentence("");
    setHints([]);
    setHintOpen(false);
    setDestLabel("End");
    setStatus("Tap the map or type a place.");
  };

  const saveHome = () => {
    if (!toPoint) {
      setStatus("Set an end pin, then save it as home.");
      return;
    }
    setPlaces((current) => savePlace(current, "home", toPoint));
    setStatus("Home is saved.");
  };

  const useDevice = () => {
    if (!navigator.geolocation) {
      setDeviceNote("This device did not share a location.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const point = {
          lat: position.coords.latitude,
          lon: position.coords.longitude,
        };
        applyGps(point, position.coords.speed);
        setPin("to");
        setDeviceNote("This fix is from this device, not the car receiver.");
        const end = toRef.current;
        if (end) void runRoute(point, end);
      },
      () => setDeviceNote("This device did not share a location."),
    );
  };

  return (
    <div className="relative -mx-4 -my-4 h-[calc(100dvh-4.5rem)] min-h-[36rem] w-full overflow-hidden bg-muted/30">
      <form
        className="flex h-full min-h-0 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          void goTrip();
        }}
      >
        <div
          className="relative overflow-hidden"
          style={{ height: "70vh", minHeight: 480 }}
        >
          <DeckStreetMap
            from={fromPoint}
            to={toPoint}
            via={via}
            line={route?.line ?? []}
            roads={roads}
            pois={pois}
            reports={reports}
            follow={Boolean(lockFollow && (gpsOn || receiverLive))}
            tileTemplate={draft.tileTemplate}
            onPick={onMapPick}
          />
          <p className="pointer-events-none absolute bottom-2 left-2 max-w-[70%] rounded bg-background/85 px-2 py-1 text-[10px] leading-tight text-muted-foreground">
            Roads and stores from OSM. Orange gas, yellow camera, green you,
            orange end. {BASEMAP_ATTRIBUTION}
          </p>
          <div
              className="absolute left-3 right-3 top-3 z-10 space-y-1 rounded-md border bg-background/95 p-2 text-sm shadow"
              role="region"
              aria-label="Trip"
            >
              <p className="font-medium" role="status">
                {status}
              </p>
              <p className="text-xs text-muted-foreground">
                Map stays on this house.
                {mapLanes.sendme ? " Sendme can carry it." : " Sendme is not on this machine."}
                {mapLanes.rns ? " Reticulum can carry it." : " Reticulum is not ready."}
              </p>
              <div className="flex flex-wrap gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!mapLanes.sendme}
                  onClick={() => {
                    void fetch("/api/maps/paths", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ lane: "sendme" }),
                    })
                      .then(async (res) => {
                        const body = (await res.json()) as { ticket?: string; error?: string };
                        if (!res.ok || !body.ticket) {
                          setStatus(body.error || "Sendme did not take the map.");
                          return;
                        }
                        setMapTicket(body.ticket);
                        setStatus("Sendme ticket is ready. Paste it on the other PC.");
                      })
                      .catch(() => setStatus("Sendme did not take the map."));
                  }}
                >
                  Send map
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!mapLanes.rns || mapDest.trim().length !== 32}
                  onClick={() => {
                    void fetch("/api/maps/paths", {
                      method: "POST",
                      headers: { "content-type": "application/json" },
                      body: JSON.stringify({ lane: "rns", dest: mapDest.trim() }),
                    })
                      .then(async (res) => {
                        const body = (await res.json()) as { ok?: boolean; error?: string };
                        setStatus(
                          res.ok && body.ok
                            ? "Reticulum took the map."
                            : body.error || "Reticulum did not take the map.",
                        );
                      })
                      .catch(() => setStatus("Reticulum did not take the map."));
                  }}
                >
                  Send on Reticulum
                </Button>
              </div>
              {mapLanes.rns ? (
                <Input
                  value={mapDest}
                  placeholder="Other PC destination hash"
                  onChange={(event) => setMapDest(event.target.value)}
                  aria-label="Reticulum destination"
                />
              ) : null}
              {mapTicket ? (
                <p className="break-all text-xs">sendme receive {mapTicket}</p>
              ) : null}
              <p>
                <span className="text-muted-foreground">Start</span>{" "}
                {startLabel}
                {fromPoint
                  ? ` · ${fromPoint.lat.toFixed(4)}, ${fromPoint.lon.toFixed(4)}`
                  : " · waiting for GPS"}
              </p>
              <p>
                <span className="text-muted-foreground">Destination</span>{" "}
                {destLabel}
                {toPoint
                  ? ` · ${toPoint.lat.toFixed(4)}, ${toPoint.lon.toFixed(4)}`
                  : " · pick an address"}
              </p>
              {route && progress ? (
                <>
                  <p>
                    {formatDistance(progress.remainM)} left ·{" "}
                    {formatDuration(remainDurationS(route, progress.remainM))} ·{" "}
                    {formatSpeed(speedMps)}
                  </p>
                  <p>{liveNextTurn(route, progress.traveledM)}</p>
                  <div
                    className="h-2 overflow-hidden rounded bg-muted"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(progress.fraction * 100)}
                    aria-label="Route progress"
                  >
                    <div
                      className="h-full bg-sky-500"
                      style={{ width: `${Math.round(progress.fraction * 100)}%` }}
                    />
                  </div>
                </>
              ) : null}
              {selectedPoi && isCameraPoi(selectedPoi) ? (
                <p>{cameraBlurb(selectedPoi)}</p>
              ) : null}
              {nearCameras.length > 0 ? (
                <p>
                  Cameras nearby:{" "}
                  {nearCameras.map((poi) => poi.name).join(", ")}
                </p>
              ) : null}
            </div>
          {nearby.length > 0 ? (
            <ul className="pointer-events-none absolute bottom-36 left-3 z-20 max-w-xs space-y-1 rounded-md bg-background/90 px-2 py-1 text-xs">
              {nearby.map((report) => (
                <li key={report.id}>
                  {reportMark(report.type)} {reportLabel(report.type)} —{" "}
                  {reportHint(report.type)}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="pointer-events-none absolute inset-x-0 top-0 z-20 p-3">
            <div className="pointer-events-auto mx-auto max-w-xl space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h1 className="text-lg font-black tracking-tight">Maps</h1>
                <Badge variant="outline">
                  {receiverLive
                    ? "Receiver fix"
                    : gpsOn
                      ? "GPS on"
                      : following
                        ? "Waiting for the receiver"
                        : "No GPS yet"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Type an address or tap the map.
              </p>
        <div className="relative">
          <p className="mb-1 text-sm font-medium">Address</p>
          <div className="flex gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">Address</span>
            <Input
              id="deck-sentence"
              value={sentence}
              placeholder="Start typing a street, store, or city"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              role="combobox"
              aria-expanded={hintOpen}
              aria-controls="deck-address-list"
              aria-autocomplete="list"
              className="h-12 text-base"
              onChange={(event) => setSentence(event.target.value)}
              onFocus={() => {
                if (hints.length > 0) setHintOpen(true);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  setHintOpen(false);
                  return;
                }
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (hintOpen && hints[0]) {
                  pickHint(hints[0]);
                  return;
                }
                void goTrip();
              }}
            />
            </label>
            <Button
              type="button"
              className="h-12 min-w-[5.5rem] shrink-0"
              onClick={() => void goTrip()}
            >
              {busy ? "Going…" : sentence.trim() ? "Go" : "Get route"}
            </Button>
          </div>
          {hintOpen && hints.length > 0 ? (
            <ul
              id="deck-address-list"
              role="listbox"
              aria-label="Address suggestions"
              className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-md border bg-background py-1 shadow-md"
            >
              {hints.map((hint) => (
                <li key={`${hint.source}-${hint.label}-${hint.point.lat}`}>
                  <button
                    type="button"
                    role="option"
                    className="flex w-full flex-col items-start px-3 py-2 text-left text-sm hover:bg-muted"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => pickHint(hint)}
                  >
                    <span>{hint.label}</span>
                    <span className="text-xs text-muted-foreground">
                      {hint.source === "local" ? "Nearby place" : "OpenStreetMap"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
            </div>
          </div>
          <div className="absolute bottom-28 right-3 z-20 flex flex-col gap-2">
            <Button
              type="button"
              className="h-11 w-11 rounded-full p-0 shadow"
              aria-label="Recenter"
              aria-pressed={lockFollow}
              onClick={() => {
                setLockFollow(true);
                useDevice();
              }}
            >
              ⌖
            </Button>
          </div>
        </div>

        <div className="max-h-[42vh] space-y-2 overflow-auto border-t bg-background p-3">
        <p className="text-xs text-muted-foreground">
          Suggestions fill as you type. Pick one, then Go.{" "}
          <span>
            {findPlace(places, "home") ? "Home is saved." : "Home is not saved."}
          </span>
        </p>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            className="h-11"
            variant="outline"
            onClick={() => {
              setLockFollow(true);
              useDevice();
            }}
          >
            Use this device
          </Button>
          <Button type="button" className="h-11" variant="outline" onClick={clearTrip}>
            Clear route
          </Button>
          <Button
            type="button"
            className="h-11"
            variant="outline"
            onClick={saveHome}
          >
            Save end as home
          </Button>
          <Button
            type="button"
            className="h-11"
            variant={following ? "default" : "outline"}
            aria-pressed={following}
            onClick={() => setFollowing((on) => !on)}
          >
            {following ? "Stop following" : "Follow the receiver"}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground" aria-label="Map legend">
          P police · C camera · X crash · ! hazard · T traffic · ⊘ closed
        </p>
        <div className="flex flex-wrap gap-2" aria-label="Road reports">
          {REPORT_TYPES.map((type) => (
            <Button
              key={type}
              type="button"
              className="h-10"
              variant={dropType === type ? "default" : "outline"}
              aria-pressed={dropType === type}
              onClick={() => setDropType((current) => (current === type ? null : type))}
            >
              {reportLabel(type)}
            </Button>
          ))}
          <Button
            type="button"
            className="sr-only"
            disabled={busy}
            onClick={() => void askSentence()}
          >
            Route sentence
          </Button>
        </div>

        {deviceNote ? (
          <p className="text-sm text-muted-foreground">{deviceNote}</p>
        ) : null}
        {route && route.steps.length > 0 ? (
          <ol
            aria-label="Turns"
            className="max-h-48 space-y-2 overflow-auto rounded-lg border p-3 text-sm"
          >
            {route.steps.map((step, index) => (
              <li key={`${step.instruction}-${index}`} className="flex justify-between gap-3">
                <span>{step.instruction}</span>
                <span className="shrink-0 text-muted-foreground">
                  {formatDistance(step.distanceM)}
                </span>
              </li>
            ))}
          </ol>
        ) : null}

        <details className="rounded-lg border p-3 text-sm">
          <summary className="cursor-pointer font-medium">Pi addresses</summary>
          <div className="mt-3 space-y-3">
            <p className="text-xs text-muted-foreground">
              Lat/lon and the Pi URLs stay here. They are not the travel
              screen.
            </p>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs text-muted-foreground">
                Start latitude
                <Input
                  id="deck-from-lat"
                  value={draft.fromLat}
                  onChange={(event) => setField("fromLat", event.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                Start longitude
                <Input
                  id="deck-from-lon"
                  value={draft.fromLon}
                  onChange={(event) => setField("fromLon", event.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                End latitude
                <Input
                  id="deck-to-lat"
                  value={draft.toLat}
                  onChange={(event) => setField("toLat", event.target.value)}
                  inputMode="decimal"
                />
              </label>
              <label className="space-y-1 text-xs text-muted-foreground">
                End longitude
                <Input
                  id="deck-to-lon"
                  value={draft.toLon}
                  onChange={(event) => setField("toLon", event.target.value)}
                  inputMode="decimal"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs text-muted-foreground">
              Local search
              <Input
                id="deck-geocoder"
                value={draft.geocoderBase}
                onChange={(event) => setField("geocoderBase", event.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground">
              Receiver
              <Input
                id="deck-receiver"
                value={draft.receiverBase}
                onChange={(event) => setField("receiverBase", event.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground">
              OSRM
              <Input
                id="deck-osrm"
                value={draft.osrmBase}
                onChange={(event) => setField("osrmBase", event.target.value)}
                spellCheck={false}
              />
            </label>
            <label className="block space-y-1 text-xs text-muted-foreground">
              Tile template
              <Input
                id="deck-tiles"
                value={draft.tileTemplate}
                placeholder="http://127.0.0.1:8080/tiles/{z}/{x}/{y}.png"
                onChange={(event) => setField("tileTemplate", event.target.value)}
                spellCheck={false}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={pin === "from" ? "default" : "outline"}
                aria-pressed={pin === "from"}
                onClick={() => setPin("from")}
              >
                Map click sets start
              </Button>
              <Button
                type="button"
                variant={pin === "to" ? "default" : "outline"}
                aria-pressed={pin === "to"}
                onClick={() => setPin("to")}
              >
                Map click sets end
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              On the Pi: bun run extract:deck map.osm, then search:fix and
              osrm:fix.
            </p>
          </div>
        </details>

        <p className="text-sm text-muted-foreground">
          <Link href="/cyberdeck" className="text-primary underline-offset-4 hover:underline">
            Back to the offline deck
          </Link>
        </p>
        </div>
      </form>
    </div>
  );
}
