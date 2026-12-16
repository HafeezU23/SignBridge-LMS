import { z } from "zod";
import { openApiManager, type OpenApiPortal } from "./registry.js";

const envelope = (data: z.ZodType) => z.object({ status: z.literal("success"), message: z.string(), data });
const failure = z.object({ status: z.enum(["fail", "error"]), message: z.string(), details: z.object({ code: z.string() }).loose().optional() });

interface ZodDefLike {
  type?: string;
  innerType?: z.ZodType;
  shape?: Record<string, z.ZodType>;
}

const zodDef = (schema: z.ZodType): ZodDefLike | undefined =>
  (schema as { def?: ZodDefLike; _zod?: { def?: ZodDefLike } }).def ?? (schema as { _zod?: { def?: ZodDefLike } })._zod?.def;

/** Unwraps Zod 4 `.catch(...)` wrappers so `@asteasolutions/zod-to-openapi` serializes query/body schemas cleanly. */
function unwrapCatch(schema: z.ZodType): z.ZodType {
  const def = zodDef(schema);
  if (def?.type === "catch" && def.innerType) {
    const inner = unwrapCatch(def.innerType);
    return zodDef(inner)?.type === "optional" ? inner : inner.optional();
  }
  if (def?.type === "optional" && def.innerType) {
    return unwrapCatch(def.innerType).optional();
  }
  if (def?.type === "object" && def.shape) {
    return z.object(Object.fromEntries(Object.entries(def.shape).map(([k, v]) => [k, unwrapCatch(v)])));
  }
  return schema;
}

/**
 * Registers one route in Swagger. `{id}` style path params; `body` / `query` are the same zod schemas
 * the route validates with. Every module route is DPoP-secured unless `secured: false`.
 */
export const docRoute = (
  method: "get" | "post" | "patch" | "delete",
  path: string,
  tag: string,
  summary: string,
  portals: OpenApiPortal[],
  opts: { body?: z.ZodType; query?: z.ZodObject; data?: z.ZodType; secured?: boolean; consumes?: string; produces?: string } = {}
): void => {
  const params = [...path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  const cleanBody = opts.body ? unwrapCatch(opts.body) : undefined;
  const cleanQuery = opts.query ? (unwrapCatch(opts.query) as z.ZodObject) : undefined;
  const requestBody = cleanBody
    ? { content: { [opts.consumes ?? "application/json"]: { schema: cleanBody } } }
    : opts.consumes
      ? { content: { [opts.consumes]: { schema: z.string().openapi({ format: "binary" }) } } }
      : undefined;
  openApiManager.registerRoute(
    {
      method,
      path,
      tags: [tag],
      summary,
      ...(opts.secured === false ? { security: [] } : {}),
      request: {
        ...(params.length ? { params: z.object(Object.fromEntries(params.map((p) => [p, z.string()]))) } : {}),
        ...(cleanQuery ? { query: cleanQuery } : {}),
        ...(requestBody ? { body: requestBody } : {}),
      },
      responses: {
        200: opts.produces
          ? { description: "File", content: { [opts.produces]: { schema: z.string() } } }
          : { description: "Success", content: { "application/json": { schema: envelope(opts.data ?? z.unknown()) } } },
        400: { description: "Invalid request", content: { "application/json": { schema: failure } } },
        401: { description: "Not signed in", content: { "application/json": { schema: failure } } },
        403: { description: "Not allowed", content: { "application/json": { schema: failure } } },
      },
    },
    portals
  );
};
