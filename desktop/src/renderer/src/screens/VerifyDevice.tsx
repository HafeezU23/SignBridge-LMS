/** New computer: confirm with the 6-digit code sent by email. Doing so signs out the other computer. */
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SignInStep } from "../../../shared/bridge";
import { AuthLayout } from "../components/AuthLayout";
import { Alert, Button, CodeInput } from "../components/ui";
import { friendly } from "../lib/messages";
import { codeProblem } from "../lib/validation";

const RESEND_WAIT_SEC = 60;

export function VerifyDevice({ sentTo, onStep, onBack }: { sentTo: string; onStep: (step: SignInStep) => void; onBack: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string>();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_WAIT_SEC);
  const [address, setAddress] = useState(sentTo);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const problem = codeProblem(code);
    setError(problem);
    setMessage(null);
    if (problem) return;
    setBusy(true);
    const result = await window.epAuth.verifyCode(code);
    setBusy(false);
    if (!result.ok) {
      setCode("");
      return setMessage({ tone: "error", text: friendly(result) });
    }
    onStep(result.data);
  }

  async function resend() {
    setMessage(null);
    const result = await window.epAuth.resendCode();
    if (!result.ok) return setMessage({ tone: "error", text: friendly(result) });
    setAddress(result.data.sentTo);
    setWait(RESEND_WAIT_SEC);
    setMessage({ tone: "success", text: `A new code was sent to ${result.data.sentTo}.` });
  }

  return (
    <AuthLayout back={{ label: "Back to sign in", onClick: onBack }}>
      <form onSubmit={submit} noValidate className="space-y-5">
        <div>
          <h1 ref={heading} tabIndex={-1} className="text-[22px] font-semibold text-ink outline-none">
            Confirm this computer
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            We sent a 6-digit code to <span className="font-semibold text-ink">{address}</span>. It works for 10 minutes.
          </p>
        </div>
        <Alert tone="info">
          Your account can be signed in on one computer at a time. If it is signed in on another computer, that computer will be signed out.
        </Alert>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <CodeInput value={code} onChange={setCode} error={error} />
        <Button type="submit" busy={busy} busyLabel="Checking...">
          Confirm
        </Button>
        <p className="text-center text-[13px] text-muted">
          Didn't get it? Check your spam folder.{" "}
          {wait > 0 ? (
            <span>You can ask for a new code in {wait} s.</span>
          ) : (
            <button type="button" onClick={resend} className="font-semibold text-brand hover:underline">
              Send a new code
            </button>
          )}
        </p>
      </form>
    </AuthLayout>
  );
}
