"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Lock } from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { apiFetch } from "@/lib/api";
import { AuthOrg, AuthUser, useAuth } from "@/lib/auth";

const loginSchema = z.object({
  email: z.string().email("Enter a valid work email"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type LoginForm = z.infer<typeof loginSchema>;

export default function SignInPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });

  const onSubmit = async (values: LoginForm) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        access_token: string;
        refresh_token: string;
        user: AuthUser;
        organisations: AuthOrg[];
      }>("/auth/login", {
        method: "POST",
        body: JSON.stringify(values),
      });
      setSession(res.access_token, res.refresh_token, res.user, res.organisations);
      router.push("/app");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6F7] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-8">
        <Link href="/">
          <TradeCheckLogo />
        </Link>
        <h1 className="mt-6 text-2xl font-extrabold text-[#10263B]">Sign in to your TradeCheck Workspace</h1>
        <p className="mt-2 text-sm text-[#738091]">Access cross-document verification, LC intelligence, and compliance reports.</p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md bg-white border border-[#DCE4E9] rounded-2xl p-8 shadow-card">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55] font-medium">
              {errorMsg}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#233244] mb-1.5">Work Email</label>
            <input
              type="email"
              {...register("email")}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
              placeholder="aarav@company.in"
            />
            {errors.email && <p className="mt-1 text-xs text-[#C84F55]">{errors.email.message}</p>}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold text-[#233244]">Password</label>
              <div className="flex items-center gap-3">
                <Link href="/verify-email" className="text-xs font-semibold text-[#738091] hover:text-[#168C85]">
                  Verify email
                </Link>
                <Link href="/forgot-password" className="text-xs font-semibold text-[#168C85] hover:underline">
                  Forgot password?
                </Link>
              </div>
            </div>
            <input
              type="password"
              {...register("password")}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
              placeholder="••••••••"
            />
            {errors.password && <p className="mt-1 text-xs text-[#C84F55]">{errors.password.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#10263B] hover:bg-[#14283D] text-white text-xs font-bold uppercase tracking-wider disabled:opacity-60 transition-colors"
          >
            <Lock className="w-3.5 h-3.5 text-[#168C85]" />
            {isSubmitting ? "Signing In..." : "Sign In"}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#DCE4E9] text-center text-xs text-[#738091]">
          New to TradeCheck AI?{" "}
          <Link href="/signup" className="font-bold text-[#168C85] hover:underline">
            Create an organisation workspace
          </Link>
        </div>
      </div>
    </div>
  );
}
