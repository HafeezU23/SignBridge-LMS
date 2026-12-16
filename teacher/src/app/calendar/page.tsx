import type { Metadata } from "next";
import CalendarPage from "@/components/Calendar/CalendarPage";

export const metadata: Metadata = { title: "Calendar" };

export default function Page() {
  return <CalendarPage />;
}
