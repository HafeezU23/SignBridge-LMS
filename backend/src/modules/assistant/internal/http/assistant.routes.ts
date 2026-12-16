import express, { Router, type Request, type Response } from "express";
import { asyncHandler, badRequest, docRoute, requireRole, validateBody } from "../../../../shared/index.js";
import { MAX_AUDIO_BYTES } from "../constants/assistant.js";
import type { AssistantService } from "../services/assistant.service.js";
import { assistantAskSchema, assistantSpeakSchema } from "../validator/assistant.validator.js";

const ok = (res: Response, data: unknown, message = "Done.") => res.status(200).json({ status: "success", message, data });
const actor = (req: Request) => ({ id: req.auth!.userId, role: req.auth!.role as "student" | "teacher" });

/** /api/assistant — voice & chat assistant for signed-in students and teachers. */
export const makeAssistantRoutes = (assistant: AssistantService): Router => {
  const router = Router();
  const appUser = requireRole("student", "teacher");
  router.use(appUser);

  router.post(
    "/ask",
    validateBody(assistantAskSchema),
    asyncHandler(async (req, res) => {
      const reply = await assistant.ask(actor(req), req.body);
      res.setHeader("Cache-Control", "no-store");
      ok(res, reply);
    })
  );

  router.post(
    "/transcribe",
    express.raw({ type: ["audio/webm", "audio/ogg", "audio/wav", "audio/mp4"], limit: MAX_AUDIO_BYTES }),
    asyncHandler(async (req, res) => {
      const audio = req.body;
      if (!Buffer.isBuffer(audio) || audio.length === 0) {
        throw badRequest("Send a short audio clip first.", { code: "VALIDATION_ERROR" });
      }
      if (audio.length > MAX_AUDIO_BYTES) {
        throw badRequest("That recording is too large.", { code: "FILE_TOO_LARGE" });
      }
      const mime = String(req.headers["content-type"] ?? "audio/webm");
      ok(res, await assistant.transcribe(audio, mime));
    })
  );

  router.post(
    "/speak",
    validateBody(assistantSpeakSchema),
    asyncHandler(async (req, res) => {
      const link = await assistant.speak(req.body);
      if (!link) return void res.status(204).end();
      ok(res, link);
    })
  );

  docRoute("post", "/api/assistant/ask", "Assistant", "Ask or command the voice/chat assistant", ["app"], { body: assistantAskSchema });
  docRoute("post", "/api/assistant/transcribe", "Assistant", "Transcribe a short microphone audio clip", ["app"], { consumes: "audio/webm" });
  docRoute("post", "/api/assistant/speak", "Assistant", "Optional natural-voice speech audio URL (204 uses device speech)", ["app"], { body: assistantSpeakSchema });

  return router;
};
