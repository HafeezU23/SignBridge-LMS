"use client";

import { Camera, CheckCircle2, RotateCcw, ShieldCheck, Square, Upload, Video } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Badge, Checkbox, Dialog } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { SignFigure } from "@/components/Video/SignFigure";
import { errorMessage } from "@/lib/api";
import {
  MAX_UPLOAD_DURATION_SEC,
  TRACK_SCALE,
  encodeTrack,
  extractFramesFromVideoFile,
  extractNormalizedFrame,
  loadLandmarkers,
  trackProblem,
  trimAndResample,
  type ShoulderNorm,
} from "@/lib/signCapture";
import type { DecodedSigns } from "@/lib/signs";
import { lessonsService } from "@/services/lessonsService";

type Mode = "camera" | "upload";
type Stage = "loading" | "ready" | "countdown" | "recording" | "processing" | "review";

interface Props {
  open: boolean;
  word: string;
  lessonId: string;
  onClose: () => void;
  onSaved: (word: string) => void;
}

const TARGET_FPS = 20;
const MAX_DURATION_MS = 6000;
const EMPTY_SIGN: DecodedSigns = { items: [], tracks: new Map(), library: "live" };

export default function SignRecorderDialog({ open, word, lessonId, onClose, onSaved }: Props) {
  const [mode, setMode] = useState<Mode>("camera");
  const [stage, setStage] = useState<Stage>("loading");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [countdown, setCountdown] = useState(3);
  const [hasShoulders, setHasShoulders] = useState(false);
  const [hasHands, setHasHands] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadFileName, setUploadFileName] = useState("");
  const [dragging, setDragging] = useState(false);
  const [rawFrames, setRawFrames] = useState<Float32Array[]>([]);
  const [previewTrack, setPreviewTrack] = useState<Float32Array[] | null>(null);
  const [aspect, setAspect] = useState(1.333);
  const [fps, setFps] = useState(TARGET_FPS);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [liveSign, setLiveSign] = useState<DecodedSigns>(EMPTY_SIGN);

  const videoRef = useRef<HTMLVideoElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const normRef = useRef<ShoulderNorm | null>(null);
  const stageRef = useRef<Stage>(stage);
  stageRef.current = stage;
  const capturedRef = useRef<Float32Array[]>([]);
  const recordStartRef = useRef(0);
  const lastCaptureRef = useRef(0);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const cancelProcessing = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const enterReview = useCallback((frames: Float32Array[], clipFps: number, clipAspect: number, infoNotice = "") => {
    setFps(clipFps);
    setAspect(clipAspect);
    setRawFrames(frames);
    setNotice(infoNotice);
    setConsent(false);
    const problem = trackProblem(frames, 0.3);
    if (problem) {
      setError(problem);
      setPreviewTrack(null);
    } else {
      setError("");
      setPreviewTrack(trimAndResample(frames, 32));
    }
    setStage("review");
  }, []);

  const finishCapture = useCallback(() => {
    stopCamera();
    const frames = capturedRef.current;
    const elapsedSec = Math.max(0.5, (performance.now() - recordStartRef.current) / 1000);
    const actualFps = Math.max(8, Math.min(30, Math.round(frames.length / elapsedSec)));
    enterReview(frames, actualFps, aspect);
  }, [aspect, enterReview, stopCamera]);

  const startSession = useCallback(async () => {
    cancelProcessing();
    stopCamera();
    setStage("loading");
    setError("");
    setNotice("");
    setConsent(false);
    setRawFrames([]);
    setPreviewTrack(null);
    setRecordedCount(0);
    setLiveSign(EMPTY_SIGN);
    capturedRef.current = [];
    normRef.current = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera capture is not available in this window. You can switch to \"Upload video clip\" instead.");
      setStage("ready");
      return;
    }

    try {
      const [stream, detectors] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, facingMode: "user" }, audio: false }),
        loadLandmarkers(),
      ]);
      if (!open) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const track = stream.getVideoTracks()[0];
      const settings = track?.getSettings();
      if (settings?.width && settings?.height) setAspect(Number((settings.width / settings.height).toFixed(3)));

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      setStage("ready");

      const loop = () => {
        if (!streamRef.current || !videoRef.current) return;
        const v = videoRef.current;
        if (v.readyState >= 2) {
          const now = performance.now();
          const extracted = extractNormalizedFrame(detectors.pose, detectors.hand, v, now, normRef.current);
          normRef.current = extracted.norm;
          setHasShoulders(extracted.hasShoulders);
          setHasHands(extracted.hasHands);

          if (extracted.frame) {
            setLiveSign({
              items: [{ word, start: 0, end: 1, signId: "live", provider: "teacher", kind: "sign" }],
              tracks: new Map([["live", { frames: [extracted.frame], aspect: v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 1.333 }]]),
              library: "live",
            });
          }

          if (stageRef.current === "recording") {
            if (now - lastCaptureRef.current >= 1000 / TARGET_FPS && extracted.frame) {
              lastCaptureRef.current = now;
              capturedRef.current.push(extracted.frame);
              setRecordedCount(capturedRef.current.length);
            }
            if (now - recordStartRef.current >= MAX_DURATION_MS || capturedRef.current.length >= 240) {
              finishCapture();
              return;
            }
          }
        }
        rafRef.current = window.requestAnimationFrame(loop);
      };
      rafRef.current = window.requestAnimationFrame(loop);
    } catch (e) {
      stopCamera();
      setError(e instanceof Error ? `${e.message} You can also upload a pre-recorded clip.` : "Could not open camera. Allow camera access or upload a pre-recorded clip.");
      setStage("ready");
    }
  }, [cancelProcessing, finishCapture, open, stopCamera, word]);

  const resetUpload = useCallback(() => {
    cancelProcessing();
    stopCamera();
    setError("");
    setNotice("");
    setConsent(false);
    setRawFrames([]);
    setPreviewTrack(null);
    setUploadProgress(0);
    setUploadFileName("");
    setLiveSign(EMPTY_SIGN);
    if (fileInputRef.current) fileInputRef.current.value = "";
    setStage("ready");
  }, [cancelProcessing, stopCamera]);

  const handleVideoFile = useCallback(
    async (file: File) => {
      cancelProcessing();
      stopCamera();
      setError("");
      setNotice("");
      setUploadFileName(file.name);
      setUploadProgress(0);
      setLiveSign(EMPTY_SIGN);
      setStage("processing");

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const result = await extractFramesFromVideoFile(file, {
          targetFps: TARGET_FPS,
          maxDurationSec: MAX_UPLOAD_DURATION_SEC,
          maxFrames: 240,
          signal: controller.signal,
          onProgress: (progress, frame, clipAspect) => {
            setUploadProgress(Math.round(progress * 100));
            if (frame) {
              setLiveSign({
                items: [{ word, start: 0, end: 1, signId: "live", provider: "teacher", kind: "sign" }],
                tracks: new Map([["live", { frames: [frame], aspect: clipAspect }]]),
                library: "live",
              });
            }
          },
        });
        abortRef.current = null;
        const trimNote = result.trimmedToMax ? `Only the first ${MAX_UPLOAD_DURATION_SEC} seconds of the clip were used.` : "";
        enterReview(result.frames, result.fps, result.aspect, trimNote);
      } catch (e) {
        abortRef.current = null;
        if (e instanceof DOMException && e.name === "AbortError") return;
        setError(e instanceof Error ? e.message : "Could not extract sign movement from this video.");
        setStage("ready");
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    },
    [cancelProcessing, enterReview, stopCamera, word]
  );

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (stage === "processing") return;
    const file = e.dataTransfer.files?.[0];
    if (file) void handleVideoFile(file);
  };

  useEffect(() => {
    if (!open) {
      cancelProcessing();
      stopCamera();
      return;
    }
    if (mode === "camera") {
      void startSession();
    } else {
      resetUpload();
    }
    return () => {
      cancelProcessing();
      stopCamera();
    };
  }, [cancelProcessing, mode, open, resetUpload, startSession, stopCamera]);

  useEffect(() => {
    if (stage !== "countdown") return;
    if (countdown <= 0) {
      capturedRef.current = [];
      recordStartRef.current = performance.now();
      lastCaptureRef.current = 0;
      setRecordedCount(0);
      setStage("recording");
      return;
    }
    const timer = window.setTimeout(() => setCountdown((c) => c - 1), 700);
    return () => window.clearTimeout(timer);
  }, [stage, countdown]);

  useEffect(() => {
    if (stage !== "review" || !previewTrack?.length) return;
    const duration = Math.max(0.8, previewTrack.length / Math.max(8, fps));
    const started = performance.now();
    const timer = window.setInterval(() => {
      setPreviewTime(((performance.now() - started) / 1000) % duration);
    }, 40);
    return () => window.clearInterval(timer);
  }, [stage, previewTrack, fps]);

  const previewDecoded: DecodedSigns = useMemo(() => {
    if (!previewTrack?.length) return { items: [], tracks: new Map(), library: "preview" };
    const duration = Math.max(0.8, previewTrack.length / Math.max(8, fps));
    return {
      items: [{ word, start: 0, end: duration, signId: "preview", provider: "teacher", kind: "sign" }],
      tracks: new Map([["preview", { frames: previewTrack, aspect }]]),
      library: "preview",
    };
  }, [previewTrack, fps, word, aspect]);

  async function save() {
    if (!previewTrack || rawFrames.length < 10 || !consent) return;
    setSaving(true);
    setError("");
    try {
      await lessonsService.recordSign({
        word,
        lectureId: lessonId,
        frames: rawFrames.length,
        fps,
        aspect,
        data: encodeTrack(rawFrames, TRACK_SCALE),
        consent: true,
      });
      onSaved(word);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  const busy = stage === "recording" || stage === "countdown" || stage === "processing" || saving;

  return (
    <Dialog open={open} onClose={onClose} title={`Add sign for "${word}"`} wide>
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-lg border border-brand/20 bg-info-soft px-3.5 py-2.5 text-xs text-brand">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Privacy protected:</strong> your video stays on this device and is discarded right after extracting skeleton movement. Students and
            admins only see the animated avatar.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-line bg-panel p-1" role="tablist" aria-label="Sign input method">
          <button
            type="button"
            role="tab"
            aria-selected={mode === "camera"}
            disabled={busy}
            onClick={() => setMode("camera")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
              mode === "camera" ? "bg-white text-ink shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Record with camera
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === "upload"}
            disabled={busy}
            onClick={() => setMode("upload")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-50 ${
              mode === "upload" ? "bg-white text-ink shadow-xs" : "text-muted hover:text-ink"
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" /> Upload video clip
          </button>
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {notice && <Alert tone="info">{notice}</Alert>}

        {stage === "review" ? (
          <div className="space-y-4">
            <div className="mx-auto max-w-md overflow-hidden rounded-xl border border-line bg-[#0f172a] text-white">
              <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2 text-xs text-slate-300">
                <span className="flex items-center gap-1.5 font-medium">
                  <Video className="h-3.5 w-3.5" aria-hidden="true" /> Avatar preview (video discarded)
                </span>
                <span className="font-mono">{rawFrames.length} frames</span>
              </div>
              <div className="aspect-[4/3]">
                <SignFigure signs={previewDecoded} currentTime={previewTime} />
              </div>
            </div>

            {previewTrack && (
              <Checkbox
                label="I agree to save this avatar sign movement for students in my lesson and to help improve the PSL model."
                checked={consent}
                onChange={setConsent}
              />
            )}

            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  if (mode === "camera") void startSession();
                  else resetUpload();
                }}
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> {mode === "camera" ? "Record again" : "Choose another clip"}
              </Button>
              <Button type="button" busy={saving} busyLabel="Saving..." disabled={!previewTrack || !consent} onClick={() => void save()}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Save avatar sign
              </Button>
            </div>
          </div>
        ) : mode === "upload" ? (
          <div className="space-y-4">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleVideoFile(file);
              }}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (stage !== "processing") setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex aspect-[4/3] flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 text-center transition-colors ${
                  dragging ? "border-brand bg-brand-soft" : "border-line bg-panel"
                }`}
              >
                {stage === "processing" ? (
                  <div className="w-full max-w-[240px] space-y-3">
                    <Upload className="mx-auto h-7 w-7 animate-pulse text-brand" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-ink">Converting clip to avatar…</p>
                      <p className="mt-0.5 truncate text-xs text-muted" title={uploadFileName}>
                        {uploadFileName}
                      </p>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-line-soft">
                      <div className="h-full rounded-full bg-brand transition-all duration-150" style={{ width: `${uploadProgress}%` }} />
                    </div>
                    <p className="text-xs font-medium text-muted">{uploadProgress}%</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-brand-soft text-brand">
                      <Upload className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-ink">Drop a video clip here</p>
                      <p className="mt-1 text-xs text-muted">
                        MP4, WebM, or MOV (max 50 MB). First {MAX_UPLOAD_DURATION_SEC}s are extracted locally with shoulders and hands visible.
                      </p>
                    </div>
                    <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                      Choose video file
                    </Button>
                  </div>
                )}
              </div>

              <div className="flex aspect-[4/3] flex-col overflow-hidden rounded-xl border border-line bg-[#0f172a] text-white">
                <div className="border-b border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300">Live avatar conversion</div>
                <div className="min-h-0 flex-1">
                  <SignFigure signs={liveSign} currentTime={0.2} />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2">
              {stage === "processing" ? (
                <Button type="button" variant="outline" onClick={resetUpload}>
                  Cancel conversion
                </Button>
              ) : (
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="relative aspect-[4/3] overflow-hidden rounded-xl border border-line bg-[#0b1220]">
                <video ref={videoRef} muted playsInline className="h-full w-full -scale-x-100 object-cover" />
                {stage === "loading" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-sm text-white">
                    Preparing camera and sign detector...
                  </div>
                )}
                {stage === "countdown" && (
                  <div className="absolute inset-0 flex items-center justify-center bg-black/45 text-5xl font-bold text-white">
                    {countdown}
                  </div>
                )}
                {stage === "recording" && (
                  <div className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full bg-danger px-2.5 py-1 text-xs font-medium text-white">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
                    Recording ({recordedCount} frames)
                  </div>
                )}
              </div>

              <div className="flex aspect-[4/3] flex-col overflow-hidden rounded-xl border border-line bg-[#0f172a] text-white">
                <div className="border-b border-white/10 px-3 py-1.5 text-xs font-medium text-slate-300">Live avatar conversion</div>
                <div className="min-h-0 flex-1">
                  <SignFigure signs={liveSign} currentTime={0.2} />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={hasShoulders ? "green" : "amber"}>{hasShoulders ? "Upper body clear" : "Center your shoulders"}</Badge>
                <Badge tone={hasHands ? "green" : "grey"}>{hasHands ? "Hands visible" : "Show your hands"}</Badge>
              </div>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancel
                </Button>
                {stage === "recording" ? (
                  <Button type="button" onClick={finishCapture}>
                    <Square className="h-4 w-4" aria-hidden="true" /> Stop recording
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={stage !== "ready" || !streamRef.current}
                    onClick={() => {
                      setCountdown(3);
                      setStage("countdown");
                    }}
                  >
                    <Camera className="h-4 w-4" aria-hidden="true" /> Start recording
                  </Button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
