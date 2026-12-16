"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Activity, ChevronsLeft, ChevronsRight, MoreVertical, Pin, X } from "lucide-react";

export interface InfoUsageCard {
  label: string;
  value: string;
  progressPct: number;
  tone?: "teal" | "blue" | "amber" | "red" | "green";
}

export interface InfoPropertyRow {
  label: string;
  value: string;
}

export interface InfoTagChip {
  label: string;
  tone?: "teal" | "blue" | "amber" | "red" | "green" | "neutral";
}

export interface InfoLinkItem {
  label: string;
  href: string;
  icon?: "pin" | "activity";
}

interface InfoPanelProps {
  title?: string;
  usageCards?: InfoUsageCard[];
  properties?: InfoPropertyRow[];
  tags?: InfoTagChip[];
  links?: InfoLinkItem[];
  children?: React.ReactNode;
  defaultOpen?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const PROGRESS_TONES: Record<string, string> = {
  teal: "bg-[var(--tc-teal)]",
  blue: "bg-[var(--tc-blue)]",
  amber: "bg-[var(--tc-amber)]",
  red: "bg-[var(--tc-red)]",
  green: "bg-[var(--tc-green)]",
};

const TAG_TONES: Record<string, string> = {
  teal: "bg-[var(--tc-teal-soft)] text-[var(--tc-teal)] border-[var(--tc-teal)]/25",
  blue: "bg-[var(--tc-blue-soft)] text-[var(--tc-blue)] border-[var(--tc-blue)]/25",
  amber: "bg-[var(--tc-amber-soft)] text-[#8A5B0C] border-[var(--tc-amber)]/35",
  red: "bg-[var(--tc-red-soft)] text-[var(--tc-red)] border-[var(--tc-red)]/25",
  green: "bg-[var(--tc-green-soft)] text-[var(--tc-green)] border-[var(--tc-green)]/25",
  neutral: "bg-[var(--tc-surface-subtle)] text-[var(--tc-ink-muted)] border-[var(--tc-border)]",
};

export function InfoPanel({
  title = "Info",
  usageCards = [],
  properties = [],
  tags = [],
  links = [],
  children,
  defaultOpen = true,
  mobileOpen = false,
  onCloseMobile,
}: InfoPanelProps) {
  const [collapsed, setCollapsed] = useState(!defaultOpen);

  const renderContent = (isMobileSheet = false) => (
    <div className="flex h-full min-h-0 flex-col bg-[var(--tc-surface)]">
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--tc-border)] px-5 py-4">
        <h2 className="truncate text-[15px] font-semibold tracking-tight text-[var(--tc-ink)]">{title}</h2>
        {isMobileSheet ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close Info panel"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)]"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            aria-label="Collapse Info panel"
            title="Collapse Info panel"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)]"
          >
            <ChevronsRight className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 text-xs">
        {usageCards.length > 0 && (
          <div className="space-y-3">
            {usageCards.map((card) => (
              <div
                key={card.label}
                className="rounded-[16px] border border-[var(--tc-border)] bg-[var(--tc-surface)] p-4 shadow-[0_4px_14px_rgba(10,26,58,0.03)]"
              >
                <div className="flex items-center justify-between gap-2 text-[var(--tc-ink-muted)]">
                  <span className="min-w-0 truncate text-xs font-medium" title={card.label}>
                    {card.label}
                  </span>
                  <MoreVertical className="h-3.5 w-3.5 shrink-0 opacity-60" />
                </div>
                <p
                  className="mt-2 truncate text-lg font-semibold tracking-tight text-[var(--tc-ink)] tabular-nums"
                  title={card.value}
                >
                  {card.value}
                </p>
                <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--tc-surface-subtle)]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      PROGRESS_TONES[card.tone || "blue"]
                    }`}
                    style={{ width: `${Math.max(4, Math.min(100, card.progressPct))}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}

        {children}

        {properties.length > 0 && (
          <div className="space-y-3 pt-1">
            <h3 className="text-[13px] font-semibold text-[var(--tc-ink)]">Properties</h3>
            <div className="space-y-2.5">
              {properties.map((prop) => (
                <div key={prop.label} className="flex items-center justify-between gap-3 text-xs">
                  <span className="shrink-0 text-[var(--tc-ink-muted)]">{prop.label}</span>
                  <span
                    title={prop.value}
                    className="min-w-0 truncate text-right font-medium text-[var(--tc-ink)] tabular-nums"
                  >
                    {prop.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {tags.length > 0 && (
          <div className="space-y-2.5 pt-1">
            <h3 className="text-[13px] font-semibold text-[var(--tc-ink)]">Tags</h3>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => (
                <span
                  key={tag.label}
                  title={tag.label}
                  className={`tc-chip inline-flex max-w-full items-center gap-1.5 border px-2.5 py-1 text-[11px] font-medium ${
                    TAG_TONES[tag.tone || "neutral"]
                  }`}
                >
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-80" />
                  <span className="truncate">{tag.label}</span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      {links.length > 0 && (
        <div className="shrink-0 space-y-1 border-t border-[var(--tc-border)] p-4 pb-6 xl:pb-4">
          {links.map((item) => (
            <Link
              key={item.label}
              href={item.href}
              onClick={onCloseMobile}
              className="flex min-h-[40px] items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-medium text-[var(--tc-ink-body)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)] transition-colors"
            >
              {item.icon === "pin" ? (
                <Pin className="h-4 w-4 shrink-0 text-[var(--tc-ink-muted)]" />
              ) : (
                <Activity className="h-4 w-4 shrink-0 text-[var(--tc-ink-muted)]" />
              )}
              <span className="truncate">{item.label}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Info Panel */}
      {collapsed ? (
        <div className="hidden xl:flex flex-col items-center border-l border-[var(--tc-border)] bg-[var(--tc-surface)] py-4 px-2 shrink-0">
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand Info panel"
            title="Expand Info panel"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)] hover:border-[var(--tc-teal)] transition-colors"
          >
            <ChevronsLeft className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <aside
          aria-label="Details Info Panel"
          className="hidden xl:flex w-[290px] shrink-0 flex-col border-l border-[var(--tc-border)] bg-[var(--tc-surface)]"
        >
          {renderContent(false)}
        </aside>
      )}

      {/* Mobile / Tablet Bottom Sheet Info Panel */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end bg-[var(--tc-navy)]/40 backdrop-blur-[2px] xl:hidden"
          onClick={onCloseMobile}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-[24px] border-t border-[var(--tc-border)] bg-[var(--tc-surface)] shadow-2xl"
          >
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
