"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  FolderOpen,
  Info,
  MoreHorizontal,
  Settings2,
  Share2,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export const inputCls =
  "min-w-0 w-full max-w-full min-h-[40px] rounded-[12px] border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2 text-[14px] sm:text-[13px] text-[var(--tc-ink)] placeholder:text-[var(--tc-ink-muted)] transition-colors focus:border-[var(--tc-teal)] focus:outline-none focus:ring-2 focus:ring-[var(--tc-teal)]/15 disabled:bg-[var(--tc-surface-subtle)] disabled:text-[var(--tc-ink-muted)]";

export const selectCls =
  "min-w-0 max-w-full min-h-[40px] rounded-[12px] border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2 text-[14px] sm:text-[13px] text-[var(--tc-ink)] transition-colors focus:border-[var(--tc-teal)] focus:outline-none focus:ring-2 focus:ring-[var(--tc-teal)]/15 disabled:bg-[var(--tc-surface-subtle)] disabled:text-[var(--tc-ink-muted)]";

export const primaryBtnCls =
  "tc-btn inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap bg-[var(--tc-navy)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[var(--tc-navy-700)] disabled:pointer-events-none disabled:opacity-50";

export const accentBtnCls =
  "tc-btn inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap bg-[var(--tc-teal)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0B7D73] disabled:pointer-events-none disabled:opacity-50";

export const secondaryBtnCls =
  "tc-btn inline-flex min-h-[40px] shrink-0 items-center justify-center gap-2 whitespace-nowrap border border-[var(--tc-border)] bg-[var(--tc-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--tc-ink)] hover:border-[var(--tc-teal)]/45 hover:bg-[var(--tc-surface-subtle)] disabled:pointer-events-none disabled:opacity-50";

export function CountUpNumber({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    if (typeof window === "undefined") {
      setDisplay(value);
      return;
    }
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || value === 0) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const duration = 520;
    const start = performance.now();
    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(value * eased));
      if (progress < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    <span className="tabular-nums">
      {display.toLocaleString()}
      {suffix}
    </span>
  );
}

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
    <div className="flex flex-col gap-4 pb-1 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 flex-1">
        {eyebrow && (
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--tc-teal)]">
            {eyebrow}
          </p>
        )}
        <h1 className="tc-heading-tight mt-1 text-2xl font-light leading-tight text-[var(--tc-ink)] sm:text-[32px]">
          {title}
        </h1>
        {description && (
          <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-[var(--tc-ink-muted)]">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function ListPageHeader({
  breadcrumb,
  title,
  description,
  backHref = "/app",
  primaryAction,
  secondaryActions,
  onOpenMobileInfo,
}: {
  breadcrumb: string;
  title: string;
  description?: string;
  backHref?: string;
  primaryAction?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  onOpenMobileInfo?: () => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2 text-xs text-[var(--tc-ink-muted)]">
          <Link
            href={backHref}
            aria-label="Back to Command Centre"
            title="Back to Command Centre"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-teal)] transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <Link href="/app" className="shrink-0 hover:text-[var(--tc-ink)]">
            Home
          </Link>
          <span className="shrink-0">/</span>
          <span className="min-w-0 truncate font-medium text-[var(--tc-ink)]" title={breadcrumb}>
            {breadcrumb}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link href="/app/settings" className={`${secondaryBtnCls} hidden sm:inline-flex min-h-[36px] py-1.5 px-3 text-[11px]`}>
            <Settings2 className="h-3.5 w-3.5 shrink-0" />
            Manage
          </Link>
          <Link href="/app/team" className={`${secondaryBtnCls} hidden sm:inline-flex min-h-[36px] py-1.5 px-3 text-[11px]`}>
            <Share2 className="h-3.5 w-3.5 shrink-0" />
            Share
          </Link>
          {onOpenMobileInfo && (
            <button
              type="button"
              onClick={onOpenMobileInfo}
              aria-label="Open Info panel"
              className={`${secondaryBtnCls} xl:hidden min-h-[40px] py-1.5 px-3 text-[11px]`}
            >
              <Info className="h-3.5 w-3.5 shrink-0 text-[var(--tc-teal)]" />
              Info
            </button>
          )}
          <Link
            href="/app/reports"
            aria-label="View Reports"
            title="Verification Reports"
            className="hidden sm:inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-teal)] hover:text-[var(--tc-ink)] transition-colors"
          >
            <MoreHorizontal className="h-4 w-4" />
          </Link>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-semibold leading-tight tracking-[-0.02em] text-[var(--tc-ink)] sm:text-[26px]">
            {title}
          </h1>
          {description && (
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[var(--tc-ink-muted)]">
              {description}
            </p>
          )}
        </div>
        {(secondaryActions || primaryAction) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0 min-w-0 max-w-full">
            {secondaryActions}
            {primaryAction}
          </div>
        )}
      </div>
    </div>
  );
}

