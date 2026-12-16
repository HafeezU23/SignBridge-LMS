"use client";

import { Camera, CheckCircle2, RotateCcw, ShieldCheck, Square, Video } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge, Checkbox, Dialog } from "@/components/common/kit";
import { Alert, Button } from "@/components/common/ui";
import { SignFigure } from "@/components/Video/SignFigure";
import { errorMessage } from "@/lib/api";
import {
  TRACK_SCALE,
  encodeTrack,
  extractNormalizedFrame,
  loadLandmarkers,
  trackProblem,
  trimAndResample,
  type ShoulderNorm,
} from "@/lib/signCapture";
import type { DecodedSigns } from "@/lib/signs";
import { lessonsService } from "@/services/lessonsService";

type Stage = "loading" | "ready" | "countdown" | "recording" | "review";

interface Props {
  open: boolean;
  word: string;
  lessonId: string;
  onClose: () => void;
  onSaved: (word: string) => void;
}

const TARGET_FPS = 20;
const MAX_DURATION_MS = 6000;

export default function SignRecorderDialog({ open, word, lessonId, onClose, onSaved }: Props) {
  const [stage, setStage] = useState<Stage>("loading");
  const [error, setError] = useState("");
  const [countdown, setCountdown] = useState(3);
  const [hasShoulders, setHasShoulders] = useState(false);
  const [hasHands, setHasHands] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const [rawFrames, setRawFrames] = useState<Float32Array[]>([]);
  const [previewTrack, setPreviewTrack] = useState<Float32Array[] | null>(null);
  const [aspect, setAspect] = useState(1.333);
  const [fps, setFps] = useState(TARGET_FPS);
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewTime, setPreviewTime] = useState(0);
  const [liveSign, setLiveSign] = useState<DecodedSigns>({ items: [], tracks: new Map(), library: "live" });

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const normRef = useRef<ShoulderNorm | null>(null);
  const stageRef = useRef<Stage>(stage);
  stageRef.current = stage;
  const capturedRef = useRef<Float32Array[]>([]);
  const recordStartRef = useRef(0);
  const lastCaptureRef = useRef(0);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const finishCapture = useCallback(() => {
    stopCamera();
    const frames = capturedRef.current;
    const elapsedSec = Math.max(0.5, (performance.now() - recordStartRef.current) / 1000);
    const actualFps = Math.max(8, Math.min(30, Math.round(frames.length / elapsedSec)));
    setFps(actualFps);
    setRawFrames(frames);
    const problem = trackProblem(frames, 0.3);
    if (problem) {
      setError(problem);
      setPreviewTrack(null);
    } else {
      setError("");
      setPreviewTrack(trimAndResample(frames, 32));
    }
    setStage("review");
  }, [stopCamera]);

  const startSession = useCallback(async () => {
    stopCamera();
    setStage("loading");
    setError("");
    setConsent(false);
    setRawFrames([]);
    setPreviewTrack(null);
    setRecordedCount(0);
    capturedRef.current = [];
    normRef.current = null;

    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera capture is not available in this window.");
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

      let rafId = 0;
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
        rafId = window.requestAnimationFrame(loop);
      };
      rafId = window.requestAnimationFrame(loop);
      return () => window.cancelAnimationFrame(rafId);
    } catch (e) {
      stopCamera();
      setError(e instanceof Error ? e.message : "Could not open camera. Allow camera access and try again.");
      setStage("ready");
    }
  }, [finishCapture, open, stopCamera, word]);

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }
    let cleanup: (() => void) | undefined;
    void startSession().then((c) => {
      cleanup = c;
    });
    return () => {
      cleanup?.();
      stopCamera();
    };
  }, [open, startSession, stopCamera]);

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

  return (
    <Dialog open={open} onClose={onClose} title={`Record sign for "${word}"`} wide>
      <div className="space-y-4">
        <div className="flex items-start gap-2.5 rounded-lg border border-brand/20 bg-info-soft px-3.5 py-2.5 text-xs text-brand">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>
            <strong>Privacy protected:</strong> your camera video stays on this device and is deleted right after capture. Students and admins only see
            the animated avatar skeleton.
          </p>
        </div>

        {error && <Alert tone="error">{error}</Alert>}

        {stage !== "review" ? (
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
        ) : (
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
              <Button type="button" variant="outline" onClick={() => void startSession()}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" /> Record again
              </Button>
              <Button type="button" busy={saving} busyLabel="Saving..." disabled={!previewTrack || !consent} onClick={() => void save()}>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Save avatar sign
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
}
