/** BEMU closed-loop rewards (BlkBucks points). Not cash, no cash-out. */

export const BLKBUCKS = {
  symbol: "BB",
  name: "BlkBucks",
  cashOut: false,
  earn: {
    purchasePerWb: 1,
    dailyStreak: 10,
    referral: 50,
    firstListing: 25,
    review: 5,
  },
  redeem: { maxPercentOfOrder: 0.2, pointValueWb: 0.1 }, // 10 BB = 1 WB off, max 20%
} as const;

export type BemuRewardEvent = {
  id: string;
  at: number;
  kind: "purchase" | "streak" | "referral" | "listing" | "review" | "redeem" | "promo";
  amount: number;
  note: string;
};

export type BemuRewardsState = {
  points: number;
  lifetimeEarned: number;
  lifetimeRedeemed: number;
  streakDays: number;
  lastStreakDay: string;
  referralCode: string;
  referredBy?: string;
  referrals: number;
  redeemedPromos: string[];
  events: BemuRewardEvent[];
};

const KEY = "blkspace_bemu_rewards_v1";

function dayKey(d = new Date()): string {
  return d.toISOString().slice(0, 10);
}

function uid() {
  return `bb_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function codeFromSeed(seed: string) {
  const clean = seed.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 6) || "BEMU";
  return `BEMU-${clean}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function load(handle: string): BemuRewardsState {
  try {
    const raw = localStorage.getItem(`${KEY}:${handle}`);
    if (raw) return JSON.parse(raw) as BemuRewardsState;
  } catch {}
  return {
    points: 25,
    lifetimeEarned: 25,
    lifetimeRedeemed: 0,
    streakDays: 0,
    lastStreakDay: "",
    referralCode: codeFromSeed(handle),
    referrals: 0,
    redeemedPromos: [],
    events: [{ id: uid(), at: Date.now(), kind: "promo", amount: 25, note: "Welcome to BEMU reward" }],
  };
}

function save(handle: string, state: BemuRewardsState) {
  localStorage.setItem(`${KEY}:${handle}`, JSON.stringify(state));
}

function push(state: BemuRewardsState, event: Omit<BemuRewardEvent, "id" | "at">) {
  state.events.unshift({ id: uid(), at: Date.now(), ...event });
  state.events = state.events.slice(0, 60);
}

export function getBemuRewards(handle: string) {
  return load(handle || "guest");
}

export function earnBemuPoints(
  handle: string,
  kind: BemuRewardEvent["kind"],
  amount: number,
  note: string,
) {
  const s = load(handle);
  const pts = Math.max(0, Math.floor(amount));
  if (!pts) return s;
  s.points += pts;
  s.lifetimeEarned += pts;
  push(s, { kind, amount: pts, note });
  save(handle, s);
  return s;
}

export function claimDailyStreak(handle: string): { state: BemuRewardsState; claimed: boolean; points: number } {
  const s = load(handle);
  const today = dayKey();
  if (s.lastStreakDay === today) return { state: s, claimed: false, points: 0 };
  const yesterday = dayKey(new Date(Date.now() - 86400000));
  s.streakDays = s.lastStreakDay === yesterday ? s.streakDays + 1 : 1;
  s.lastStreakDay = today;
  const bonus = Math.min(50, BLKBUCKS.earn.dailyStreak + Math.max(0, s.streakDays - 1) * 2);
  s.points += bonus;
  s.lifetimeEarned += bonus;
  push(s, { kind: "streak", amount: bonus, note: `Day ${s.streakDays} streak` });
  save(handle, s);
  return { state: s, claimed: true, points: bonus };
}

export function applyReferralCode(handle: string, code: string): { state: BemuRewardsState; applied: boolean; message: string } {
  const s = load(handle);
  const clean = code.trim().toUpperCase();
  if (!clean) return { state: s, applied: false, message: "Enter a referral code." };
  if (s.referredBy) return { state: s, applied: false, message: "Referral already applied." };
  if (clean === s.referralCode) return { state: s, applied: false, message: "You can't use your own code." };
  if (!clean.startsWith("BEMU-")) return { state: s, applied: false, message: "Invalid code." };
  s.referredBy = clean;
  s.points += BLKBUCKS.earn.referral;
  s.lifetimeEarned += BLKBUCKS.earn.referral;
  push(s, { kind: "referral", amount: BLKBUCKS.earn.referral, note: `Referral ${clean}` });
  save(handle, s);
  return { state: s, applied: true, message: `+${BLKBUCKS.earn.referral} BlkBucks applied.` };
}

export function redeemBemuPoints(
  handle: string,
  points: number,
  orderWb: number,
): { state: BemuRewardsState; redeemed: number; discountWb: number; message: string } {
  const s = load(handle);
  const maxDiscount = Math.floor(orderWb * BLKBUCKS.redeem.maxPercentOfOrder);
  const maxPoints = Math.floor(maxDiscount / BLKBUCKS.redeem.pointValueWb);
  const want = Math.max(0, Math.floor(points));
  const redeemed = Math.min(want, s.points, maxPoints);
  const discountWb = Math.floor(redeemed * BLKBUCKS.redeem.pointValueWb);
  if (redeemed <= 0 || discountWb <= 0) {
    return { state: s, redeemed: 0, discountWb: 0, message: "No eligible points discount." };
  }
  s.points -= redeemed;
  s.lifetimeRedeemed += redeemed;
  push(s, { kind: "redeem", amount: -redeemed, note: `Redeemed for ${discountWb} WB off` });
  save(handle, s);
  return { state: s, redeemed, discountWb, message: `-${discountWb} WB from ${redeemed} BB` };
}

export function awardPurchasePoints(handle: string, orderWb: number) {
  const pts = Math.max(0, Math.floor(orderWb * BLKBUCKS.earn.purchasePerWb));
  if (pts <= 0) return getBemuRewards(handle);
  return earnBemuPoints(handle, "purchase", pts, `Purchase reward (${orderWb} WB order)`);
}

export type BemuPromo = {
  id: string;
  title: string;
  description: string;
  code: string;
  kind: "percent" | "flat" | "points";
  value: number;
  minWb?: number;
  endsAt: string;
  tag: string;
};

export const BEMU_PROMOS: BemuPromo[] = [
  { id: "yard10", title: "Yard Welcome", description: "10% off your first BEMU order", code: "YARD10", kind: "percent", value: 10, minWb: 10, endsAt: "2026-12-31", tag: "promo" },
  { id: "blkfriday", title: "Black-Owned Drop", description: "25 WB off orders 100 WB+", code: "BLK25", kind: "flat", value: 25, minWb: 100, endsAt: "2026-12-31", tag: "drop" },
  { id: "service5", title: "Service Boost", description: "Earn 20 bonus BlkBucks on service bookings", code: "SERVICE20", kind: "points", value: 20, minWb: 0, endsAt: "2026-12-31", tag: "services" },
];

export function applyPromo(
  handle: string,
  code: string,
  orderWb: number,
): { ok: boolean; message: string; discountWb: number; bonusPoints: number; state: BemuRewardsState } {
  const s = load(handle);
  const promo = BEMU_PROMOS.find((p) => p.code === code.trim().toUpperCase());
  if (!promo) return { ok: false, message: "Promo not found.", discountWb: 0, bonusPoints: 0, state: s };
  if (s.redeemedPromos.includes(promo.code)) return { ok: false, message: "Promo already used.", discountWb: 0, bonusPoints: 0, state: s };
  if (promo.minWb && orderWb < promo.minWb) return { ok: false, message: `Needs ${promo.minWb} WB minimum.`, discountWb: 0, bonusPoints: 0, state: s };
  let discountWb = 0;
  let bonusPoints = 0;
  if (promo.kind === "percent") discountWb = Math.floor(orderWb * (promo.value / 100));
  if (promo.kind === "flat") discountWb = Math.min(orderWb, promo.value);
  if (promo.kind === "points") bonusPoints = promo.value;
  s.redeemedPromos.push(promo.code);
  if (bonusPoints > 0) {
    s.points += bonusPoints;
    s.lifetimeEarned += bonusPoints;
    push(s, { kind: "promo", amount: bonusPoints, note: `${promo.code} bonus points` });
  } else {
    push(s, { kind: "promo", amount: 0, note: `${promo.code} applied (-${discountWb} WB)` });
  }
  save(handle, s);
  return { ok: true, message: bonusPoints > 0 ? `+${bonusPoints} BB bonus` : `-${discountWb} WB`, discountWb, bonusPoints, state: s };
}
