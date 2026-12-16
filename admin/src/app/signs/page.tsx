import type { Metadata } from "next";
import SignPacksPage from "@/components/Signs/SignPacksPage";

export const metadata: Metadata = { title: "Sign library" };

export default function SignsPage() {
  return <SignPacksPage />;
}
