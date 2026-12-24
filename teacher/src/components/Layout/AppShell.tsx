"use client";

/**
 * Signed-in frame: sidebar + top bar + page. Waits for the first account check; a normal browser
 * gets `DesktopOnly`, an account of the other role gets a short message.
 */
import { LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Alert, Button, Logo } from "@/components/common/ui";
import { NAV, PORTAL_LABEL, SITE_NAME } from "@/config/site";
import { useAppSelector } from "@/redux/hook";
import { authService } from "@/services/authService";
import { DesktopOnly } from "./DesktopOnly";
import NotificationBell from "./NotificationBell";
import SurveyGate from "../Surveys/SurveyGate";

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
  const pathname = usePathname();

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
        <main className="flex-1 p-8">
          <SurveyGate>{children}</SurveyGate>
        </main>
      </div>
    </div>
  );
}
