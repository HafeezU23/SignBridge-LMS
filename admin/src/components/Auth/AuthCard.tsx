import type { ReactNode } from "react";
import { Logo } from "@/components/common/ui";

export function AuthCard({ title, intro, children }: { title: string; intro: string; children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-panel p-4">
      <div className="w-full max-w-[420px] rounded-2xl border border-line-soft bg-white p-8 shadow-sm">
        <div className="mb-6 flex items-center gap-2.5">
          <Logo size={36} />
          <span className="text-lg font-semibold">
            EduPercept <span className="font-normal text-subtle">admin</span>
          </span>
        </div>
        <h1 className="text-xl font-semibold text-ink">{title}</h1>
        <p className="mb-6 mt-1 text-sm text-muted">{intro}</p>
        {children}
      </div>
    </main>
  );
}
