/** IPC names of the native sign-in bridge (`window.epAuth`). */
export const AUTH_CHANNELS = {
  notice: "auth:notice",
  signIn: "auth:sign-in",
  verifyCode: "auth:verify-code",
  resendCode: "auth:resend-code",
  newPassword: "auth:new-password",
  cancel: "auth:cancel",
  forgot: "auth:forgot",
  reset: "auth:reset",
  appInfo: "auth:app-info",
} as const;
