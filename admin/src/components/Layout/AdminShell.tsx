"use client";

/**
 * Signed-in frame: dark sidebar grouped by section (only the sections this admin may open), top bar
 * with the account, page. Signed-out visitors go to /login; signed-in ones never see /login.
 */
import { LogOut, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Alert, Button, Logo } from "@/components/common/ui";
import { Spinner } from "@/components/common/kit";
import { AUTH_ROUTES, NAV_GROUPS, SITE_NAME, canUse, navItemFor } from "@/config/site";
import { signedOut } from "@/redux/features/userSlice";
import { useAppDispatch, useAppSelector } from "@/redux/hook";
import { authService } from "@/services/authService";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const user = useAppSelector((s) => s.user.user)!;
  const active = navItemFor(usePathname())?.href;
  return (
    <nav aria-label="Main" className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
      {NAV_GROUPS.map((group) => {
        const items = group.items.filter((i) => canUse(user, i.needs));
        if (!items.length) return null;
        return (
          <div key={group.heading}>
            <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-white/45">{group.heading}</p>
            <ul className="space-y-1">
              {items.map(({ label, href, icon: Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={onNavigate}
                    aria-current={active === href ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      active === href ? "bg-brand text-white shadow-sm" : "text-white/75 hover:bg-white/10 hover:text-white"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export default function AdminShell({ children }: { children: ReactNode }) {
  const { user, sessionChecked, error } = useAppSelector((s) => s.user);
  const dispatch = useAppDispatch();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const authRoute = AUTH_ROUTES.includes(pathname);

  useEffect(() => {
    if (!sessionChecked || error) return;
    if (!user && !authRoute) router.replace(pathname === "/" ? "/login" : `/login?next=${encodeURIComponent(pathname)}`);
    if (user && authRoute) router.replace("/");
  }, [sessionChecked, error, user, authRoute, pathname, router]);

  if (!sessionChecked) return <Spinner />;
  if (error && !user && !authRoute) {
    return (
      <main className="mx-auto max-w-md p-8">
        <Alert tone="error">The server did not answer ({error}). Check that the EduPercept API is running, then reload the page.</Alert>
      </main>
    );
  }
  if (authRoute) return <>{children}</>;
  if (!user) return <Spinner />;

  const item = navItemFor(pathname);
  const allowed = !item || canUse(user, item.needs);

  const sidebar = (
    <>
      <div className="flex h-[72px] items-center gap-2.5 px-6">
        <Logo size={34} />
        <span className="text-lg font-semibold tracking-tight text-white">
          {SITE_NAME} <span className="font-normal text-white/60">admin</span>
        </span>
      </div>
      <Sidebar onNavigate={() => setMenuOpen(false)} />
    </>
  );

  return (
    <div className="min-h-screen bg-panel lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="sticky top-0 hidden h-screen flex-col bg-[#0f1b33] lg:flex">{sidebar}</aside>
      {menuOpen && (
        <div className="fixed inset-0 z-30 lg:hidden">
          <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={() => setMenuOpen(false)} />
          <aside className="relative flex h-full w-[260px] flex-col bg-[#0f1b33]">
            <button onClick={() => setMenuOpen(false)} className="absolute right-3 top-5 rounded p-1 text-white/70" aria-label="Close menu">
              <X className="h-5 w-5" />
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between gap-4 border-b border-line-soft bg-white px-4 sm:px-8">
          <button className="rounded p-1.5 lg:hidden" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
            <Menu className="h-6 w-6" />
          </button>
          <p className="hidden text-sm text-subtle lg:block">{item?.label ?? ""}</p>
          <div className="flex items-center gap-3">
            <Link href="/profile" className="flex items-center gap-3 rounded-lg px-2 py-1 hover:bg-panel">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-soft text-sm font-semibold text-brand" aria-hidden="true">
                {initials(user.name)}
              </span>
              <span className="hidden text-right leading-tight sm:block">
                <span className="block text-sm font-semibold text-ink">{user.name}</span>
                <span className="block text-xs text-subtle">{user.adminRole === "super" ? "Super admin" : "Admin"}</span>
              </span>
            </Link>
            <Button
              variant="outline"
              className="h-9 px-3"
              busy={leaving}
              busyLabel="Signing out..."
              onClick={async () => {
                setLeaving(true);
                await authService.signOut();
                dispatch(signedOut());
                setLeaving(false);
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span className="hidden sm:inline">Sign out</span>
            </Button>
          </div>
        </header>
        <main className="flex-1 p-4 sm:p-8">
          {allowed ? children : <Alert tone="info">Your admin account does not include this section. The super admin can add it.</Alert>}
        </main>
      </div>
    </div>
  );
}
