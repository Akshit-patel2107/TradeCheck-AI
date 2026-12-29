import Link from "next/link";

export default function NotFound() {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F5F7FA] px-6 text-[#0A1A3A]">
      <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-teal-700">404 · Not Found</p>
        <h1 className="text-xl font-bold">TradeCheck Page Not Found</h1>
        <p className="text-sm text-slate-600">
          The workspace route or resource you requested does not exist or has been archived.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <Link
            href="/app"
            className="rounded-lg bg-[#0A1A3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17306B]"
          >
            Go to Command Centre
          </Link>
          <Link
            href="/"
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Home
          </Link>
        </div>
      </div>
    </main>
  );
}
