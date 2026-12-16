// Runs before any test file imports the app (config reads env at import time)
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "warn";
// Reusing a rotated refresh token counts as theft at once (no grace window) so tests are fast and strict
process.env.REFRESH_REUSE_GRACE_SECONDS = "0";
// A throwaway video master key: tests never use the real one
process.env.VIDEO_KEY_MASTER_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256)).toString("base64");
// The worker is driven by the tests (worker.runOnce), never started in the background
process.env.RUN_WORKER = "false";
// Support inbox used by Help Center contact tests when no real SUPPORT_EMAIL is set
process.env.SUPPORT_EMAIL ||= "support@test.edupercept";
