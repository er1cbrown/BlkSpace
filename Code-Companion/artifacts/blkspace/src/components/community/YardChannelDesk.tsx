import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Hash, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  channelSlug,
  createYardChannel,
  listYardChannelLines,
  listYardChannels,
  postYardChannelLine,
} from "@/lib/yard-channel";
import { getCurrentHandle } from "@/lib/auth";
import { openHostChannel } from "@/lib/host-channel";

/** Channel list and scroll for one yard. Lines are shared across browsers. */
export function YardChannelDesk({ yardId }: { yardId: string }) {
  const [channel, setChannel] = useState("general");
  const [draft, setDraft] = useState("");
  const [adding, setAdding] = useState("");
  const [pending, setPending] = useState(false);
  const qc = useQueryClient();
  const me = getCurrentHandle();
  const channels = useQuery({
    queryKey: ["yard", "channels", yardId],
    queryFn: () => listYardChannels(yardId),
    enabled: !!yardId,
    refetchInterval: 5_000,
  });
  const lines = useQuery({
    queryKey: ["yard", "channel-lines", yardId, channel],
    queryFn: () => listYardChannelLines(yardId, channel),
    enabled: !!yardId && !!channel,
    refetchInterval: 5_000,
  });
  const rows = lines.data || [];

  useEffect(() => {
    if (!yardId) return;
    return openHostChannel(yardId, (frame) => {
      if (frame.channel !== "scroll" || frame.channelId !== channel) return;
      void qc.invalidateQueries({
        queryKey: ["yard", "channel-lines", yardId, channel],
      });
    });
  }, [yardId, channel, qc]);

  const send = async () => {
    const text = draft.trim();
    if (!text || pending) return;
    setPending(true);
    try {
      await postYardChannelLine(yardId, channel, text);
      setDraft("");
      await qc.invalidateQueries({
        queryKey: ["yard", "channel-lines", yardId, channel],
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  const add = async () => {
    const name = adding.trim();
    if (!name || pending) return;
    setPending(true);
    try {
      const id = await createYardChannel(yardId, name);
      setAdding("");
      setChannel(id);
      await qc.invalidateQueries({ queryKey: ["yard", "channels", yardId] });
      toast.success(`#${id} is on the yard`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="grid md:grid-cols-3 gap-4">
      <Card className="md:col-span-1">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Channels</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1 max-h-80 overflow-y-auto">
          {(channels.data || []).map((item) => {
            const id = channelSlug(item.id || item.name);
            return (
              <button
                key={id}
                type="button"
                onClick={() => setChannel(id)}
                className={`w-full text-left rounded-lg border px-2 py-1.5 text-sm flex items-center gap-1 ${
                  channel === id
                    ? "border-primary bg-primary/10"
                    : "border-border/60"
                }`}
              >
                <Hash className="w-3.5 h-3.5" />
                {id}
              </button>
            );
          })}
          <div className="pt-2 flex gap-1">
            <Input
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
              placeholder="new-channel"
              className="h-8"
              onKeyDown={(e) => {
                if (e.key === "Enter") void add();
              }}
            />
            <Button size="sm" variant="outline" className="h-8" onClick={() => void add()}>
              Add
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">#{channel}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="min-h-[200px] max-h-80 overflow-y-auto space-y-2 border rounded-lg p-3 bg-muted/20">
            {rows.map((line) => (
              <div
                key={line.id}
                className={`text-sm max-w-[85%] rounded-lg px-3 py-2 ${
                  line.handle === me
                    ? "ml-auto bg-primary/20"
                    : "bg-background border"
                }`}
              >
                <p className="text-[10px] text-muted-foreground mb-0.5">
                  @{line.handle}
                </p>
                <p className="whitespace-pre-wrap">{line.body}</p>
              </div>
            ))}
            {rows.length === 0 && (
              <p className="text-xs text-muted-foreground text-center py-8">
                No lines in #{channel} yet.
              </p>
            )}
          </div>
          <div className="flex gap-2">
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Message #${channel}`}
              onKeyDown={(e) => {
                if (e.key === "Enter") void send();
              }}
            />
            <Button size="sm" className="gap-1" disabled={pending || !draft.trim()} onClick={() => void send()}>
              <Send className="w-3.5 h-3.5" /> Send
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
