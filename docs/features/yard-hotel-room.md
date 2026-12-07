# Yard room

**Status:** In product · one shared 2D room per yard  
**Route:** `/hub/room`  
**API:** `GET` and `POST /api/yards/hotel`

## Claim

A yard has one tile room. People step one tile at a time. A paper doll is hair, top, and bottom. Furniture is a saved layout. Chat is the last 40 lines in that room.

The dev server keeps the shared copy in memory. Two browsers on that server see the same floor. If the request fails, the room stays in this browser. Restarting the server clears the shared copy.

Capacity is 25 people. A person who stops heartbeating drops out after 12 seconds. Fan-out is that cap, not the whole campus.

## Out of scope

3D avatars, physics, voice, a persistent world map, skills, and user-generated game runtimes. Those are other products. This room is the Habbo-class slice only.

## Code

| Path | Role |
|------|------|
| `src/lib/yard-hotel.ts` | Rules, paper doll, offline copy |
| `src/pages/yard-hotel.tsx` | Floor, doll, furniture, chat |
| `server/yard-hotel.mjs` | In-memory shared room |
