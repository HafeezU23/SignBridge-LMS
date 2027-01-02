import { FRAME_SIZE } from "../../src/modules/signs/internal/constants/signs.js";
import { decodeTrack, encodeTrack, normaliseSignWord, resampledFps, trackProblem, trimAndResample } from "../../src/modules/signs/internal/utils/signTrack.js";

function validFrame(handX = 0.2): number[] {
  const f = new Array<number>(FRAME_SIZE).fill(0);
  // Left hand wrist non-zero
  f[0] = handX;
  f[1] = 0.3;
  // Pose shoulders: L (index 1) at (0.5, 0), R (index 2) at (-0.5, 0) => width 1.0, midpoint (0, 0)
  f[126 + 1 * 3] = 0.5;
  f[126 + 2 * 3] = -0.5;
  return f;
}

describe("signTrack utils", () => {
  it("normalises words consistently", () => {
    expect(normaliseSignWord("  Thank   YOU  ")).toBe("thank you");
  });

  it("encodes and decodes tracks losslessly to 1/1000 precision", () => {
    const frames = [validFrame(0.25), validFrame(0.5)];
    const encoded = encodeTrack(frames);
    const decoded = decodeTrack(encoded, 2);
    expect(decoded).toHaveLength(2);
    expect(decoded[0]![0]).toBeCloseTo(0.25, 3);
    expect(decoded[1]![0]).toBeCloseTo(0.5, 3);
  });

  it("rejects empty or handless tracks and accepts valid normalised tracks", () => {
    const handless = new Array<number>(FRAME_SIZE).fill(0);
    handless[126 + 1 * 3] = 0.5;
    handless[126 + 2 * 3] = -0.5;
    expect(trackProblem([handless])).toMatch(/hands/i);
    expect(trackProblem([validFrame(), validFrame()])).toBeNull();
  });

  it("trims leading/trailing empty frames and resamples to target count", () => {
    const empty = new Array<number>(FRAME_SIZE).fill(0);
    const resampled = trimAndResample([empty, validFrame(0.1), validFrame(0.9), empty], 4);
    expect(resampled).toHaveLength(4);
    expect(resampled![0]![0]).toBeCloseTo(0.1, 3);
    expect(resampled![3]![0]).toBeCloseTo(0.9, 3);
  });

  it("keeps a recording's real length when its frame count changes", () => {
    const empty = new Array<number>(FRAME_SIZE).fill(0);
    const frames = [empty, ...Array.from({ length: 60 }, () => validFrame()), empty];
    expect(32 / resampledFps(frames, 32, 30)).toBeCloseTo(2, 1);
  });
});
