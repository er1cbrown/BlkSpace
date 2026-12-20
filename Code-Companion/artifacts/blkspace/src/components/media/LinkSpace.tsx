import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getCurrentDisplayName, getCurrentHandle } from "@/lib/auth";
import {
  SPACE_CAP,
  SPACE_COLS,
  SPACE_DOOR,
  SPACE_FURNITURE,
  SPACE_ROWS,
  applyLinkStep,
  linkSpaceClientId,
  loadLinkSpace,
  saveLinkSpace,
  sanitizeOwner,
  spaceCells,
  type SpaceDir,
  type SpaceKind,
  type SpaceListing,
  type SpaceStep,
  type UserSpace,
} from "@/lib/link-space";
import { DOLL_BOTTOM, DOLL_HAIR, DOLL_SWATCH, DOLL_TOP, loadDoll, saveDoll, type Doll } from "@/lib/yard-hotel";

const TW = 64;
const TH = 32;
const DIRS: Record<string, SpaceDir> = {
  ArrowUp: "n",
  ArrowDown: "s",
  ArrowLeft: "w",
  ArrowRight: "e",
  w: "n",
  s: "s",
  a: "w",
  d: "e",
};
const STEP: Record<SpaceDir, [number, number]> = {
  n: [0, -1],
  s: [0, 1],
  w: [-1, 0],
  e: [1, 0],
};
const PIECE_FILL: Record<SpaceKind, string> = {
  chair: "#8b5a2b",
  sofa: "#9a3412",
  table: "#a16207",
  plant: "#166534",
  rug: "#9f1239",
  poster: "#1e3a8a",
};

function roomIdentity(clientId: string): { handle: string; displayName: string } {
  const handle = getCurrentHandle();
  const displayName = getCurrentDisplayName();
  if (handle && handle !== "demo_user") return { handle, displayName };
  const tail = clientId.slice(-4);
  return { handle: `guest_${tail}`, displayName: `Guest ${tail}` };
}

function tileOrigin(x: number, y: number): { left: number; top: number } {
  return {
    left: (x - y) * (TW / 2) + (SPACE_ROWS - 1) * (TW / 2),
    top: (x + y) * (TH / 2) + 28,
  };
}

const BOARD_W = (SPACE_COLS + SPACE_ROWS - 2) * (TW / 2) + TW;
const BOARD_H = (SPACE_COLS + SPACE_ROWS - 2) * (TH / 2) + TH + 64;

/**
 * The link-desk user room. One floor per handle.
 * The owner places furniture. A guest walks in through the door.
 */
