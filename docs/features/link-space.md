# Link desk user room

**Status:** In product · one room per handle  
**Pages:** `/blkshi` and `/mesh-test`  
**API:** `GET` and `POST /api/weixnet/space`

## Claim

The link desk has a user room. The room belongs to a handle. The owner places a chair, sofa, table, plant, rug, or poster. Guests walk in through the front door, one tile at a time, and the last lines of chat sit on the floor. The door can be locked. A locked door admits only the owner.

The floor is an 8×8 isometric grid. Capacity is 8. A person who stops heartbeating drops out 12 seconds after the current process started hearing from them. The dev server keeps the rooms in `tmp/link-space.json`. Two browsers on that server see the same floor. If Turso is configured, the same document is the shared copy. If the request fails, the room stays in this browser.

The campus room at `/hub/room` is still one shared floor for the yard. This room is the one a person owns.

## Out of scope

A furniture catalog, trading, pets, stairs, walls, pathfinding, voice, and a map of many public halls. The native Route B spool still does not drain. Walking this room does not send a Reticulum note.

## Code

| Path | Role |
|------|------|
| `src/lib/link-space.ts` | Rules and the offline copy |
| `src/components/media/LinkSpace.tsx` | Isometric floor on the link desk |
| `server/link-space.mjs` | Shared room file |
