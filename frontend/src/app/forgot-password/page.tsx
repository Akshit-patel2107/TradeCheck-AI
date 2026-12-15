"use client";

import React, { useState } from "react";
import Link from "next/link";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { apiFetch } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [step, setStep] = useState<"request" | "confirm" | "done">("request");
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiFetch<{ message: string; dev_reset_token_preview?: string }>("/auth/password-reset/request", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setInfo(res.message + (res.dev_reset_token_preview ? ` (Dev token: ${res.dev_reset_token_preview})` : ""));
      if (res.dev_reset_token_preview) setToken(res.dev_reset_token_preview);
      setStep("confirm");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Request failed.");
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch("/auth/password-reset/confirm", {
        method: "POST",
        body: JSON.stringify({ token, new_password: newPassword }),
      });
      setStep("done");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Reset failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6F7] flex flex-col justify-center py-12 px-4">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <Link href="/"><TradeCheckLogo /></Link>
        <h1 className="mt-6 text-2xl font-extrabold text-[#10263B]">Password Recovery</h1>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white border border-[#DCE4E9] rounded-2xl p-8 shadow-card space-y-4">
        {error && <div className="p-3 rounded-lg bg-[#C84F55]/10 text-xs text-[#C84F55]">{error}</div>}
        {info && <div className="p-3 rounded-lg bg-[#E8F4F0] text-xs text-[#10263B]">{info}</div>}

        {step === "request" && (
          <form onSubmit={handleRequest} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Account Email</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm"
                placeholder="you@company.in"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#10263B] text-white text-xs font-bold uppercase">
              Request Reset Token
            </button>
          </form>
        )}

        {step === "confirm" && (
          <form onSubmit={handleConfirm} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Reset Token</label>
              <input
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">New Password</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm"
              />
            </div>
            <button type="submit" className="w-full py-2.5 rounded-lg bg-[#168C85] text-white text-xs font-bold uppercase">
              Update Password
            </button>
          </form>
        )}

        {step === "done" && (
          <div className="text-center space-y-4">
            <p className="text-sm font-semibold text-[#31876B]">Your password has been updated.</p>
            <Link href="/signin" className="inline-block px-5 py-2.5 rounded-lg bg-[#10263B] text-white text-xs font-bold uppercase">
              Return to Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
