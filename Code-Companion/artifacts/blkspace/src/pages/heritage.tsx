import { useState } from "react";
import { Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AppShell } from "@/components/layout/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useYardHeritage } from "@/hooks/use-app-data";
import { getCurrentHandle } from "@/lib/auth";
import { useGuestMode } from "@/lib/guest-mode";
import { openHeritageShelf, saveHeritageNote } from "@/lib/yard-heritage";
import { isTauri } from "@/lib/tauri-api";

const FALLBACK = [
  {
    id: "black",
    title: "B.L.A.C.K.",
    place: "Tennessee State University",
    year: "1999",
    body: "Brothers for Love, Achievement, Culture & Knowledge. Founded in 1999 at Tennessee State University.",
  },
  {
    id: "liberia",
    title: "Liberia",
    place: "Liberia",
    year: "",
    body: "Liberian heritage is named on this shelf beside the campus story.",
  },
  {
    id: "kwanzaa",
    title: "Kwanzaa",
    place: "",
    year: "",
    body: "Kwanzaa is named on this shelf with B.L.A.C.K. and Liberia.",
  },
];

export default function HeritagePage() {
  const { isGuest } = useGuestMode();
  const queryClient = useQueryClient();
  const shared = useYardHeritage();
  const handle = getCurrentHandle();
  const entries = shared.data?.entries?.length ? shared.data.entries : FALLBACK;
  const opened = isTauri() ? [] : shared.data?.opened || [];
  const notes = isTauri() ? [] : shared.data?.notes || [];
  const mine = opened.some((row) => row.handle === handle);
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["yard", "heritage"] });

  const openShelf = async () => {
    if (isGuest) {
      toast("Create a free account to open the shelf.");
      return;
    }
    setSaving(true);
    try {
      await openHeritageShelf(handle);
      await refresh();
      toast.success("The shelf stays on the yard.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that to the yard.");
    } finally {
      setSaving(false);
    }
  };

  const saveNote = async () => {
    if (isGuest) {
      toast("Create a free account to open the shelf.");
      return;
    }
    setSaving(true);
    try {
      await saveHeritageNote(handle, note);
      await refresh();
      setNote("");
      toast.success("The shelf stays on the yard.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that to the yard.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AppShell>
      <div className="max-w-2xl space-y-4">
        <Link href="/hub" className="text-sm text-muted-foreground">
          Hub
        </Link>
        <div>
          <h1 className="text-2xl font-bold font-serif">Heritage shelf</h1>
          <p className="text-sm text-muted-foreground mt-1">
            The shelf stays on the yard.
          </p>
        </div>
        {entries.map((entry) => (
          <Card key={entry.id}>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">{entry.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm text-muted-foreground">
              {(entry.place || entry.year) && (
                <p>
                  {[entry.place, entry.year].filter(Boolean).join(" · ")}
                </p>
              )}
              <p className="text-foreground">{entry.body}</p>
            </CardContent>
          </Card>
        ))}
        {!isTauri() && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">On this yard</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {opened.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No one has opened the shelf on this yard yet.
                </p>
              ) : (
                <ul className="space-y-1">
                  {opened.map((row) => (
                    <li key={row.handle} className="text-sm">
                      @{row.handle} opened the shelf.
                    </li>
                  ))}
                </ul>
              )}
              {notes.map((row) => (
                <p key={row.handle} className="text-sm">
                  <span className="text-muted-foreground">@{row.handle}: </span>
                  {row.note}
                </p>
              ))}
              {mine ? (
                <p className="text-sm font-medium">You opened the shelf.</p>
              ) : (
                <Button size="sm" disabled={saving} onClick={openShelf}>
                  I opened the shelf
                </Button>
              )}
              <Textarea
                placeholder="A short note for the shelf"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
              />
              <Button size="sm" variant="secondary" disabled={saving} onClick={saveNote}>
                Save note
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </AppShell>
  );
}
