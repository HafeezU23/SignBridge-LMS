import type { Metadata } from "next";
import ChangePasswordForm from "@/components/Settings/ChangePasswordForm";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <div className="max-w-2xl space-y-6">
      <h1 className="text-2xl font-semibold text-ink">Settings</h1>
      <ChangePasswordForm />
    </div>
  );
}
