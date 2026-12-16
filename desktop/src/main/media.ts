/**
 * Lesson video playback (security guide; HunarHubApp `lms/src/main/secureVideo.ts`). The portal's player
 * (hls.js) only ever talks to the private scheme epmedia://, answered HERE in the main process:
 *   epmedia://api/api/lessons/<role>/lessons/<id>/playlist.m3u8 → the API (token + device proof added here);
 *       every part link in the answer becomes epmedia://seg/<link>, the key URI becomes epmedia://api/...;
 *   epmedia://api/api/lessons/<role>/lessons/<id>/key?v=N → the API (16 bytes, never stored);
 *   epmedia://seg/<base64url link> → fetched from R2 (only *.r2.cloudflarestorage.com).
 * So the page never sees a token, R2 needs no CORS rule for the app, and nothing is cached.
 */
import { net, protocol, type Session } from "electron";
import type { AuthClient } from "./authClient";

export const MEDIA_SCHEME = "epmedia";

/** Must run before app "ready": lets hls.js fetch epmedia:// like https (no caching, CORS on). */
export const registerMediaScheme = (): void => {
  protocol.registerSchemesAsPrivileged([{ scheme: MEDIA_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, bypassCSP: false } }]);
};

export const PLAYBACK_PATH = /^\/api\/lessons\/(student|teacher)\/lessons\/[a-f0-9]{24}\/(playlist\.m3u8|key)$/;
const toB64Url = (text: string) => Buffer.from(text, "utf8").toString("base64url");
const fromB64Url = (text: string) => Buffer.from(text, "base64url").toString("utf8");
const isR2 = (link: URL) => link.protocol === "https:" && link.hostname.endsWith(".r2.cloudflarestorage.com");

const answer = (body: BodyInit | null, status: number, type = "text/plain") =>
  new Response(body, { status, headers: { "Content-Type": type, "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });

/** The playlist from the API, with every link pointed back at this scheme. */
export const rewritePlaylist = (text: string): string =>
  text
    .split(/\r?\n/)
    .map((line) => {
      if (line.startsWith("#EXT-X-KEY")) return line.replace(/URI="([^"]+)"/, (_m, uri: string) => `URI="${MEDIA_SCHEME}://api${uri.startsWith("/") ? uri : new URL(uri).pathname + new URL(uri).search}"`);
      if (/^https:\/\//.test(line)) return `${MEDIA_SCHEME}://seg/${toB64Url(line)}`;
      return line;
    })
    .join("\n");

export const handleMediaScheme = (portalSession: Session, auth: () => AuthClient): void => {
  portalSession.protocol.handle(MEDIA_SCHEME, async (request) => {
    const url = new URL(request.url);
    if (request.method !== "GET") return answer("Not allowed", 405);
    if (url.hostname === "api") {
      if (!PLAYBACK_PATH.test(url.pathname)) return answer("Not found", 404);
      const result = await auth().authedRaw(`${url.pathname}${url.search}`);
      if (result.status !== 200 || !result.body) return answer(null, result.status || 503);
      if (url.pathname.endsWith(".m3u8")) return answer(rewritePlaylist(Buffer.from(result.body).toString("utf8")), 200, "application/vnd.apple.mpegurl");
      return answer(result.body, 200, "application/octet-stream");
    }
    if (url.hostname === "seg") {
      let link: URL;
      try {
        link = new URL(fromB64Url(url.pathname.slice(1)));
      } catch {
        return answer("Not found", 404);
      }
      // Only our storage, and never with our API token (presigned links carry their own signature)
      if (!isR2(link)) return answer("Not found", 404);
      try {
        const upstream = await net.fetch(link.toString(), { cache: "no-store" });
        return answer(upstream.body, upstream.status, upstream.headers.get("content-type") ?? "video/mp2t");
      } catch {
        return answer(null, 503);
      }
    }
    return answer("Not found", 404);
  });
};
