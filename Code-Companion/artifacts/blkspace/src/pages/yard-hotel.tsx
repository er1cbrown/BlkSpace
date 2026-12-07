import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { AppShell } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getCurrentDisplayName, getCurrentHandle } from "@/lib/auth";
import { loadUiPrefs } from "@/lib/ui-prefs";
import { TOWN_OPTIONS } from "@/lib/towns";
import {
  DOLL_BOTTOM,
  DOLL_HAIR,
  DOLL_SWATCH,
  DOLL_TOP,
  FURNITURE_KINDS,
  HOTEL_CAP,
  HOTEL_COLS,
  HOTEL_ROWS,
  applyHotelStep,
  furnitureCells,
  hotelClientId,
  loadDoll,
  loadHotelRoom,
  saveDoll,
  saveHotelRoom,
  type Dir,
  type Doll,
  type FurnitureKind,
  type HotelRoom,
  type HotelStep,
} from "@/lib/yard-hotel";

const DIRS: Record<string, Dir> = {
  ArrowUp: "n",
  ArrowDown: "s",
  ArrowLeft: "w",
  ArrowRight: "e",
  w: "n",
  s: "s",
  a: "w",
  d: "e",
};

const STEP: Record<Dir, [number, number]> = {
  n: [0, -1],
  s: [0, 1],
  w: [-1, 0],
  e: [1, 0],
};

function roomIdentity(clientId: string): { handle: string; displayName: string } {
  const handle = getCurrentHandle();
  const displayName = getCurrentDisplayName();
  if (handle && handle !== "demo_user") return { handle, displayName };
  const tail = clientId.slice(-4);
  return { handle: `guest_${tail}`, displayName: `Guest ${tail}` };
}

/**
 * Shared 2D yard room. The dev server holds the tiles both browsers see.
 * A failed fetch keeps the room in this browser.
 */
