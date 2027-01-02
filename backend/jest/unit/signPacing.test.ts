import { FASTEST, HARD_LAG_SEC, MAX_STRETCH, naturalSeconds, paceSlots, type PaceSlot } from "../../src/modules/signs/internal/utils/pacing.js";
import { buildDynamicTimeline } from "../../src/modules/signs/internal/services/timeline.service.js";

const len = (p: { start: number; end: number }) => p.end - p.start;

describe("sign pacing", () => {
  it("uses the silence after a word to finish that word's sign", () => {
    const out = paceSlots([{ start: 0, natural: 1.2 }, { start: 1.4, natural: 1.2 }, { start: 2.5, natural: 1.2 }]);
    expect(out[0]).toEqual({ index: 0, start: 0, end: 1.4 });
    expect(out[1]!.start).toBe(1.4);
  });

  it("never plays in slow motion across a long silence", () => {
    const [first] = paceSlots([{ start: 0, natural: 1 }, { start: 8, natural: 1 }]);
    expect(len(first!)).toBeCloseTo(MAX_STRETCH, 2);
  });

  it("borrows time from a later pause instead of rushing a sign", () => {
    const out = paceSlots([{ start: 0, natural: 1 }, { start: 0.5, natural: 1 }, { start: 3, natural: 1 }]);
    expect(len(out[0]!)).toBeCloseTo(1, 2);
    expect(out[1]!.start).toBeCloseTo(1, 2);
    expect(out[2]!.start).toBe(3);
  });

  it("leaves out helper words before signing too fast", () => {
    const slots: PaceSlot[] = Array.from({ length: 20 }, (_, i) => ({ start: i * 0.5, natural: 1.1, optional: i % 2 === 1 }));
    const out = paceSlots(slots);
    expect(out.every((p) => !slots[p.index]!.optional || len(p) >= 1.1 * FASTEST - 0.02)).toBe(true);
    for (const p of out) expect(len(p)).toBeGreaterThanOrEqual(1.1 * FASTEST - 0.02);
  });

  it("shares an unavoidable speed-up evenly, in order, and stays near the voice", () => {
    const slots = Array.from({ length: 40 }, (_, i) => ({ start: i * 0.5, natural: 1.2 }));
    const out = paceSlots(slots);
    expect(out).toHaveLength(40);
    out.forEach((p, i) => {
      if (i) expect(p.start).toBeGreaterThanOrEqual(out[i - 1]!.end);
      expect(p.start - slots[p.index]!.start).toBeLessThanOrEqual(HARD_LAG_SEC + 0.05);
      if (i) expect(len(p) / len(out[i - 1]!)).toBeGreaterThan(0.75);
    });
  });

  it("keeps recorded lengths in a sensible range", () => {
    expect(naturalSeconds(32, 20)).toBeCloseTo(1.6);
    expect(naturalSeconds(300, 20)).toBe(2.2);
    expect(naturalSeconds(5, 60)).toBe(0.8);
    expect(naturalSeconds(undefined, undefined)).toBe(1.4);
  });

  it("spells a word letter by letter at an even pace, or shows text when there is no time to read it", () => {
    const vocab = new Map(["c", "a", "t"].map((c) => [`letter ${c}`, { signId: c, provider: "library", natural: 1 }]));
    const word = (start: number, end: number) => ({ kind: "unmatched" as const, word: "cat", start, end });
    const spelled = buildDynamicTimeline([word(0, 0.6), { ...word(0.65, 1), word: "123" }], vocab);
    expect(spelled.map((i) => i.signId)).toEqual(["c", "a", "t", null]);
    for (const i of spelled.slice(0, 3)) expect(i.end - i.start).toBeGreaterThanOrEqual(0.3);
    expect(buildDynamicTimeline([word(0, 0.3), word(0.35, 1)], vocab)[0]!.signId).toBeNull();
  });
});
