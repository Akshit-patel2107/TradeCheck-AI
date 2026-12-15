"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { apiFetch } from "@/lib/api";

function VerifyEmailContent() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const q = searchParams.get("token");
    if (q) setToken(q);
  }, [searchParams]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ status: string; email: string }>("/auth/verify-email", {
        method: "POST",
        body: JSON.stringify({ token: token.trim() }),
      });
      setStatus(`Verified ${res.email} successfully.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Verification failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6F7] flex flex-col justify-center py-12 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <Link href="/"><TradeCheckLogo /></Link>
        <h1 className="mt-6 text-2xl font-extrabold text-[#10263B]">Verify Work Email</h1>
      </div>
      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white border border-[#DCE4E9] rounded-2xl p-8 shadow-card space-y-4">
        {error && <div className="p-3 rounded-lg bg-[#C84F55]/10 text-xs text-[#C84F55]">{error}</div>}
        {status ? (
          <div className="text-center space-y-4">
            <p className="text-sm font-semibold text-[#31876B]">{status}</p>
            <Link href="/app" className="inline-block px-5 py-2.5 rounded-lg bg-[#168C85] text-white text-xs font-bold uppercase">
              Continue to Workspace
            </Link>
          </div>
        ) : (
          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Verification Token</label>
              <input
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm font-mono"
                placeholder="Paste verification token"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#168C85] text-white text-xs font-bold uppercase">
              Verify Email
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#F3F6F7]" />}>
      <VerifyEmailContent />
    </Suspense>
  );
}
