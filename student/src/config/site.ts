import { Award, BarChart3, Calendar, GraduationCap, HelpCircle, LayoutDashboard, Settings, type LucideIcon } from "lucide-react";

export const SITE_NAME = "EduPercept";

/** Which account this portal is for. The desktop app opens the portal that matches the signed-in role. */
export const PORTAL_ROLE = "student" as const;
export const PORTAL_LABEL = "Student";

/** Sidebar. Only pages that work are listed; each phase adds its pages here. */
export const NAV: { label: string; href: string; icon: LucideIcon }[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard },
  { label: "My courses", href: "/courses", icon: GraduationCap },
  { label: "Calendar", href: "/calendar", icon: Calendar },
  { label: "Report", href: "/report", icon: BarChart3 },
  { label: "Certificates", href: "/certificates", icon: Award },
  { label: "Help Center", href: "/help", icon: HelpCircle },
  { label: "Settings", href: "/settings", icon: Settings },
];
