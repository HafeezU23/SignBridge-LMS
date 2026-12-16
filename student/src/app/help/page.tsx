import type { Metadata } from "next";
import HelpPage from "@/components/Help/HelpPage";

export const metadata: Metadata = { title: "Help Center" };

export default function Page() {
  return <HelpPage />;
}