export default function YardHotelPage() {
  const clientId = useMemo(() => hotelClientId(), []);
  const identity = useMemo(() => roomIdentity(clientId), [clientId]);
  const [yardId, setYardId] = useState(() => loadUiPrefs().homeYardId || "tsu");
  const [room, setRoom] = useState<HotelRoom>(() => loadHotelRoom(loadUiPrefs().homeYardId || "tsu"));
  const [doll, setDoll] = useState<Doll>(() => loadDoll());
  const [placeKind, setPlaceKind] = useState<FurnitureKind | "">("");
  const [draft, setDraft] = useState("");
  const [status, setStatus] = useState("Opening the yard room");
  const [shared, setShared] = useState(false);
  const roomRef = useRef(room);
  const dollRef = useRef(doll);
  const yardRef = useRef(yardId);
  roomRef.current = room;
  dollRef.current = doll;
  yardRef.current = yardId;
  const pushRef = useRef<(extra: Partial<HotelStep>, yard?: string) => Promise<void>>(async () => undefined);

  async function push(extra: Partial<HotelStep>, yard = yardRef.current) {
    const me = roomRef.current.occupants.find((person) => person.clientId === clientId);
    const body: HotelStep = {
      yardId: yard,
      clientId,
      handle: identity.handle,
      displayName: identity.displayName,
      x: me?.x,
      y: me?.y,
      dir: me?.dir || "s",
      doll: dollRef.current,
      ...extra,
    };
    try {
      const res = await fetch("/api/yards/hotel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) {
        const payload = (await res.json()) as { room: HotelRoom; error?: string; notice?: string };
        setShared(true);
        setRoom(payload.room);
        saveHotelRoom(payload.room);
        setStatus(payload.error || payload.notice || `${payload.room.occupants.length}/${HOTEL_CAP} in the room`);
        return;
      }
    } catch {
      /* this browser keeps the tiles */
    }
    const local = applyHotelStep(
      roomRef.current.yardId === yard ? roomRef.current : loadHotelRoom(yard),
      body,
      Date.now(),
    );
    setShared(false);
    setRoom(local.room);
    saveHotelRoom(local.room);
    setStatus(local.error || local.notice || "This browser only. Start the dev server to share the room.");
  }
  pushRef.current = push;

  useEffect(() => {
    let stop = false;
    const yard = yardId;
    const beat = window.setInterval(() => {
      if (!stop && document.visibilityState === "visible") void pushRef.current({}, yard);
    }, 4000);
    const pull = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/yards/hotel?yard=${encodeURIComponent(yard)}`);
        if (!res.ok || stop) return;
        const payload = (await res.json()) as { room: HotelRoom };
        if (stop || !payload.room) return;
        setShared(true);
        setRoom(payload.room);
        saveHotelRoom(payload.room);
      } catch {
        if (!stop) setShared(false);
      }
    }, 1500);
    const onLocal = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === yard) setRoom(loadHotelRoom(yard));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === `blkspace_yard_hotel_v1_${yard}`) setRoom(loadHotelRoom(yard));
    };
    window.addEventListener("blkspace-hotel", onLocal);
    window.addEventListener("storage", onStorage);
    void pushRef.current({ spawn: true }, yard);
    return () => {
      stop = true;
      window.clearInterval(beat);
      window.clearInterval(pull);
      window.removeEventListener("blkspace-hotel", onLocal);
      window.removeEventListener("storage", onStorage);
      const me = roomRef.current.occupants.find((person) => person.clientId === clientId);
      const body = JSON.stringify({
        yardId: yard,
        clientId,
        handle: identity.handle,
        leave: true,
        x: me?.x,
        y: me?.y,
      });
      void fetch("/api/yards/hotel", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => undefined);
    };
  }, [yardId, clientId, identity.handle]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dir = DIRS[event.key];
      if (!dir) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        return;
      }
      event.preventDefault();
      const me = roomRef.current.occupants.find((person) => person.clientId === clientId);
      if (!me) return;
      const [dx, dy] = STEP[dir];
      void pushRef.current({ x: me.x + dx, y: me.y + dy, dir });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clientId]);

  const furnitureAt = useMemo(() => {
    const map = new Map<string, { kind: FurnitureKind; origin: boolean; id: string }>();
    for (const piece of room.furniture) {
      for (const cell of furnitureCells(piece)) {
        map.set(`${cell.x},${cell.y}`, {
          kind: piece.kind,
          origin: cell.x === piece.x && cell.y === piece.y,
          id: piece.id,
        });
      }
    }
    return map;
  }, [room.furniture]);

  function onCell(x: number, y: number) {
    if (placeKind) {
      void push({ place: { kind: placeKind, x, y } });
      setPlaceKind("");
      return;
    }
    const me = room.occupants.find((person) => person.clientId === clientId);
    if (!me) return;
    const dx = Math.abs(me.x - x);
    const dy = Math.abs(me.y - y);
    if (dx + dy !== 1) return;
    const dir: Dir = x > me.x ? "e" : x < me.x ? "w" : y > me.y ? "s" : "n";
    void push({ x, y, dir });
  }

  function onDoll(part: keyof Doll, value: Doll[keyof Doll]) {
    const next = { ...doll, [part]: value };
    setDoll(next);
    dollRef.current = next;
    saveDoll(next);
    void push({ doll: next });
  }

  function onSay(event: FormEvent) {
    event.preventDefault();
    const say = draft.trim();
    if (!say) return;
    setDraft("");
    void push({ say });
  }

  const me = room.occupants.find((person) => person.clientId === clientId);

  return (
    <AppShell wide>
      <div className="mx-auto max-w-5xl space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/hub">
            <Button variant="ghost" size="sm" className="pl-0">
              Hub
            </Button>
          </Link>
          <h1 className="font-serif text-2xl font-bold">Yard room</h1>
          <Badge variant="secondary">{shared ? "Shared on this server" : "This browser only"}</Badge>
          <Badge variant="outline">
            {room.occupants.length}/{HOTEL_CAP}
          </Badge>
        </div>
        <p className="max-w-2xl text-sm text-muted-foreground">
          One 2D room for {yardId.toUpperCase()}. Arrow keys or a neighboring tile move you one step.
          Open <span className="font-medium text-foreground">/hub/room</span> in a second browser on
          this same dev server and both dots share the floor. The room lives in this server process.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground" htmlFor="yard-room-yard">
            Yard
          </label>
          <select
            id="yard-room-yard"
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={yardId}
            onChange={(event) => {
              const next = event.target.value;
              setYardId(next);
              setRoom(loadHotelRoom(next));
            }}
          >
            {TOWN_OPTIONS.map((town) => (
              <option key={town.id} value={town.id}>
                {town.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-muted-foreground">{status}</span>
        </div>

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_16rem]">
          <div
            className="grid gap-px rounded-lg bg-emerald-950/50 p-1"
            style={{ gridTemplateColumns: `repeat(${HOTEL_COLS}, minmax(0, 1fr))` }}
            role="grid"
            aria-label="Yard room floor"
          >
            {Array.from({ length: HOTEL_ROWS * HOTEL_COLS }, (_, index) => {
              const x = index % HOTEL_COLS;
              const y = Math.floor(index / HOTEL_COLS);
              const piece = furnitureAt.get(`${x},${y}`);
              const people = room.occupants.filter((person) => person.x === x && person.y === y);
              const rug = piece && !FURNITURE_KINDS[piece.kind].solid;
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  role="gridcell"
                  aria-label={`Tile ${x + 1}, ${y + 1}`}
                  onClick={() => onCell(x, y)}
                  className={`relative flex aspect-square min-h-7 items-center justify-center rounded-sm text-[10px] ${
                    rug ? "bg-amber-900/50" : piece ? "bg-stone-700 text-stone-100" : "bg-emerald-900/70"
                  }`}
                >
                  {piece?.origin && (
                    <span className="pointer-events-none absolute left-0.5 top-0 text-[8px] uppercase opacity-80">
                      {FURNITURE_KINDS[piece.kind].label}
                    </span>
                  )}
                  {people.map((person) => (
                    <span
                      key={person.clientId}
                      title={person.displayName}
                      className={`z-10 flex flex-col items-center leading-none ${
                        person.clientId === clientId ? "ring-2 ring-orange-400" : ""
                      }`}
                    >
                      <span className="flex h-2 w-3 overflow-hidden rounded-sm">
                        <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.hair] }} />
                        <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.top] }} />
                        <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.bottom] }} />
                      </span>
                      <span className="font-semibold text-white">{person.handle.slice(0, 2)}</span>
                    </span>
                  ))}
                </button>
              );
            })}
          </div>

          <div className="space-y-3">
            <section className="space-y-2 rounded-lg border p-3">
              <h2 className="text-sm font-medium">Paper doll</h2>
              <DollRow label="Hair" values={DOLL_HAIR} current={doll.hair} onPick={(value) => onDoll("hair", value)} />
              <DollRow label="Top" values={DOLL_TOP} current={doll.top} onPick={(value) => onDoll("top", value)} />
              <DollRow label="Bottom" values={DOLL_BOTTOM} current={doll.bottom} onPick={(value) => onDoll("bottom", value)} />
              <p className="text-[11px] text-muted-foreground">
                {me ? `@${me.handle} at ${me.x + 1},${me.y + 1}` : "Walking in…"}
              </p>
            </section>
            <section className="space-y-2 rounded-lg border p-3">
              <h2 className="text-sm font-medium">Furniture</h2>
              <div className="flex flex-wrap gap-1">
                {(Object.keys(FURNITURE_KINDS) as FurnitureKind[]).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    size="sm"
                    variant={placeKind === kind ? "default" : "outline"}
                    onClick={() => setPlaceKind(placeKind === kind ? "" : kind)}
                  >
                    {FURNITURE_KINDS[kind].label}
                  </Button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground">
                {placeKind ? `Click a tile to place the ${FURNITURE_KINDS[placeKind].label}.` : "Pick a piece, then click the floor."}
              </p>
              <ul className="space-y-1 text-xs">
                {room.furniture.map((piece) => (
                  <li key={piece.id} className="flex items-center justify-between gap-2">
                    <span>
                      {FURNITURE_KINDS[piece.kind].label} {piece.x + 1},{piece.y + 1}
                    </span>
                    <button
                      type="button"
                      className="text-muted-foreground underline"
                      onClick={() => void push({ removeFurnitureId: piece.id })}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="space-y-2 rounded-lg border p-3">
              <h2 className="text-sm font-medium">Room chat</h2>
              <ul className="max-h-40 space-y-1 overflow-y-auto text-xs">
                {room.chat.map((line) => (
                  <li key={line.id}>
                    <span className="font-medium">@{line.handle}</span> {line.text}
                  </li>
                ))}
              </ul>
              <form className="flex gap-1" onSubmit={onSay}>
                <Input
                  value={draft}
                  maxLength={80}
                  placeholder="Say something in the room"
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label="Room chat"
                />
                <Button type="submit" size="sm">
                  Say
                </Button>
              </form>
            </section>
          </div>
        </div>
      </div>
    </AppShell>
  );
}

function DollRow<T extends string>({
  label,
  values,
  current,
  onPick,
}: {
  label: string;
  values: readonly T[];
  current: T;
  onPick: (value: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="w-12 text-[11px] text-muted-foreground">{label}</span>
      {values.map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === current}
          title={value}
          onClick={() => onPick(value)}
          className={`h-5 w-5 rounded-sm border ${value === current ? "ring-2 ring-orange-400" : ""}`}
          style={{ background: DOLL_SWATCH[value] }}
        />
      ))}
    </div>
  );
}
