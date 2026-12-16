/**
 * ffmpeg for the worker (copy of HunarHubApp `pipeline/ffmpeg.ts`, encode part). ffmpeg-static ships
 * the binary with npm, so nothing has to be installed on Windows or on the host.
 */
import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";

const binary = (): string => {
  const path = ffmpegStatic as unknown as string | null;
  if (!path) throw new Error("ffmpeg is not available for this platform (ffmpeg-static).");
  return path;
};

/** Runs ffmpeg; resolves with its stderr (where it prints the media information). */
const runFfmpeg = (args: string[], onTime?: (sec: number) => void): Promise<string> =>
  new Promise((resolve, reject) => {
    const child = spawn(binary(), ["-hide_banner", "-nostdin", ...args], { windowsHide: true });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      const time = onTime && /time=(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text);
      if (time) onTime(Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]));
      stderr += text;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });
    child.on("error", reject);
    child.on("close", (code) => (code === 0 ? resolve(stderr) : reject(new Error(`ffmpeg exited with ${code}: ${stderr.slice(-400)}`))));
  });

export class DamagedVideoError extends Error {
  constructor() {
    super("The video file is damaged or incomplete, so it cannot be played. Delete this lesson and add the video again.");
  }
}

export class NoAudioError extends Error {
  constructor() {
    super("This video has no sound track, so captions cannot be made from it.");
  }
}

export const CHUNK_SECONDS = 600;
export const CHUNK_OVERLAP_SECONDS = 1;

/** Start times of overlapping 10-minute audio chunks, e.g. 1500 s -> [0, 599, 1198]. */
export const chunkStarts = (durationSec: number): number[] => {
  const starts: number[] = [];
  for (let start = 0; start < durationSec; start += CHUNK_SECONDS - CHUNK_OVERLAP_SECONDS) starts.push(start);
  return starts.length ? starts : [0];
};

/** Duration in seconds from ffmpeg's stderr `Duration: HH:MM:SS.xx` line. */
export const probeDuration = async (inputPath: string): Promise<number> => {
  const output = await runFfmpeg(["-i", inputPath, "-f", "null", "-t", "0", "-"]).catch((error: Error) => error.message);
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  return match ? Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) : 0;
};

/** Video or playlist -> mono 16 kHz mp3 for speech-to-text. */
export const extractAudio = async (inputPath: string, outputPath: string, inputArgs: string[] = []): Promise<void> => {
  try {
    await runFfmpeg(["-y", ...inputArgs, "-i", inputPath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "64k", "-f", "mp3", outputPath]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/does not contain any stream|Output file .* does not contain/i.test(message)) throw new NoAudioError();
    if (/Invalid data found|moov atom not found|could not find codec/i.test(message)) throw new DamagedVideoError();
    throw error;
  }
};

export const cutAudio = async (inputPath: string, outputPath: string, startSec: number, lengthSec: number): Promise<void> => {
  await runFfmpeg(["-y", "-ss", String(startSec), "-t", String(lengthSec), "-i", inputPath, "-c", "copy", outputPath]);
};

export interface VideoInfo {
  durationSec: number;
  videoCodec: string | null;
  pixelFormat: string | null;
  height: number;
  audioCodec: string | null;
}

/** What is inside the file, read from ffmpeg's stream lines. */
export const inspectVideo = async (inputPath: string): Promise<VideoInfo> => {
  const output = await runFfmpeg(["-i", inputPath, "-f", "null", "-t", "0", "-"]).catch((error: Error) => error.message);
  if (/Invalid data found|moov atom not found/i.test(output)) throw new DamagedVideoError();
  const duration = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  const video = /Stream #\d+:\d+[^:]*: Video: (\w+)[^\n]*/.exec(output);
  const audio = /Stream #\d+:\d+[^:]*: Audio: (\w+)/.exec(output);
  if (!video) throw new DamagedVideoError();
  const size = /, (\d{2,5})x(\d{2,5})/.exec(video[0]);
  const pixel = /\b(yuv\w+|nv12|rgb\w*|gray\w*)\b/.exec(video[0]);
  return {
    durationSec: duration ? Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3]) : 0,
    videoCodec: video[1] ?? null,
    pixelFormat: pixel?.[1] ?? null,
    height: size ? Number(size[2]) : 0,
    audioCodec: audio?.[1] ?? null,
  };
};

/**
 * Most phone and laptop recordings are already H.264 + AAC: those are only cut and encrypted
 * (`-c copy`, seconds of work). Anything else, or taller than 1080p, is re-encoded.
 */
export const encodePlan = (info: VideoInfo): { copyVideo: boolean; copyAudio: boolean; scale: boolean } => ({
  copyVideo: info.videoCodec === "h264" && (info.pixelFormat === null || info.pixelFormat === "yuv420p" || info.pixelFormat === "yuvj420p") && info.height > 0 && info.height <= 1080,
  copyAudio: info.audioCodec === "aac",
  scale: info.height > 1080,
});

/**
 * Original → AES-128 HLS (index.m3u8 + seg_000.ts...) in `outDir`. `keyInfoPath` is ffmpeg's key
 * info file (URI line, key file path, IV). If copying fails (odd timestamps), it re-encodes once.
 */
export const encodeEncryptedHls = async (inputPath: string, outDir: string, keyInfoPath: string, info: VideoInfo, onPercent?: (percent: number) => void): Promise<{ copied: boolean }> => {
  const run = (plan: ReturnType<typeof encodePlan>) =>
    runFfmpeg(
      [
        "-y", "-i", inputPath,
        "-map", "0:v:0", "-map", "0:a:0?",
        ...(plan.copyVideo ? ["-c:v", "copy"] : ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", ...(plan.scale ? ["-vf", "scale=-2:1080"] : [])]),
        ...(plan.copyAudio ? ["-c:a", "copy"] : ["-c:a", "aac", "-b:a", "128k", "-ac", "2"]),
        "-f", "hls", "-hls_time", "6", "-hls_playlist_type", "vod",
        "-hls_key_info_file", keyInfoPath,
        "-hls_segment_filename", `${outDir}/seg_%03d.ts`,
        `${outDir}/index.m3u8`,
      ],
      (sec) => info.durationSec && onPercent?.(Math.min(100, (sec / info.durationSec) * 100))
    );
  const plan = encodePlan(info);
  try {
    await run(plan);
    return { copied: plan.copyVideo };
  } catch (error) {
    if (/Invalid data found|moov atom not found/i.test(String((error as Error)?.message))) throw new DamagedVideoError();
    if (!plan.copyVideo && !plan.copyAudio) throw error;
    await run({ copyVideo: false, copyAudio: false, scale: plan.scale });
    return { copied: false };
  }
};

/** Total length of an HLS playlist (sum of #EXTINF), to check the result before the original goes. */
export const playlistSeconds = (playlist: string): number => {
  let total = 0;
  for (const match of playlist.matchAll(/#EXTINF:([\d.]+)/g)) total += Number(match[1]);
  return total;
};

/** Makes a small test video (tests and checks only): `seconds` of colour bars with a tone. */
export const makeTestVideo = (outPath: string, seconds = 4): Promise<string> =>
  runFfmpeg(["-y", "-f", "lavfi", "-i", `testsrc=size=320x240:rate=25:duration=${seconds}`, "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", outPath]);
