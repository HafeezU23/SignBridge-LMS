/**
 * The native sign-in screens (shipped inside the app, never on the web):
 *   sign in ─► (new computer) email code ─► (default password) set your own ─► portal opens
 *   forgot password ─► code + new password ─► sign in
 * The main process opens the portal window itself when the sign-in is done; this window then closes.
 */
import { useEffect, useState } from "react";
import type { StartNotice } from "../../shared/bridge";
import { ForgotPassword } from "./screens/ForgotPassword";
import { NewPassword } from "./screens/NewPassword";
import { SignIn } from "./screens/SignIn";
import { VerifyDevice } from "./screens/VerifyDevice";

type Screen =
  | { name: "sign-in"; email?: string; notice?: string }
  | { name: "device-code"; email: string; sentTo: string }
  | { name: "new-password"; email: string }
  | { name: "forgot"; email: string }
  | { name: "opening" };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: "sign-in" });
  const [startNotice, setStartNotice] = useState<StartNotice>(null);

  useEffect(() => {
    void window.epAuth.notice().then(setStartNotice);
  }, []);

  const back = (email: string, notice?: string) => {
    void window.epAuth.cancel();
    setScreen({ name: "sign-in", email, notice });
  };

  const onStep = (email: string) => (step: { next: "device_code"; sentTo: string } | { next: "set_password" } | { next: "done" }) => {
    if (step.next === "device_code") setScreen({ name: "device-code", email, sentTo: step.sentTo });
    else if (step.next === "set_password") setScreen({ name: "new-password", email });
    else setScreen({ name: "opening" });
  };

  switch (screen.name) {
    case "device-code":
      return <VerifyDevice sentTo={screen.sentTo} onStep={onStep(screen.email)} onBack={() => back(screen.email)} />;
    case "new-password":
      return <NewPassword onStep={onStep(screen.email)} onBack={() => back(screen.email)} />;
    case "forgot":
      return <ForgotPassword initialEmail={screen.email} onDone={(email, notice) => back(email, notice)} onBack={(email) => back(email)} />;
    case "opening":
      return (
        <div className="flex h-full items-center justify-center bg-panel" role="status">
          <p className="flex items-center gap-3 text-sm text-muted">
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />
            Opening EduPercept...
          </p>
        </div>
      );
    default:
      return (
        <SignIn
          initialEmail={screen.email}
          notice={screen.notice ?? startNotice?.message}
          noticeTone={!screen.notice && startNotice?.kind === "signed_out_elsewhere" ? "info" : "success"}
          onStep={(email, step) => onStep(email)(step)}
          onForgot={(email) => setScreen({ name: "forgot", email })}
        />
      );
  }
}
