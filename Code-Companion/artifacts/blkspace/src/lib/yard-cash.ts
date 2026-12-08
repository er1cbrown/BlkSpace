/**
 * Shared dollar menu. The buyer pays on the seller's https link.
 * This module does not charge a card.
 */
import { hostedPost } from "@/lib/hosted-api";

export interface CashOffer {
  id: string;
  title: string;
  dollars: number;
  delivers: string;
  due: string;
}

export interface CashStand {
  handle: string;
  paymentUrl: string;
  note: string;
  openedAt: string;
}

export interface CashOrder {
  id: string;
  offer: string;
  title: string;
  dollars: number;
  buyer: string;
  seller: string;
  status: string;
  askedAt: string;
  paidAt: string;
  deliveredAt: string;
}

export interface CashMenu {
  offers: CashOffer[];
  stands: CashStand[];
  orders: CashOrder[];
}

async function postCash(body: Record<string, unknown>) {
  const res = await hostedPost("/api/yards/cash", body);
  const payload = await res.json().catch(() => null);
  if (!res.ok || payload?.ok === false) {
    throw new Error(payload?.error || "Could not save that to the yard.");
  }
  return payload;
}

export async function openCashStand(handle: string, paymentUrl: string, note = "") {
  return postCash({ action: "open", handle, paymentUrl, note });
}

export async function askCashOffer(handle: string, seller: string, offer: string) {
  return postCash({ action: "ask", handle, seller, offer });
}

export async function markCashPaid(handle: string, orderId: string) {
  return postCash({ action: "paid", handle, orderId });
}

export async function markCashDelivered(handle: string, orderId: string) {
  return postCash({ action: "delivered", handle, orderId });
}

export async function loadCashMenu(): Promise<CashMenu | null> {
  try {
    const res = await fetch("/api/yards/cash");
    if (!res.ok) return null;
    const body = await res.json();
    if (!Array.isArray(body?.offers)) return null;
    return {
      offers: body.offers,
      stands: Array.isArray(body.stands) ? body.stands : [],
      orders: Array.isArray(body.orders) ? body.orders : [],
    };
  } catch {
    return null;
  }
}
