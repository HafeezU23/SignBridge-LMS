import { forbidden } from "../../../../shared/errors/index.js";
import { toUserDto, type UserDto } from "../dto.js";
import { checkPassword, recordGoodPassword } from "./password.service.js";
import { tokenService, type ClientMeta } from "./token.service.js";
import { logEvent } from "./ports.js";

/**
 * Admin website sign-in (any browser). Tokens are bound to the browser's non-extractable
 * WebCrypto key (DPoP), the refresh token is an HttpOnly cookie, the access token lives in memory.
 * Admin sessions are separate from app sessions (own portal, own signing key).
 */
export const makeAdminAuthService = () => {
  const signIn = async (input: { email: string; password: string }, jkt: string, meta: ClientMeta) => {
    const user = await checkPassword(input.email, input.password);
    if (user.role !== "admin") {
      throw forbidden("Students and teachers sign in in the EduPercept app.", { code: "USE_DESKTOP_APP" });
    }
    await recordGoodPassword(user, input.password);
    const tokens = await tokenService.issue({ userId: String(user._id), role: "admin", portal: "admin", jkt, meta });
    logEvent(user._id, "auth.login");
    const { familyId: _f, sessionId: _s, ...pair } = tokens;
    const fresh = user.toObject();
    return { ...pair, user: toUserDto(fresh) as UserDto };
  };

  return Object.freeze({ signIn });
};

export type AdminAuthService = ReturnType<typeof makeAdminAuthService>;
export const adminAuthService = makeAdminAuthService();
