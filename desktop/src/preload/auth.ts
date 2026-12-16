/** Bridge for the NATIVE sign-in screens only. Secrets (ticket, PKCE, codes, tokens) stay in the main process. */
import { contextBridge, ipcRenderer } from "electron";
import { AUTH_CHANNELS } from "../shared/authChannels";
import type { AuthBridge } from "../shared/bridge";

const bridge: AuthBridge = {
  notice: () => ipcRenderer.invoke(AUTH_CHANNELS.notice),
  signIn: (input) => ipcRenderer.invoke(AUTH_CHANNELS.signIn, input),
  verifyCode: (code) => ipcRenderer.invoke(AUTH_CHANNELS.verifyCode, code),
  resendCode: () => ipcRenderer.invoke(AUTH_CHANNELS.resendCode),
  newPassword: (password) => ipcRenderer.invoke(AUTH_CHANNELS.newPassword, password),
  cancel: () => ipcRenderer.invoke(AUTH_CHANNELS.cancel),
  forgotPassword: (email) => ipcRenderer.invoke(AUTH_CHANNELS.forgot, email),
  resetPassword: (input) => ipcRenderer.invoke(AUTH_CHANNELS.reset, input),
  appInfo: () => ipcRenderer.invoke(AUTH_CHANNELS.appInfo),
};

contextBridge.exposeInMainWorld("epAuth", bridge);
