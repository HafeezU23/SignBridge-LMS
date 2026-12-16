import { createAsyncThunk, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import { ApiError, ensureSession } from "@/lib/api";
import { authService } from "@/services/authService";
import type { AdminUser } from "@/types";

interface UserState {
  user: AdminUser | null;
  /** The first check (silent refresh + /me) has finished. */
  sessionChecked: boolean;
  checking: boolean;
  error: string;
}

const initialState: UserState = { user: null, sessionChecked: false, checking: false, error: "" };

/** Page load: the access token is gone (memory only), so api() refreshes from the cookie, then /me. */
export const restoreSession = createAsyncThunk(
  "user/restore",
  async () => {
  // No refresh cookie (signed out): no need to ask the server who this is
  if (!(await ensureSession())) return null;
  try {
    return await authService.me();
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
  },
  // One check at a time (React runs effects twice in development)
  { condition: (_, { getState }) => !(getState() as { user: UserState }).user.checking }
);

const userSlice = createSlice({
  name: "user",
  initialState,
  reducers: {
    signedIn: (state, action: PayloadAction<AdminUser>) => {
      state.user = action.payload;
      state.sessionChecked = true;
    },
    signedOut: (state) => {
      state.user = null;
      state.sessionChecked = true;
    },
  },
  extraReducers: (b) => {
    b.addCase(restoreSession.pending, (state) => {
      state.checking = true;
    });
    b.addCase(restoreSession.fulfilled, (state, action) => {
      state.checking = false;
      state.user = action.payload;
      state.sessionChecked = true;
      state.error = "";
    });
    b.addCase(restoreSession.rejected, (state, action) => {
      state.checking = false;
      state.user = null;
      state.sessionChecked = true;
      state.error = action.error.message ?? "The server did not answer.";
    });
  },
});

export const { signedIn, signedOut } = userSlice.actions;
export default userSlice.reducer;
