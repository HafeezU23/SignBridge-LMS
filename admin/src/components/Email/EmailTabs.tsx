"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function EmailTabs() {
  const path = usePathname();
  const tabs = [
    { href: "/emails", label: "Email accounts", active: !path.startsWith("/emails/templates") },
    { href: "/emails/templates", label: "Templates", active: path.startsWith("/emails/templates") },
  ];
  return (
    <nav aria-label="Emails" className="mb-6 flex gap-1 border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={t.href}
          aria-current={t.active ? "page" : undefined}
          className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-medium ${t.active ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
