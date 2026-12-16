import type { Metadata } from "next";
import SupportPage from "@/components/Support/SupportPage";

export const metadata: Metadata = { title: "Help Center" };

export default function Page() {
  return <SupportPage />;
}
