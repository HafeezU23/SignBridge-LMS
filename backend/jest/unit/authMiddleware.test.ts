/**
 * verifyAuth: a real token problem leaves the request signed out (401 with its code), but a database or
 * network failure while checking must be a server error. Found in the Electron check (2026-12-10): a short
 * Atlas outage answered 401 INVALID_TOKEN and the desktop app ended a good session.
 */
import type { NextFunction, Request, Response } from "express";
import { unauthorized } from "../../src/shared/errors/index.js";
import { verifyAuth } from "../../src/shared/http/authMiddleware.js";

const run = async (error: unknown) => {
  const req = { headers: { authorization: "DPoP token" } } as unknown as Request;
  const res = { setHeader: () => undefined } as unknown as Response;
  let passed: unknown = "not called";
  const next = ((err?: unknown) => (passed = err)) as NextFunction;
  await verifyAuth({ authenticateRequest: async () => Promise.reject(error) })(req, res, next);
  return { passed, authError: req.authError };
};

describe("verifyAuth", () => {
  it("keeps a token problem as a signed-out request with its code", async () => {
    const { passed, authError } = await run(unauthorized("Please sign in again.", { code: "SESSION_REVOKED" }));
    expect(passed).toBeUndefined();
    expect(authError).toMatchObject({ code: "SESSION_REVOKED", status: 401 });
  });

  it("passes a database failure on as a server error, not a sign-out", async () => {
    const dbDown = Object.assign(new Error("connection <monitor> closed"), { name: "MongoServerSelectionError" });
    const { passed, authError } = await run(dbDown);
    expect(passed).toBe(dbDown);
    expect(authError).toBeUndefined();
  });
});
