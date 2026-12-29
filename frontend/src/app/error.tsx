"use client";

import React from "react";
import Link from "next/link";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="min-h-screen flex items-center justify-center bg-[#F5F7FA] px-6 text-[#0A1A3A]">
      <div className="max-w-md w-full rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm space-y-4">
        <p className="font-mono text-xs font-semibold uppercase tracking-widest text-red-600">Unexpected Error</p>
        <h1 className="text-xl font-bold">Something Interrupted Your Session</h1>
        <p className="text-xs text-slate-600">
          {error?.message || "A client exception occurred while rendering this view."}
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => reset()}
            className="rounded-lg bg-[#0A1A3A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#17306B]"
          >
            Try Again
          </button>
          <Link
            href="/app"
            className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Command Centre
          </Link>
        </div>
      </div>
    </main>
  );
}
