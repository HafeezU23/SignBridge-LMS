import type { Metadata } from "next";
import Welcome from "@/components/Dashboard/Welcome";

export const metadata: Metadata = { title: "Dashboard" };

export default function DashboardPage() {
  return <Welcome />;
}
