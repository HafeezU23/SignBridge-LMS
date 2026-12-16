import { safeEqual, sha256Base64Url } from "../../../../shared/utils/index.js";

/** PKCE S256 (RFC 7636): the app proves it is the same one that started the sign-in. */
export const pkceMatches = (codeVerifier: string, codeChallenge: string): boolean =>
  safeEqual(sha256Base64Url(codeVerifier), codeChallenge);
