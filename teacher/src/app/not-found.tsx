import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-md space-y-3">
      <h1 className="text-2xl font-semibold text-ink">Page not found</h1>
      <p className="text-sm text-muted">This page does not exist.</p>
      <Link href="/" className="inline-block text-sm font-semibold text-brand hover:underline">
        Go to the dashboard
      </Link>
    </div>
  );
}
