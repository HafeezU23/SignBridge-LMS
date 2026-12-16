import type { Metadata } from "next";
import AdminCalendarPage from "@/components/Calendar/AdminCalendarPage";

export const metadata: Metadata = { title: "Calendar" };

export default function Page() {
  return <AdminCalendarPage />;
}