export function LinkSpace() {
  const clientId = useMemo(() => linkSpaceClientId(), []);
  const identity = useMemo(() => roomIdentity(clientId), [clientId]);
  const [owner, setOwner] = useState(identity.handle);
  const [room, setRoom] = useState<UserSpace | null>(() => loadLinkSpace(identity.handle));
  const [rooms, setRooms] = useState<SpaceListing[]>([]);
  const [doll, setDoll] = useState<Doll>(() => loadDoll());
  const [placeKind, setPlaceKind] = useState<SpaceKind | "">("");
  const [draft, setDraft] = useState("");
  const [visit, setVisit] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState("Opening your room");
  const [shared, setShared] = useState(false);
  const roomRef = useRef(room);
  const dollRef = useRef(doll);
  const ownerRef = useRef(owner);
  roomRef.current = room;
  dollRef.current = doll;
  ownerRef.current = owner;
  const pushRef = useRef<(extra: Partial<SpaceStep>, nextOwner?: string) => Promise<void>>(async () => undefined);
  const owns = identity.handle === owner;

  async function push(extra: Partial<SpaceStep>, nextOwner = ownerRef.current) {
    const me = roomRef.current?.owner === nextOwner
      ? roomRef.current.occupants.find((person) => person.clientId === clientId)
      : undefined;
    const body: SpaceStep = {
      owner: nextOwner,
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
      const res = await fetch("/api/weixnet/space", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = (await res.json()) as { room: UserSpace | null; error?: string; notice?: string };
      if (res.ok) {
        setShared(true);
        if (ownerRef.current === nextOwner) {
          setRoom(payload.room);
          if (payload.room) saveLinkSpace(payload.room);
        }
        setStatus(payload.error || payload.notice || (payload.room ? `${payload.room.occupants.length}/${SPACE_CAP} in the room` : "That room is not open."));
        return;
      }
      setStatus(payload.error || "The room did not take that.");
      return;
    } catch {
      /* this browser keeps the tiles */
    }
    const local = applyLinkStep(
      roomRef.current?.owner === nextOwner ? roomRef.current : loadLinkSpace(nextOwner),
      body,
      Date.now(),
    );
    setShared(false);
    if (ownerRef.current === nextOwner) {
      setRoom(local.room);
      if (local.room) saveLinkSpace(local.room);
    }
    setStatus(local.error || local.notice || "This browser only. Start the dev server to share the room.");
  }
  pushRef.current = push;

  useEffect(() => {
    let stop = false;
    const here = owner;
    const beat = window.setInterval(() => {
      if (!stop && document.visibilityState === "visible") void pushRef.current({}, here);
    }, 4000);
    const pull = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/weixnet/space?owner=${encodeURIComponent(here)}`);
        if (!res.ok || stop) return;
        const payload = (await res.json()) as { room: UserSpace | null };
        if (stop) return;
        setShared(true);
        setRoom(payload.room);
        if (payload.room) saveLinkSpace(payload.room);
      } catch {
        if (!stop) setShared(false);
      }
    }, 1500);
    const list = window.setInterval(async () => {
      try {
        const res = await fetch("/api/weixnet/space");
        if (!res.ok || stop) return;
        const payload = (await res.json()) as { rooms?: SpaceListing[] };
        if (!stop && Array.isArray(payload.rooms)) setRooms(payload.rooms);
      } catch {
        /* the navigator waits for the server */
      }
    }, 5000);
    const onLocal = (event: Event) => {
      const detail = (event as CustomEvent<string>).detail;
      if (detail === here) setRoom(loadLinkSpace(here));
    };
    window.addEventListener("blkspace-link-space", onLocal);
    void pushRef.current({}, here);
    void fetch("/api/weixnet/space")
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: { rooms?: SpaceListing[] } | null) => {
        if (!stop && payload && Array.isArray(payload.rooms)) setRooms(payload.rooms);
      })
      .catch(() => undefined);
    return () => {
      stop = true;
      window.clearInterval(beat);
      window.clearInterval(pull);
      window.clearInterval(list);
      window.removeEventListener("blkspace-link-space", onLocal);
      const body = JSON.stringify({
        owner: here,
        clientId,
        handle: identity.handle,
        leave: true,
      });
      void fetch("/api/weixnet/space", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => undefined);
    };
  }, [owner, clientId, identity.handle]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const dir = DIRS[event.key];
      if (!dir) return;
      const target = event.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
        return;
      }
      event.preventDefault();
      const me = roomRef.current?.occupants.find((person) => person.clientId === clientId);
      if (!me || roomRef.current?.owner !== ownerRef.current) return;
      const [dx, dy] = STEP[dir];
      void pushRef.current({ x: me.x + dx, y: me.y + dy, dir });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [clientId]);

  const furnitureAt = useMemo(() => {
    const map = new Map<string, { kind: SpaceKind; origin: boolean; id: string }>();
    for (const piece of room?.furniture || []) {
      for (const cell of spaceCells(piece)) {
        map.set(`${cell.x},${cell.y}`, {
          kind: piece.kind,
          origin: cell.x === piece.x && cell.y === piece.y,
          id: piece.id,
        });
      }
    }
    return map;
  }, [room]);

  function onCell(x: number, y: number) {
    if (owns && placeKind) {
      void push({ place: { kind: placeKind, x, y } });
      setPlaceKind("");
      return;
    }
    const me = room?.occupants.find((person) => person.clientId === clientId);
    if (!me) return;
    const dx = Math.abs(me.x - x);
    const dy = Math.abs(me.y - y);
    if (dx + dy !== 1) return;
    const dir: SpaceDir = x > me.x ? "e" : x < me.x ? "w" : y > me.y ? "s" : "n";
    void push({ x, y, dir });
  }

  function onSay(event: FormEvent) {
    event.preventDefault();
    const say = draft.trim();
    if (!say) return;
    setDraft("");
    void push({ say });
  }

  function onVisit(event: FormEvent) {
    event.preventDefault();
    const next = sanitizeOwner(visit);
    if (!next) {
      setStatus("Type the owner's handle.");
      return;
    }
    setVisit("");
    setPlaceKind("");
    setRoom(loadLinkSpace(next));
    setOwner(next);
  }

  function onTitle(event: FormEvent) {
    event.preventDefault();
    const name = title.trim();
    if (!name) return;
    setTitle("");
    void push({ name });
  }

  function onDoll(part: keyof Doll, value: Doll[keyof Doll]) {
    const next = { ...doll, [part]: value };
    setDoll(next);
    dollRef.current = next;
    saveDoll(next);
    void push({ doll: next });
  }

  const me = room?.occupants.find((person) => person.clientId === clientId);
  const tiles = Array.from({ length: SPACE_ROWS * SPACE_COLS }, (_, index) => ({
    x: index % SPACE_COLS,
    y: Math.floor(index / SPACE_COLS),
  })).sort((a, b) => a.x + a.y - (b.x + b.y));
  const people = [...(room?.occupants || [])].sort((a, b) => a.x + a.y - (b.x + b.y));
  const now = Date.now();

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle className="text-base">{room?.name || `${owner}'s room`}</CardTitle>
          <Badge variant="secondary">{shared ? "Shared on this server" : "This browser only"}</Badge>
          <Badge variant="outline">
            {room ? `${room.occupants.length}/${SPACE_CAP}` : "closed"}
          </Badge>
          {room?.door === "locked" ? <Badge variant="outline">Door locked</Badge> : null}
        </div>
        <CardDescription>
          This room belongs to @{owner}. The door is the front tile. Arrow keys move one step.
          The campus floor stays on <Link href="/hub/room" className="underline">/hub/room</Link>.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-xs text-muted-foreground">{status}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant={owner === identity.handle ? "default" : "outline"} onClick={() => {
            setPlaceKind("");
            setRoom(loadLinkSpace(identity.handle));
            setOwner(identity.handle);
          }}>
            My room
          </Button>
          <form className="flex gap-2" onSubmit={onVisit}>
            <Input
              value={visit}
              onChange={(event) => setVisit(event.target.value)}
              placeholder="Visit a handle"
              aria-label="Visit a handle"
              className="h-8 w-36"
            />
            <Button type="submit" size="sm" variant="outline">Enter</Button>
          </form>
          {owns && room ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void push({ door: room.door === "locked" ? "open" : "locked" })}
            >
              {room.door === "locked" ? "Open the door" : "Lock the door"}
            </Button>
          ) : null}
        </div>

        <div className="overflow-x-auto rounded-lg bg-[#1f3d2e] p-3">
          <div className="relative mx-auto" style={{ width: BOARD_W, height: BOARD_H }} role="grid" aria-label={`${owner}'s room`}>
            {tiles.map(({ x, y }) => {
              const spot = tileOrigin(x, y);
              const piece = furnitureAt.get(`${x},${y}`);
              const door = x === SPACE_DOOR.x && y === SPACE_DOOR.y;
              const fill = piece ? PIECE_FILL[piece.kind] : door ? "#d6b483" : (x + y) % 2 === 0 ? "#6f946f" : "#7eaa78";
              return (
                <button
                  key={`${x}-${y}`}
                  type="button"
                  role="gridcell"
                  aria-label={door ? "Door" : `Tile ${x + 1}, ${y + 1}`}
                  onClick={() => onCell(x, y)}
                  className="absolute"
                  style={{
                    left: spot.left,
                    top: spot.top,
                    width: TW,
                    height: TH,
                    clipPath: "polygon(50% 0, 100% 50%, 50% 100%, 0 50%)",
                    background: fill,
                  }}
                >
                  {piece?.origin ? (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[8px] font-medium uppercase text-white">
                      {SPACE_FURNITURE[piece.kind].label}
                    </span>
                  ) : null}
                </button>
              );
            })}
            {people.map((person) => {
              const spot = tileOrigin(person.x, person.y);
              const line = [...(room?.chat || [])].reverse().find((row) => row.clientId === person.clientId && now - row.at < 8000);
              return (
                <div
                  key={person.clientId}
                  className="pointer-events-none absolute z-10 flex -translate-x-1/2 -translate-y-full flex-col items-center"
                  style={{ left: spot.left + TW / 2, top: spot.top + TH / 2 }}
                  title={person.displayName}
                >
                  {line ? (
                    <span className="mb-0.5 max-w-24 rounded bg-white px-1 text-[9px] leading-tight text-stone-900">
                      {line.text}
                    </span>
                  ) : null}
                  <span
                    className={`flex h-3 w-4 overflow-hidden rounded-sm ${person.clientId === clientId ? "ring-2 ring-orange-300" : ""}`}
                  >
                    <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.hair] }} />
                    <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.top] }} />
                    <i className="h-full w-1/3" style={{ background: DOLL_SWATCH[person.doll.bottom] }} />
                  </span>
                  <span className="text-[9px] font-semibold text-white drop-shadow">{person.handle}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <section className="min-w-40 flex-1 space-y-2">
            <h2 className="text-sm font-medium">{owns ? "Furnish your room" : "Furniture"}</h2>
            {owns ? (
              <div className="flex flex-wrap gap-1">
                {(Object.keys(SPACE_FURNITURE) as SpaceKind[]).map((kind) => (
                  <Button
                    key={kind}
                    type="button"
                    size="sm"
                    variant={placeKind === kind ? "default" : "outline"}
                    onClick={() => setPlaceKind(placeKind === kind ? "" : kind)}
                  >
                    {SPACE_FURNITURE[kind].label}
                  </Button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">Only @{owner} places furniture.</p>
            )}
            <p className="text-[11px] text-muted-foreground">
              {owns && placeKind
                ? `Click a tile to place the ${SPACE_FURNITURE[placeKind].label}. The door stays clear.`
                : me
                  ? `@${me.handle} at ${me.x + 1},${me.y + 1}`
                  : "Walking in…"}
            </p>
            {owns && room ? (
              <ul className="space-y-1 text-xs">
                {room.furniture.map((piece) => (
                  <li key={piece.id} className="flex items-center justify-between gap-2">
                    <span>
                      {SPACE_FURNITURE[piece.kind].label} {piece.x + 1},{piece.y + 1}
                    </span>
                    <button type="button" className="text-muted-foreground underline" onClick={() => void push({ removeFurnitureId: piece.id })}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {owns ? (
              <form className="flex gap-2" onSubmit={onTitle}>
                <Input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="Name this room"
                  aria-label="Name this room"
                  className="h-8"
                />
                <Button type="submit" size="sm" variant="outline">Save</Button>
              </form>
            ) : null}
          </section>
          <section className="min-w-40 flex-1 space-y-2">
            <h2 className="text-sm font-medium">In the room</h2>
            <form className="flex gap-2" onSubmit={onSay}>
              <Input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Say something"
                aria-label="Say something"
                className="h-8"
              />
              <Button type="submit" size="sm">Say</Button>
            </form>
            <ul className="max-h-28 space-y-1 overflow-y-auto text-xs">
              {(room?.chat || []).slice(-8).map((line) => (
                <li key={line.id}>
                  <span className="font-medium">@{line.handle}</span> {line.text}
                </li>
              ))}
            </ul>
            {rooms.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {rooms.map((row) => (
                  <Button
                    key={row.owner}
                    type="button"
                    size="sm"
                    variant={row.owner === owner ? "default" : "outline"}
                    onClick={() => {
                      setPlaceKind("");
                      setRoom(loadLinkSpace(row.owner));
                      setOwner(row.owner);
                    }}
                  >
                    @{row.owner} · {row.people}
                  </Button>
                ))}
              </div>
            ) : null}
          </section>
          <section className="space-y-2">
            <h2 className="text-sm font-medium">Paper doll</h2>
            <DollRow label="Hair" values={DOLL_HAIR} current={doll.hair} onPick={(value) => onDoll("hair", value)} />
            <DollRow label="Top" values={DOLL_TOP} current={doll.top} onPick={(value) => onDoll("top", value)} />
            <DollRow label="Bottom" values={DOLL_BOTTOM} current={doll.bottom} onPick={(value) => onDoll("bottom", value)} />
          </section>
        </div>
      </CardContent>
    </Card>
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
          aria-label={`${label} ${value}`}
          onClick={() => onPick(value)}
          className={`h-4 w-4 rounded-sm border ${current === value ? "ring-2 ring-orange-400" : ""}`}
          style={{ background: DOLL_SWATCH[value] }}
        />
      ))}
    </div>
  );
}
