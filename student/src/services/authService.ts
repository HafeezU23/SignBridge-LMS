import { ENDPOINTS } from "@/api/endpoints";
import { api, desktopBridge } from "@/lib/api";
import type { SessionUser } from "@/types";

const { auth } = ENDPOINTS;

export const authService = {
  /** Fresh from the server (the app's copy may be older). */
  me: async () => (await api<{ user: SessionUser }>(auth.me)).user,

  changePassword: (currentPassword: string, newPassword: string) =>
    api<null>(auth.changePassword, { method: "POST", body: { currentPassword, newPassword } }),

  /** The app ends the session and shows its own sign-in screen. */
  signOut: async () => {
    await desktopBridge()?.signOut();
  },
};
