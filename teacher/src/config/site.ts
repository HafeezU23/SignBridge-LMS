import { BookOpen, Calendar, HelpCircle, LayoutDashboard, Settings, Users, type LucideIcon } from "lucide-react";

export const SITE_NAME = "EduPercept";

/** Which account this portal is for. The desktop app opens the portal that matches the signed-in role. */
export const PORTAL_ROLE = "teacher" as const;
export const PORTAL_LABEL = "Teacher";

/** Sidebar. Only pages that work are listed; each phase adds its pages here. */
export const NAV: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "Courses", href: "/courses", icon: BookOpen },
  { label: "Students", href: "/students", icon: Users },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Help Center", href: "/help", icon: HelpCircle },
  { label: "Settings", href: "/settings", icon: Settings },
];