export function FolderGridCard({
  title,
  countLabel,
  metaLabel,
  previewText,
  selected = false,
  badge,
  onClick,
  href,
}: {
  title: string;
  countLabel: string;
  metaLabel: string;
  previewText?: string;
  selected?: boolean;
  badge?: React.ReactNode;
  onClick?: () => void;
  href?: string;
}) {
  const inner = (
    <div
      onClick={onClick}
      className={cn(
        "group relative flex h-[196px] cursor-pointer flex-col justify-between overflow-hidden rounded-[20px] border p-5 transition-all duration-150 hover:-translate-y-0.5",
        selected
          ? "border-[var(--tc-navy)]/40 bg-gradient-to-br from-[#14233C] via-[#0F1D33] to-[#0B1628] text-white shadow-[0_14px_30px_-8px_rgba(15,29,51,0.42)]"
          : "border-[var(--tc-border)] bg-gradient-to-b from-[#FCFBF7] to-[#F7F4EC] text-[var(--tc-ink)] hover:border-[var(--tc-teal)]/45 hover:shadow-[0_8px_24px_rgba(15,29,51,0.06)]"
      )}
    >
      {/* Folder Tab Top Visual + Peeking White Document Preview Sheet */}
      <div className="relative h-12 w-full">
        <div
          className={cn(
            "absolute inset-x-1 top-0 h-11 rounded-xl border px-3 py-2 text-[11px] leading-snug shadow-sm transition-transform duration-150 group-hover:-translate-y-0.5",
            selected
              ? "border-white/70 bg-[#FCFBF7] text-[var(--tc-ink-body)]"
              : "border-[var(--tc-border)] bg-[#FCFBF7] text-[var(--tc-ink-muted)]"
          )}
        >
          <p className="line-clamp-2 font-medium" title={previewText}>
            {previewText || "Verified trade documentation folder & structured extraction fields."}
          </p>
        </div>
      </div>

      {/* Bottom Folder Metadata */}
      <div className="min-w-0 pt-2">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight" title={title}>
            {title}
          </h3>
          {badge && <div className="max-w-[46%] truncate shrink-0">{badge}</div>}
        </div>
        <p
          title={countLabel}
          className={cn("mt-1 truncate text-xs font-medium", selected ? "text-white/95" : "text-[var(--tc-ink-muted)]")}
        >
          {countLabel}
        </p>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
          <span
            title={metaLabel}
            className={cn("min-w-0 truncate", selected ? "text-white/90" : "text-[var(--tc-ink-muted)]")}
          >
            {metaLabel}
          </span>
          <FolderOpen className={cn("h-4 w-4 shrink-0", selected ? "text-white/95" : "text-[var(--tc-ink-muted)]")} />
        </div>
      </div>
    </div>
  );

  return href ? <Link href={href}>{inner}</Link> : inner;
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
    default: "text-[var(--tc-ink)]",
    teal: "text-[var(--tc-teal)]",
    emerald: "text-[var(--tc-green)]",
    amber: "text-[#8A5B0C]",
    crimson: "text-[var(--tc-red)]",
  };
  const iconTone: Record<string, string> = {
    default: "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]",
    teal: "bg-[var(--tc-teal-soft)] text-[var(--tc-teal)]",
    emerald: "bg-[var(--tc-green-soft)] text-[var(--tc-green)]",
    amber: "bg-[var(--tc-amber-soft)] text-[#8A5B0C]",
    crimson: "bg-[var(--tc-red-soft)] text-[var(--tc-red)]",
  };

  const inner = (
    <div className={cn("tc-card flex h-full flex-col justify-between p-5", href && "tc-card-lift cursor-pointer")}>
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-xs font-medium text-[var(--tc-ink-muted)]" title={label}>
          {label}
        </span>
        {Icon && (
          <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-xl", iconTone[tone])}>
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <div>
        <div className={cn("mt-3 text-3xl font-semibold tracking-tight tabular-nums", toneClasses[tone])}>
          {value}
        </div>
        {hint && (
          <p className="mt-1 truncate text-[11px] text-[var(--tc-ink-muted)]" title={hint}>
            {hint}
          </p>
        )}
      </div>
    </div>
  );

  return href ? <Link href={href} className="block h-full">{inner}</Link> : inner;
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
    <section className={cn("tc-card min-w-0 overflow-hidden", className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--tc-border)] px-5 py-4 sm:px-6">
          <div className="min-w-0 flex-1">
            {title && (
              <h2 className="text-[15px] font-semibold leading-snug tracking-[-0.01em] text-[var(--tc-ink)]">
                {title}
              </h2>
            )}
            {subtitle && <p className="mt-0.5 text-xs text-[var(--tc-ink-muted)]">{subtitle}</p>}
          </div>
          {action && <div className="flex flex-wrap items-center gap-2 shrink-0">{action}</div>}
        </div>
      )}
      <div className={cn(noPadding ? "" : "p-5 sm:p-6", bodyClassName)}>{children}</div>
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
    error: "border-[var(--tc-red)]/30 bg-[var(--tc-red-soft)] text-[var(--tc-red)]",
    success: "border-[var(--tc-green)]/30 bg-[var(--tc-green-soft)] text-[var(--tc-green)]",
    warning: "border-[var(--tc-cream-strong)] bg-[var(--tc-cream)] text-[#78500D]",
    info: "border-[var(--tc-blue)]/30 bg-[var(--tc-blue-soft)] text-[#114E82]",
  };
  const Icon = tone === "success" ? CheckCircle2 : tone === "info" ? Info : AlertCircle;
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("flex items-start gap-2.5 rounded-[14px] border px-4 py-3 text-xs font-medium", styles[tone])}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 break-words leading-relaxed">{children}</div>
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
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)]">
        <Icon className="h-5 w-5" />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-[var(--tc-ink)]">{title}</h3>
      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[var(--tc-ink-muted)]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-4 p-5 sm:p-6" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4">
          <div className="tc-skeleton h-10 w-10 rounded-xl shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="tc-skeleton h-3.5 w-2/5 rounded" />
            <div className="tc-skeleton h-2.5 w-3/5 rounded" />
          </div>
          <div className="tc-skeleton h-7 w-20 shrink-0 rounded-full" />
        </div>
      ))}
    </div>
  );
}
