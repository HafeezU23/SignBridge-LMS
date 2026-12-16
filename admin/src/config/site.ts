import { Activity, BookOpen, Calendar, CheckSquare, ClipboardList, Hand, LayoutDashboard, LifeBuoy, Mail, Settings, ShieldCheck, UserCircle, Users, type LucideIcon } from "lucide-react";
import type { AdminUser } from "@/types";

export const SITE_NAME = "EduPercept";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Admin section needed (HunarHubApp rbac); "super" = super admin only; none = every admin. */
  needs?: string;
}

export const NAV_GROUPS: { heading: string; items: NavItem[] }[] = [
  { heading: "General", items: [{ label: "Overview", href: "/", icon: LayoutDashboard }] },
  {
    heading: "People",
    items: [
      { label: "Students and teachers", href: "/users", icon: Users, needs: "user_management" },
      { label: "Courses", href: "/courses", icon: BookOpen, needs: "user_management" },
      { label: "Admins", href: "/admins", icon: ShieldCheck, needs: "super" },
    ],
  },
  {
    heading: "Platform",
    items: [
      { label: "Activity logs", href: "/activity", icon: Activity, needs: "activity_logs" },
      { label: "Emails", href: "/emails", icon: Mail, needs: "platform_settings" },
      { label: "Calendar", href: "/calendar", icon: Calendar, needs: "calendar" },
      { label: "Surveys", href: "/surveys", icon: ClipboardList, needs: "surveys" },
      { label: "Help Center", href: "/support", icon: LifeBuoy, needs: "support_requests" },
      { label: "Sign library", href: "/signs", icon: Hand, needs: "sign_library" },
      { label: "Sign review", href: "/signs/review", icon: CheckSquare, needs: "sign_review" },
      { label: "Platform settings", href: "/platform", icon: Settings, needs: "platform_settings" },
    ],
  },
  { heading: "Account", items: [{ label: "My profile", href: "/profile", icon: UserCircle }] },
];

export const AUTH_ROUTES = ["/login", "/forgot-password"];

export const isSuper = (user: AdminUser) => user.adminRole === "super";

export const canUse = (user: AdminUser, needs?: string) => {
  if (!needs) return true;
  if (needs === "super") return isSuper(user);
  return user.permissions.includes("*") || user.permissions.includes(needs);
};

/** The nav item a path belongs to (longest match). */
export const navItemFor = (pathname: string) =>
  NAV_GROUPS.flatMap((g) => g.items)
    .filter((i) => (i.href === "/" ? pathname === "/" : pathname === i.href || pathname.startsWith(`${i.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0];

export const ADMIN_SECTIONS: { key: string; label: string }[] = [
  { key: "full_access", label: "Everything (full access)" },
  { key: "user_management", label: "Students and teachers" },
  { key: "teacher_applications", label: "Teacher applications" },
  { key: "activity_logs", label: "Activity logs" },
  { key: "platform_settings", label: "Emails and platform settings" },
  { key: "surveys", label: "Surveys" },
  { key: "calendar", label: "Calendar" },
  { key: "support_requests", label: "Help Center messages" },
  { key: "sign_library", label: "Sign library" },
  { key: "sign_review", label: "Sign review" },
];

export const NEED_LABELS: Record<string, string> = {
  deaf: "Deaf",
  hard_of_hearing: "Hard of hearing",
  blind: "Blind or low vision",
  speech_impaired: "Speech impaired",
  none: "None of these",
};
