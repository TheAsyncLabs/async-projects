import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-sm px-5 py-24 text-center">
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-2 text-sm text-muted">It may have been deleted, or the address is wrong.</p>
      <Link href="/" className="btn btn-quiet mt-5">
        Go to My work
      </Link>
    </div>
  );
}
