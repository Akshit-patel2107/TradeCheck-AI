"use client";

import React from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Info, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export const inputCls =
  "w-full rounded-lg border border-slate-200/90 bg-white px-3 py-2 text-[13px] text-slate-900 placeholder:text-slate-400 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 disabled:bg-slate-50 disabled:text-slate-400";

export const selectCls =
  "rounded-lg border border-slate-200/90 bg-white px-3 py-2 text-[13px] text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.02)] transition-colors focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/15 disabled:bg-slate-50 disabled:text-slate-500";

export const primaryBtnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0A1A3A] px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#132B59] active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-50";

export const accentBtnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-teal-700 active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-50";

export const secondaryBtnCls =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 active:translate-y-[0.5px] disabled:pointer-events-none disabled:opacity-50";

export function AppPageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {eyebrow && (
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-teal-700">
            {eyebrow}
          </p>
        )}
        <h1 className="mt-1 text-xl font-semibold tracking-[-0.025em] text-slate-900 sm:text-2xl">
          {title}
        </h1>
        {description && (
          <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-slate-600">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function MetricTile({
  label,
  value,
  hint,
  icon: Icon,
  tone = "default",
  href,
}: {
  label: string;
  value: React.ReactNode;
  hint?: string;
  icon?: LucideIcon;
  tone?: "default" | "teal" | "emerald" | "amber" | "crimson";
  href?: string;
}) {
  const toneClasses: Record<string, string> = {
    default: "text-slate-900",
    teal: "text-teal-700",
    emerald: "text-emerald-700",
    amber: "text-amber-700",
    crimson: "text-red-600",
  };
  const iconTone: Record<string, string> = {
    default: "bg-slate-100 text-slate-600",
    teal: "bg-teal-50 text-teal-700",
    emerald: "bg-emerald-50 text-emerald-700",
    amber: "bg-amber-50 text-amber-700",
    crimson: "bg-red-50 text-red-600",
  };

  const inner = (
    <div
      className={cn(
        "rounded-xl border border-slate-200/85 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all",
        href && "hover:-translate-y-[1px] hover:border-slate-300 hover:shadow-md"
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-slate-500">{label}</span>
        {Icon && (
          <span className={cn("flex h-7 w-7 items-center justify-center rounded-lg", iconTone[tone])}>
            <Icon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <div className={cn("mt-2.5 font-mono text-2xl font-semibold tracking-tight tabular-nums", toneClasses[tone])}>
        {value}
      </div>
      {hint && <p className="mt-1 truncate text-[11px] text-slate-500">{hint}</p>}
    </div>
  );

  return href ? <Link href={href}>{inner}</Link> : inner;
}

export function SurfaceCard({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClassName,
  noPadding = false,
}: {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}) {
  return (
    <section
      className={cn(
        "rounded-xl border border-slate-200/85 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)]",
        className
      )}
    >
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/75 px-5 py-3.5">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold tracking-[-0.01em] text-slate-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-[11px] text-slate-500">{subtitle}</p>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
        </div>
      )}
      <div className={cn(noPadding ? "" : "p-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function BannerAlert({
  tone = "error",
  children,
}: {
  tone?: "error" | "success" | "warning" | "info";
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    error: "border-red-200 bg-red-50/90 text-red-800",
    success: "border-emerald-200 bg-emerald-50/90 text-emerald-900",
    warning: "border-amber-200 bg-amber-50/90 text-amber-900",
    info: "border-sky-200 bg-sky-50/90 text-sky-900",
  };
  const Icon = tone === "success" ? CheckCircle2 : tone === "info" ? Info : AlertCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-xl border px-4 py-3 text-xs font-medium", styles[tone])}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-500 shadow-sm">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3 p-5" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="tc-skeleton h-9 w-9 rounded-lg shrink-0" />
          <div className="flex-1 space-y-2">
            <div className="tc-skeleton h-3.5 w-2/5 rounded" />
            <div className="tc-skeleton h-2.5 w-3/5 rounded" />
          </div>
          <div className="tc-skeleton h-6 w-20 rounded-md" />
        </div>
      ))}
    </div>
  );
}
