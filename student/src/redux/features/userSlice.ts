import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { PORTAL_ROLE } from "@/config/site";
import { desktopBridge } from "@/lib/api";
import { authService } from "@/services/authService";
import type { SessionUser } from "@/types";

interface UserState {
  user: SessionUser | null;
  /** "loading" until the first check; "browser" = opened outside the desktop app; "wrong_role" = account for the other portal. */
  status: "loading" | "ready" | "browser" | "wrong_role" | "error";
  error: string;
}

const initialState: UserState = { user: null, status: "loading", error: "" };

/** Reads the signed-in person through the app; refuses a browser and the other role. */
export const restoreSession = createAsyncThunk<{ user: SessionUser | null; status: UserState["status"] }>("user/restoreSession", async () => {
  if (!desktopBridge()) return { user: null, status: "browser" };
  const user = await authService.me();
  return { user, status: user.role === PORTAL_ROLE ? "ready" : "wrong_role" };
});

const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {},
  extraReducers: (builder) => {
    builder
      .addCase(restoreSession.fulfilled, (state, { payload }) => {
        state.user = payload.user;
        state.status = payload.status;
        state.error = "";
      })
      .addCase(restoreSession.rejected, (state, { error }) => {
        state.status = "error";
        state.error = error.message ?? "Could not load your account.";
      });
  },
});

export default userSlice.reducer;
