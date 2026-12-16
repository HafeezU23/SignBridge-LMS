/** Server messages are already plain sentences; a few get extra help here. */
export const friendly = (result: { code: string; message: string; retryAfterSec?: number }): string => {
  switch (result.code) {
    case "OFFLINE":
      return "Can't reach EduPercept. Check your internet connection and try again.";
    case "USE_ADMIN_WEBSITE":
      return "This is an admin account. Admins sign in on the EduPercept admin website, not in the app.";
    case "SIGN_IN_EXPIRED":
      return "This sign-in took too long and has expired. Please sign in again.";
    case "DPOP_IAT_INVALID":
      return "Your computer's date or time is wrong. Correct it in Windows settings, then try again.";
    default:
      return result.message;
  }
};
