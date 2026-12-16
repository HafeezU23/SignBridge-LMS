/** What a normal web browser sees: the portal works only inside the EduPercept desktop app. */
import { Logo } from "@/components/common/ui";
import { SITE_NAME } from "@/config/site";

export function DesktopOnly() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-panel p-8">
      <div className="max-w-md rounded-2xl border border-line-soft bg-white p-8 text-center">
        <div className="flex justify-center">
          <Logo size={48} />
        </div>
        <h1 className="mt-5 text-xl font-semibold text-ink">Open {SITE_NAME} in the desktop app</h1>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          For the safety of your lessons, {SITE_NAME} works only in its desktop app. Open the app on your computer and sign in there.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">Don&apos;t have the app? Ask your school or institution for it.</p>
      </div>
    </main>
  );
}
