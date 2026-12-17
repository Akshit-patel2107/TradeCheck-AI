"use client";

import React from "react";
import Link from "next/link";
import { Mic } from "lucide-react";

export function FloatingMusafirPill() {
  return (
    <Link
      href="/app/musafir"
      aria-label="Open MUSAFIR AI Voice EN HI GU"
      title="Open MUSAFIR AI Voice · EN / HI / GU"
      className="tc-btn fixed bottom-[76px] right-4 md:bottom-6 md:right-6 z-50 group flex min-h-[44px] min-w-[44px] items-center justify-center gap-2.5 !rounded-full bg-[var(--tc-navy)] hover:bg-[var(--tc-navy-700)] text-white p-1.5 sm:pr-4 shadow-[0_14px_30px_-8px_rgba(15,29,51,0.42)] border border-white/15 transition-all duration-150 hover:-translate-y-0.5"
    >
      <div className="tc-mic-pulse w-9 h-9 rounded-full bg-[var(--tc-teal)] text-white flex items-center justify-center shrink-0">
        <Mic className="w-4 h-4" />
      </div>
      <div className="hidden sm:block text-left pr-0.5">
        <p className="text-[11px] font-semibold leading-none tracking-tight whitespace-nowrap">
          MUSAFIR AI Voice
        </p>
        <p className="text-[10px] text-white/85 mt-0.5 whitespace-nowrap">EN / HI / GU</p>
      </div>
    </Link>
  );
}
