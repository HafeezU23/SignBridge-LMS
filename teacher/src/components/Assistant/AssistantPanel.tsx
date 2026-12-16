"use client";

import { Keyboard, MessageCircle, Mic, Send, Square, Volume2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { errorMessage } from "@/lib/api";
import { MicrophoneError, listen, speak, stopSpeaking } from "@/lib/speech";
import { portalService } from "@/services/portalService";
import type { AssistantAction, AssistantContext, AssistantPlace } from "@/types/teacher";

export type AssistantMode = "voice" | "chat";
type Status = "idle" | "listening" | "hearing" | "thinking" | "speaking";

interface Message {
  id: number;
  from: "you" | "assistant";
  text: string;
}

const STATUS_TEXT: Record<Status, string> = {
  idle: "Press the microphone or Ctrl+Space to talk.",
  listening: "Listening... speak now.",
  hearing: "Hearing you...",
  thinking: "Thinking...",
  speaking: "Speaking... press the microphone to interrupt.",
};

const SUGGESTIONS = ["My courses", "Any pending work?", "Upcoming calendar events", "Help"];
const isYes = (t: string) => /\b(yes|yeah|yep|sure|ok|okay|confirm|haan|han|ji)\b/i.test(t);
const isNo = (t: string) => /\b(no|nope|cancel|nahi|nahin|don't|do not)\b/i.test(t);
const isStop = (t: string) => /^(stop|close|exit|bye|goodbye|that's all|that is all|nothing|bas|band karo)\b/i.test(t.trim());
const startsSound = (action: AssistantAction | null) =>
  action?.type === "media" ? ["play", "restart"].includes(action.command) : action?.type === "play_lecture";

export default function AssistantPanel({
  userName,
  mode,
  talkRequest,
  getPlace,
  getContext,
  onAction,
  onSignOut,
  onModeChange,
  onClose,
}: {
  userName: string;
  mode: AssistantMode;
  talkRequest: number;
  getPlace: () => AssistantPlace;
  getContext: () => AssistantContext;
  onAction: (action: AssistantAction) => void;
  onSignOut: () => void;
  onModeChange: (mode: AssistantMode) => void;
  onClose: () => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const [status, setStatus] = useState<Status>("idle");
  const [draft, setDraft] = useState("");
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  const running = useRef(false);
  const session = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const greeted = useRef(false);
  const nextId = useRef(1);
  const confirmRef = useRef(false);
  const modeRef = useRef(mode);
  const list = useRef<HTMLOListElement>(null);
  const input = useRef<HTMLInputElement>(null);
  modeRef.current = mode;
  confirmRef.current = confirmSignOut;

  const add = useCallback((from: Message["from"], text: string) => {
    setMessages((m) => [...m, { id: nextId.current++, from, text }]);
  }, []);

  useEffect(() => {
    list.current?.lastElementChild?.scrollIntoView({ block: "end" });
  }, [messages]);

  const reply = useCallback(
    async (text: string, spoken = modeRef.current === "voice") => {
      add("assistant", text);
      if (!spoken) return;
      setStatus("speaking");
      await speak(text);
    },
    [add]
  );

  const stopVoice = useCallback(() => {
    running.current = false;
    session.current += 1;
    abort.current?.abort();
    stopSpeaking();
    setStatus("idle");
  }, []);

  const handleConfirm = useCallback(
    async (text: string): Promise<boolean> => {
      if (!confirmRef.current) return false;
      if (isYes(text)) {
        setConfirmSignOut(false);
        await reply("Signing you out. Goodbye.");
        onSignOut();
      } else if (isNo(text)) {
        setConfirmSignOut(false);
        await reply("Okay, you stay signed in.");
      } else {
        await reply("Please say yes to sign out, or no to stay.");
      }
      return true;
    },
    [onSignOut, reply]
  );

  const ask = useCallback(
    async (text: string): Promise<AssistantAction | null> => {
      const history = messagesRef.current.slice(-8).map(({ from, text: said }) => ({ from, text: said.slice(0, 1500) }));
      add("you", text);
      if (await handleConfirm(text)) return null;
      setStatus("thinking");
      try {
        const res = await portalService.askAssistant({
          text,
          place: getPlace(),
          context: getContext(),
          history,
          mode: modeRef.current,
        });
        if (res.action?.type === "sign_out") setConfirmSignOut(true);
        else if (res.action) onAction(res.action);
        await reply(res.say);
        return res.action;
      } catch (e) {
        await reply(errorMessage(e));
        return null;
      }
    },
    [add, getContext, getPlace, handleConfirm, onAction, reply]
  );

  const converse = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    const mine = ++session.current;
    const alive = () => session.current === mine && modeRef.current === "voice";
    if (!greeted.current) {
      const first = userName.split(/\s+/)[0] || "there";
      await reply(`Hello ${first}. I am your EduPercept assistant. How can I help you today?`, true);
      if (alive()) greeted.current = true;
    }
    let silent = 0;
    while (alive()) {
      abort.current = new AbortController();
      setStatus("listening");
      let heard;
      try {
        heard = await listen({ signal: abort.current.signal, onSpeechStart: () => setStatus("hearing") });
      } catch (error) {
        await reply(error instanceof MicrophoneError ? error.message : "The microphone stopped working.", true);
        break;
      }
      if (!alive()) break;
      if (!heard.ok) {
        await reply(heard.message, true);
        break;
      }
      if (heard.mock) {
        await reply("Voice transcription needs GROQ_API_KEY on the server. Type your question in chat instead.", true);
        break;
      }
      if (!heard.text) {
        silent += 1;
        if (silent >= 2) {
          await reply("I did not hear anything, so I stopped listening. Press the microphone or Ctrl+Space to talk.", true);
          break;
        }
        await reply("I did not hear anything. Please say it again.", true);
        continue;
      }
      silent = 0;
      if (isStop(heard.text) && !confirmRef.current) {
        add("you", heard.text);
        await reply("Okay. Press the microphone or Ctrl+Space when you need me.", true);
        break;
      }
      const action = await ask(heard.text);
      if (startsSound(action)) break;
    }
    if (session.current !== mine) return;
    running.current = false;
    setStatus("idle");
  }, [add, ask, reply, userName]);

  const converseRef = useRef(converse);
  converseRef.current = converse;

  useEffect(() => {
    if (mode !== "voice") return;
    if (running.current) {
      stopSpeaking();
      return;
    }
    const timer = window.setTimeout(() => void converseRef.current(), 0);
    return () => window.clearTimeout(timer);
  }, [mode, talkRequest]);

  useEffect(() => {
    if (mode !== "chat") return;
    stopVoice();
    input.current?.focus();
  }, [mode, stopVoice]);

  useEffect(() => stopVoice, [stopVoice]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (running.current || status === "speaking")) stopVoice();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, stopVoice]);

  async function send(e?: FormEvent, text = draft) {
    e?.preventDefault();
    const clean = text.trim();
    if (!clean || status === "thinking") return;
    setDraft("");
    await ask(clean);
    setStatus("idle");
  }

  const busy = status !== "idle";
  return (
    <aside aria-label="Assistant" className="fixed top-[72px] right-0 bottom-0 z-30 flex w-96 max-w-full flex-col border-l border-line-soft bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b border-line-soft px-4 py-3">
        <h2 className="flex-1 text-[15px] font-semibold text-ink">Assistant</h2>
        <div className="flex rounded-full bg-panel p-1" role="group" aria-label="Assistant mode">
          {(["voice", "chat"] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => onModeChange(m)}
              aria-pressed={mode === m}
              className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold ${
                mode === m ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              {m === "voice" ? <Mic className="h-3.5 w-3.5" aria-hidden="true" /> : <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" />}
              {m === "voice" ? "Voice" : "Chat"}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close the assistant"
          className="flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-panel hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <ol ref={list} role="log" aria-live={mode === "voice" ? "off" : "polite"} className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {messages.length === 0 && mode === "chat" && (
          <li className="rounded-xl bg-panel px-4 py-4 text-sm text-muted">
            Ask me about your courses, pending caption reviews, calendar events, or navigation.
            <div className="mt-3 flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => void send(undefined, s)}
                  className="rounded-full border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink hover:border-brand hover:text-brand"
                >
                  {s}
                </button>
              ))}
            </div>
          </li>
        )}
        {messages.map((m) => (
          <li key={m.id} className={`flex ${m.from === "you" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                m.from === "you" ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-panel text-ink"
              }`}
            >
              <span className="sr-only">{m.from === "you" ? "You: " : "Assistant: "}</span>
              {m.text}
              {m.from === "assistant" && mode !== "voice" && (
                <button
                  type="button"
                  onClick={() => void speak(m.text)}
                  aria-label="Read this answer aloud"
                  className="ml-1.5 inline-flex translate-y-0.5 text-muted hover:text-brand"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>

      {confirmSignOut && (
        <div className="flex gap-2 border-t border-line-soft px-4 py-3">
          <button type="button" onClick={() => void handleConfirm("yes")} className="flex-1 rounded-md bg-danger px-3 py-2 text-sm font-medium text-white">
            Yes, sign out
          </button>
          <button type="button" onClick={() => void handleConfirm("no")} className="flex-1 rounded-md border border-line px-3 py-2 text-sm font-medium text-ink hover:bg-panel">
            No, stay
          </button>
        </div>
      )}

      {mode === "voice" ? (
        <div className="flex flex-col items-center border-t border-line-soft px-4 pt-5 pb-4">
          <button
            type="button"
            onClick={() => (running.current ? stopSpeaking() : void converse())}
            aria-label={running.current ? "Interrupt and listen" : "Talk to the assistant"}
            className={`relative flex h-16 w-16 items-center justify-center rounded-full text-white shadow-lg ${
              status === "listening" || status === "hearing" ? "bg-danger" : "bg-brand hover:bg-brand-hover"
            }`}
          >
            {(status === "listening" || status === "hearing") && <span className="absolute inset-0 animate-ping rounded-full bg-danger/40" aria-hidden="true" />}
            <Mic className="relative h-7 w-7" />
          </button>
          <p role="status" className="mt-3 min-h-5 text-center text-sm text-ink">
            {STATUS_TEXT[status]}
          </p>
          <div className="mt-3 flex w-full items-center justify-between text-xs text-subtle">
            <span className="flex items-center gap-1.5">
              <Keyboard className="h-3.5 w-3.5" aria-hidden="true" /> Ctrl+Space talk · Esc stop
            </span>
            {busy && (
              <button type="button" onClick={stopVoice} className="flex items-center gap-1.5 rounded-md px-2 py-1 font-semibold text-danger hover:bg-panel">
                <Square className="h-3 w-3" fill="currentColor" aria-hidden="true" /> Stop
              </button>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={(e) => void send(e)} className="flex items-center gap-2 border-t border-line-soft px-4 py-3">
          <label htmlFor="teacher-assistant-input" className="sr-only">
            Type your question
          </label>
          <input
            ref={input}
            id="teacher-assistant-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            maxLength={500}
            autoComplete="off"
            placeholder="Type a question or a command..."
            className="h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-sm text-ink outline-none placeholder:text-subtle focus:border-brand"
          />
          <button
            type="submit"
            disabled={!draft.trim() || status === "thinking"}
            aria-label="Send"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-hover disabled:opacity-50"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      )}
    </aside>
  );
}
