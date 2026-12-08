import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useYardCash } from "@/hooks/use-app-data";
import { getCurrentHandle } from "@/lib/auth";
import { useGuestMode } from "@/lib/guest-mode";
import { isTauri } from "@/lib/tauri-api";
import {
  askCashOffer,
  markCashDelivered,
  markCashPaid,
  openCashStand,
  type CashOffer,
} from "@/lib/yard-cash";

const FALLBACK: CashOffer[] = [
  {
    id: "photo-set",
    title: "Photo set",
    dollars: 50,
    delivers: "8 edited photos",
    due: "3 days after the shoot",
  },
  {
    id: "org-setup",
    title: "Org setup",
    dollars: 125,
    delivers: "Hub page, one flyer, one event posted",
    due: "5 days after payment",
  },
  {
    id: "club-night",
    title: "Club night",
    dollars: 200,
    delivers: "The night posted, the going list, 15 photos",
    due: "Photos the next day",
  },
];

export function CashMenuPanel() {
  const { isGuest } = useGuestMode();
  const queryClient = useQueryClient();
  const shared = useYardCash();
  const handle = getCurrentHandle();
  const web = !isTauri();
  const offers = shared.data?.offers?.length ? shared.data.offers : FALLBACK;
  const stands = web ? shared.data?.stands || [] : [];
  const orders = web ? shared.data?.orders || [] : [];
  const mine = stands.find((row) => row.handle === handle);
  const [paymentUrl, setPaymentUrl] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["yard", "cash"] });

  const run = async (work: () => Promise<unknown>) => {
    if (isGuest) {
      toast("Create a free account to open a stand.");
      return;
    }
    setSaving(true);
    try {
      await work();
      await refresh();
      toast.success("The dollar menu stays on the yard.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save that to the yard.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Dollar menu</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          The dollar menu stays on the yard. Pay on the payment link. This yard
          does not charge the card. WeixBucks stay practice credits.
        </p>
        <ul className="space-y-2">
          {offers.map((offer) => (
            <li key={offer.id}>
              <p className="font-medium">
                {offer.title} · ${offer.dollars}
              </p>
              <p className="text-muted-foreground">
                {offer.delivers}. {offer.due}.
              </p>
            </li>
          ))}
        </ul>
        {web && (
          <>
            {stands.length === 0 ? (
              <p className="text-muted-foreground">No stand is open on this yard yet.</p>
            ) : (
              stands.map((stand) => (
                <div key={stand.handle} className="space-y-2 rounded-md border p-3">
                  <p>
                    @{stand.handle}
                    {stand.note ? ` · ${stand.note}` : ""}
                  </p>
                  <a
                    className="text-primary break-all"
                    href={stand.paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {stand.paymentUrl}
                  </a>
                  {stand.handle !== handle && (
                    <div className="flex flex-wrap gap-2">
                      {offers.map((offer) => (
                        <Button
                          key={offer.id}
                          size="sm"
                          variant="secondary"
                          disabled={saving}
                          onClick={() =>
                            run(() => askCashOffer(handle, stand.handle, offer.id))
                          }
                        >
                          Ask for {offer.title} · ${offer.dollars}
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
            {orders.length === 0 ? (
              <p className="text-muted-foreground">No dollar orders on this yard yet.</p>
            ) : (
              <ul className="space-y-2">
                {orders.map((order) => (
                  <li key={order.id} className="rounded-md border p-3 space-y-2">
                    <p>
                      {order.title} · ${order.dollars} · @{order.buyer} asked @{order.seller}
                    </p>
                    <p className="text-muted-foreground">
                      {order.status === "asked"
                        ? "Asked. The seller confirms when the dollars arrive."
                        : order.status === "paid"
                          ? "Paid. Delivery is still open."
                          : order.status === "delivered"
                            ? "Delivered."
                            : "Cancelled."}
                    </p>
                    {order.seller === handle && order.status === "asked" && (
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() => run(() => markCashPaid(handle, order.id))}
                      >
                        Dollars arrived
                      </Button>
                    )}
                    {order.seller === handle && order.status === "paid" && (
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() => run(() => markCashDelivered(handle, order.id))}
                      >
                        Delivered
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {mine ? (
              <p>Your payment link is on the yard.</p>
            ) : null}
            <Input
              value={paymentUrl}
              onChange={(e) => setPaymentUrl(e.target.value)}
              placeholder="https:// payment link"
            />
            <Textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="A short note for buyers"
              rows={2}
            />
            <Button
              size="sm"
              disabled={saving}
              onClick={() =>
                run(async () => {
                  await openCashStand(handle, paymentUrl, note);
                  setPaymentUrl("");
                  setNote("");
                })
              }
            >
              Open my stand
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
