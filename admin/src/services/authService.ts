import { ENDPOINTS } from "@/api/endpoints";
import { api, apiResponse, setAccessToken } from "@/lib/api";
import type { AdminUser } from "@/types";

export const authService = {
  signIn: async (email: string, password: string) => {
    const data = await api<{ accessToken: string; user: AdminUser }>(ENDPOINTS.auth.signIn, { method: "POST", body: { email, password }, refresh: false });
    setAccessToken(data.accessToken);
    return data.user;
  },
  me: async () => (await api<{ user: AdminUser }>(ENDPOINTS.auth.me)).user,
  signOut: async () => {
    await api(ENDPOINTS.auth.signOut, { method: "POST", body: {} }).catch(() => undefined);
    setAccessToken(null);
  },
  forgot: (email: string) => apiResponse(ENDPOINTS.auth.forgot, { method: "POST", body: { email }, refresh: false }),
  reset: (email: string, code: string, newPassword: string) =>
    apiResponse(ENDPOINTS.auth.reset, { method: "POST", body: { email, code, newPassword }, refresh: false }),
  changePassword: (currentPassword: string, newPassword: string) =>
    apiResponse(ENDPOINTS.auth.change, { method: "POST", body: { currentPassword, newPassword } }),
};
