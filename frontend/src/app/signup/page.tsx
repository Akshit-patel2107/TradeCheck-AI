"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, Building2 } from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { apiFetch } from "@/lib/api";
import { AuthOrg, AuthUser, useAuth } from "@/lib/auth";

const registerSchema = z.object({
  full_name: z.string().min(2, "Full name is required"),
  email: z.string().email("Valid email required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  organisation_name: z.string().min(2, "Organisation name is required"),
  country: z.string().min(2, "Country is required"),
  iec_code: z.string().optional(),
});

type RegisterForm = z.infer<typeof registerSchema>;

export default function SignUpPage() {
  const router = useRouter();
  const { setSession } = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterForm>({
    resolver: zodResolver(registerSchema),
    defaultValues: { country: "India" },
  });

  const onSubmit = async (values: RegisterForm) => {
    setErrorMsg(null);
    try {
      const res = await apiFetch<{
        access_token: string;
        refresh_token: string;
        user: AuthUser;
        organisations: AuthOrg[];
      }>("/auth/register", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          iec_code: values.iec_code?.trim() ? values.iec_code.trim() : undefined,
        }),
      });
      setSession(res.access_token, res.refresh_token, res.user, res.organisations);
      router.push("/app");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Registration failed.");
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F6F7] flex flex-col justify-center py-12 px-4 sm:px-6">
      <div className="sm:mx-auto sm:w-full sm:max-w-lg text-center mb-8">
        <Link href="/">
          <TradeCheckLogo />
        </Link>
        <h1 className="mt-6 text-2xl font-extrabold text-[#10263B]">Create Your TradeCheck AI Organisation</h1>
        <p className="mt-2 text-sm text-[#738091]">
          Isolated multi-tenant workspace with real document extraction, verification, and PDF reporting.
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-lg bg-white border border-[#DCE4E9] rounded-2xl p-8 shadow-card">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-lg bg-[#C84F55]/10 border border-[#C84F55]/30 text-xs text-[#C84F55] font-medium">
              {errorMsg}
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Full Name *</label>
              <input
                {...register("full_name")}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
                placeholder="Aarav Mehta"
              />
              {errors.full_name && <p className="mt-1 text-xs text-[#C84F55]">{errors.full_name.message}</p>}
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Work Email *</label>
              <input
                type="email"
                {...register("email")}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
                placeholder="aarav@bharatprecision.in"
              />
              {errors.email && <p className="mt-1 text-xs text-[#C84F55]">{errors.email.message}</p>}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#233244] mb-1">Password (min 8 chars) *</label>
            <input
              type="password"
              {...register("password")}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
              placeholder="Create a strong password"
            />
            {errors.password && <p className="mt-1 text-xs text-[#C84F55]">{errors.password.message}</p>}
          </div>

          <div className="pt-2 border-t border-[#DCE4E9]">
            <label className="block text-xs font-semibold text-[#233244] mb-1">Organisation / Company Name *</label>
            <input
              {...register("organisation_name")}
              className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
              placeholder="Bharat Precision Exports Pvt. Ltd."
            />
            {errors.organisation_name && <p className="mt-1 text-xs text-[#C84F55]">{errors.organisation_name.message}</p>}
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">Primary Country *</label>
              <input
                {...register("country")}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm focus:outline-none focus:border-[#168C85]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#233244] mb-1">DGFT IEC Code (Optional)</label>
              <input
                {...register("iec_code")}
                className="w-full px-3.5 py-2.5 rounded-lg border border-[#DCE4E9] text-sm font-mono uppercase focus:outline-none focus:border-[#168C85]"
                placeholder="AABCB1234E"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-lg bg-[#168C85] hover:bg-[#106F69] text-white text-xs font-bold uppercase tracking-wider disabled:opacity-60 transition-colors mt-2"
          >
            <Building2 className="w-4 h-4" />
            {isSubmitting ? "Provisioning Workspace..." : "Create Organisation Workspace"}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-[#DCE4E9] text-center text-xs text-[#738091]">
          Already have an account?{" "}
          <Link href="/signin" className="font-bold text-[#10263B] hover:underline">
            Sign in
          </Link>
        </div>
      </div>
    </div>
  );
}
