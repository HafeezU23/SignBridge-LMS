/**
 * Sign pacing: decides when each sign starts and how long it plays, so the signer moves at a steady,
 * readable speed while staying with the voice.
 *
 * - A sign owns the time from its word until the next word starts, so the silence after a word is used
 *   to finish that word's sign.
 * - It never plays slower than `MAX_STRETCH` x its recorded length: in a longer silence it ends and the
 *   signer rests.
 * - When words come faster than they can be signed, the sign borrows time from the next pauses by running
 *   a little behind the voice (`SOFT_LAG_SEC`, at most `HARD_LAG_SEC`), and any speed-up is shared evenly
 *   by the signs ahead. Helper words ("the", "is") are left out before signs get faster than `FASTEST`.
 */
export interface PaceSlot {
  /** When the word is spoken. */
  start: number;
  /** Comfortable length of the sign (recorded length). */
  natural: number;
  /** A helper word that may be left out when there is no time for it. */
  optional?: boolean;
}

export interface PacedSlot {
  index: number;
  start: number;
  end: number;
}

export const MAX_STRETCH = 1.35;
/** Shortest comfortable share of the recorded length (about 1.5x speed). */
export const FASTEST = 0.65;
export const SOFT_LAG_SEC = 0.8;
export const HARD_LAG_SEC = 2;
const LOOK_AHEAD = 12;
const MIN_ITEM_SEC = 0.1;

const MIN_NATURAL_SEC = 0.8;
const MAX_NATURAL_SEC = 2.2;
const DEFAULT_NATURAL_SEC = 1.4;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Recorded length of a sign, kept inside a sensible range (some clips have long still parts or a wrong fps). */
export function naturalSeconds(frames?: number | null, fps?: number | null): number {
  if (!frames || !fps || frames < 2) return DEFAULT_NATURAL_SEC;
  return Math.min(MAX_NATURAL_SEC, Math.max(MIN_NATURAL_SEC, frames / fps));
}

export function paceSlots(slots: PaceSlot[]): PacedSlot[] {
  const out: PacedSlot[] = [];
  const dropped = new Set<number>();
  let cursor = 0;

  const nextKept = (from: number) => {
    let j = from + 1;
    while (j < slots.length && dropped.has(j)) j++;
    return j;
  };

  /** Largest even share of the natural length that keeps every upcoming sign within `lag` of its word. */
  const shareFor = (i: number, start: number, lag: number) => {
    let share = 1;
    let sum = 0;
    for (let j = i, seen = 0; j < slots.length && seen < LOOK_AHEAD; seen++) {
      sum += slots[j]!.natural;
      const next = nextKept(j);
      if (next < slots.length) share = Math.min(share, (slots[next]!.start + lag - start) / sum);
      j = next;
    }
    return share;
  };

  /** The first helper word ahead, or -1. */
  const optionalAhead = (i: number) => {
    for (let j = i, seen = 0; j < slots.length && seen < LOOK_AHEAD; j = nextKept(j), seen++) if (slots[j]!.optional) return j;
    return -1;
  };

  for (let i = 0; i < slots.length; i++) {
    if (dropped.has(i)) continue;
    const slot = slots[i]!;
    const start = round2(Math.max(slot.start, cursor));

    let share = shareFor(i, start, SOFT_LAG_SEC);
    while (share < FASTEST) {
      const skip = optionalAhead(i);
      if (skip < 0) break;
      dropped.add(skip);
      if (skip === i) break;
      share = shareFor(i, start, SOFT_LAG_SEC);
    }
    if (dropped.has(i)) continue;
    if (share < FASTEST) share = Math.min(FASTEST, shareFor(i, start, HARD_LAG_SEC));

    const next = nextKept(i);
    const room = next < slots.length ? slots[next]!.start - start : Infinity;
    const length = Math.max(MIN_ITEM_SEC, slot.natural * share, Math.min(room, slot.natural * MAX_STRETCH));
    const end = round2(start + length);
    out.push({ index: i, start, end });
    cursor = end;
  }
  return out;
}
