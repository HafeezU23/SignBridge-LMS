import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted">This admin page does not exist.</p>
      <Link href="/" className="mt-4 inline-block text-sm font-medium text-brand hover:underline">
        Go to the overview
      </Link>
    </div>
  );
}
