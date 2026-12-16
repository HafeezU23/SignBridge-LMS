"use client";

/**
 * Signed-in frame: sidebar + top bar + page. Waits for the first account check; a normal browser
 * gets `DesktopOnly`, an account of the other role gets a short message.
 */
import { LogOut, MessageCircle, Mic } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import AssistantPanel, { type AssistantMode } from "@/components/Assistant/AssistantPanel";
import DocumentReader from "@/components/Courses/DocumentReader";
import { Alert, Button, Logo } from "@/components/common/ui";
import { NAV, PORTAL_LABEL, SITE_NAME } from "@/config/site";
import { buildAssistantContext, getActiveLessonCourseId } from "@/lib/assistantContext";
import { useLearning } from "@/lib/learning";
import { useAppSelector } from "@/redux/hook";
import { authService } from "@/services/authService";
import type { AssistantAction, AssistantPage, AssistantPlace } from "@/types/student";
import { DesktopOnly } from "./DesktopOnly";
import NotificationBell from "./NotificationBell";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function SignOutButton({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="outline"
      busy={busy}
      busyLabel="Signing out..."
      className={compact ? "h-9 px-3" : ""}
      onClick={async () => {
        setBusy(true);
        await authService.signOut();
      }}
    >
      <LogOut className="h-4 w-4" aria-hidden="true" />
      Sign out
    </Button>
  );
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { user, status, error } = useAppSelector((s) => s.user);
  const { data: learningCourses } = useLearning();
  const pathname = usePathname();
  const router = useRouter();
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantMode, setAssistantMode] = useState<AssistantMode>("chat");
  const [talkRequest, setTalkRequest] = useState(0);
  const [readerMaterialId, setReaderMaterialId] = useState<string | null>(null);

  const openAssistant = useCallback((mode: AssistantMode) => {
    setAssistantMode(mode);
    setAssistantOpen(true);
    if (mode === "voice") setTalkRequest((n) => n + 1);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === "Space") {
        e.preventDefault();
        openAssistant("voice");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openAssistant]);

  const getPlace = useCallback((): AssistantPlace => {
    if (pathname.startsWith("/courses/")) return { page: "my-courses", courseId: pathname.split("/")[2] };
    if (pathname.startsWith("/lessons/")) return { page: "my-courses", courseId: getActiveLessonCourseId(), lectureId: pathname.split("/")[2] };
    if (pathname.startsWith("/courses")) return { page: "my-courses" };
    if (pathname.startsWith("/calendar")) return { page: "calendar" };
    if (pathname.startsWith("/report")) return { page: "report" };
    if (pathname.startsWith("/certificates")) return { page: "certificates" };
    if (pathname.startsWith("/help")) return { page: "help" };
    if (pathname.startsWith("/settings")) return { page: "settings" };
    return { page: "dashboard" };
  }, [pathname]);

  const getContext = useCallback(() => buildAssistantContext(learningCourses), [learningCourses]);

  const onAction = useCallback(
    (action: AssistantAction) => {
      if (action.type === "go") {
        const routes: Record<AssistantPage, string> = {
          dashboard: "/",
          "my-courses": "/courses",
          report: "/report",
          certificates: "/certificates",
          "manage-courses": "/courses",
          students: "/courses",
          calendar: "/calendar",
          help: "/help",
          settings: "/settings",
        };
        router.push(routes[action.page] ?? "/");
      } else if (action.type === "open_course") {
        router.push(`/courses/${action.courseId}`);
      } else if (action.type === "play_lecture") {
        router.push(`/lessons/${action.lectureId}`);
      } else if (action.type === "open_document") {
        setReaderMaterialId(action.documentId);
      } else if (action.type === "media") {
        window.dispatchEvent(new CustomEvent("edupercept:media", { detail: { command: action.command } }));
      }
    },
    [router]
  );

  if (status === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-panel" role="status">
        <span className="h-6 w-6 animate-spin rounded-full border-2 border-brand border-t-transparent" aria-hidden="true" />
        <span className="sr-only">Loading</span>
      </div>
    );
  }
  if (status === "browser") return <DesktopOnly />;
  if (status !== "ready" || !user) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-panel p-8">
        <div className="w-full max-w-md space-y-4">
          <Alert tone="error">
            {status === "wrong_role" ? `This is the ${PORTAL_LABEL.toLowerCase()} area. Your account is for a different area. Sign out and try again.` : error}
          </Alert>
          <SignOutButton />
        </div>
      </main>
    );
  }

  return (
    <div className="grid min-h-screen grid-cols-[248px_1fr] bg-panel">
      <aside className="sticky top-0 flex h-screen flex-col border-r border-line-soft bg-white">
        <div className="flex h-[72px] items-center gap-2.5 px-6">
          <Logo size={34} />
          <span className="text-[20px] font-semibold tracking-tight text-ink">{SITE_NAME}</span>
        </div>
        <nav aria-label="Main" className="flex-1 space-y-1 px-3 py-4">
          {NAV.map(({ label, href, icon: Icon }) => {
            const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active ? "bg-brand text-white" : "text-muted hover:bg-panel hover:text-ink"
                }`}
              >
                <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                {label}
              </Link>
            );
          })}
        </nav>
        <p className="px-6 pb-5 text-xs text-subtle">{PORTAL_LABEL} area</p>
      </aside>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-10 flex h-[72px] items-center justify-end gap-3 border-b border-line-soft bg-white px-8">
          <button
            type="button"
            onClick={() => openAssistant("voice")}
            aria-label="Talk to the assistant (Ctrl+Space)"
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium ${
              assistantOpen && assistantMode === "voice" ? "border-brand bg-brand-soft text-brand" : "border-line text-ink hover:bg-panel"
            }`}
          >
            <Mic className="h-4 w-4" aria-hidden="true" /> Voice
          </button>
          <button
            type="button"
            onClick={() => (assistantOpen && assistantMode === "chat" ? setAssistantOpen(false) : openAssistant("chat"))}
            aria-label="Open assistant chat"
            aria-expanded={assistantOpen}
            className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium ${
              assistantOpen && assistantMode === "chat" ? "border-brand bg-brand-soft text-brand" : "border-line text-ink hover:bg-panel"
            }`}
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> Assistant
          </button>
          <NotificationBell />
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand" aria-hidden="true">
              {initials(user.name)}
            </span>
            <div className="text-right leading-tight">
              <p className="text-sm font-semibold text-ink">{user.name}</p>
              <p className="text-xs text-subtle">{user.email}</p>
            </div>
          </div>
          <SignOutButton compact />
        </header>
        <main className="flex-1 p-8">{children}</main>
        {assistantOpen && (
          <AssistantPanel
            userName={user.name}
            mode={assistantMode}
            talkRequest={talkRequest}
            getPlace={getPlace}
            getContext={getContext}
            onAction={onAction}
            onSignOut={() => void authService.signOut()}
            onModeChange={(m) => openAssistant(m)}
            onClose={() => setAssistantOpen(false)}
          />
        )}
        <DocumentReader materialId={readerMaterialId} onClose={() => setReaderMaterialId(null)} />
      </div>
    </div>
  );
}
