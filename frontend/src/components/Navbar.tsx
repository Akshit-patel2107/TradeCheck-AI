"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Menu, X } from "lucide-react";

export function TradeCheckBrandMark({ light = false }: { light?: boolean }) {
  const strokeMain = light ? "#FFFFFF" : "#090909";
  return (
    <span className="inline-flex items-center gap-2.5 select-none">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="5" width="20" height="14" rx="1.5" stroke={strokeMain} strokeWidth="1.75" />
        <line x1="6.5" y1="8.5" x2="6.5" y2="15.5" stroke={strokeMain} strokeWidth="1.4" strokeLinecap="round" />
        <line x1="17.5" y1="8.5" x2="17.5" y2="15.5" stroke={strokeMain} strokeWidth="1.4" strokeLinecap="round" />
        <path
          d="M9.5 12.2L11.4 14.2L15 10"
          stroke="#3B82F6"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span
        className={`font-display font-bold text-sm tracking-[-0.02em] ${
          light ? "text-white" : "text-[#090909]"
        }`}
      >
        TRADECHECK AI
      </span>
    </span>
  );
}

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);

  const navLinks = [
    { href: "#scene-b", label: "Discrepancies", filmProgress: 0.22 },
    { href: "#scene-c", label: "Checks", filmProgress: 0.49 },
    { href: "#product", label: "Workspace" },
    { href: "#how-it-works", label: "Workflow" },
  ];

  const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string, filmProgress?: number) => {
    if (filmProgress !== undefined && typeof window !== "undefined") {
      e.preventDefault();
      if (window.innerWidth >= 768) {
        const film = document.getElementById("trade-film");
        if (film) {
          const totalPinnedScroll = Math.max(0, film.offsetHeight - window.innerHeight);
          const targetTop = film.offsetTop + totalPinnedScroll * filmProgress;
          window.dispatchEvent(new CustomEvent("tc-scroll-to", { detail: { top: targetTop } }));
        }
      } else {
        const mobileId = href === "#scene-b" ? "mobile-act-2" : "mobile-act-3";
        document.getElementById(mobileId)?.scrollIntoView({ behavior: "smooth" });
      }
      setMobileOpen(false);
      return;
    }
    setMobileOpen(false);
  };

  return (
    <header className="fixed top-0 inset-x-0 z-50 bg-white/90 backdrop-blur-md border-b border-[#E2E5E8] text-[#090909]">
      <div className="max-w-[1360px] mx-auto px-5 sm:px-10 lg:px-14 h-16 sm:h-[68px] flex items-center justify-between gap-6">
        <Link
          href="/"
          className="shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]"
        >
          <TradeCheckBrandMark />
        </Link>

        <nav className="hidden lg:flex items-center gap-8 text-[13px] font-medium tracking-wide" aria-label="Primary">
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleAnchorClick(e, item.href, item.filmProgress)}
              className="text-[#475569] hover:text-[#090909] transition-colors"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden lg:flex items-center gap-4">
          <Link
            href="/signin"
            className="px-3 py-2 text-[13px] font-medium text-[#090909] hover:text-[#3B82F6] transition-colors"
          >
            Sign In
          </Link>
          <Link
            href="/app"
            className="group inline-flex items-center gap-2 px-5 py-2.5 bg-[#090909] hover:bg-[#123B58] text-white text-[13px] font-semibold tracking-wide transition-colors"
          >
            <span>Open Workspace</span>
            <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
          className="lg:hidden p-2 focus:outline-none text-[#090909]"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden bg-[#090909] text-white border-t border-white/10 px-6 py-6 space-y-4">
          {navLinks.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleAnchorClick(e, item.href, item.filmProgress)}
              className="block py-2 text-sm font-medium text-white/85 hover:text-white border-b border-white/10"
            >
              {item.label}
            </a>
          ))}
          <div className="pt-2 flex flex-col gap-3">
            <Link
              href="/signin"
              onClick={() => setMobileOpen(false)}
              className="w-full py-2.5 text-center border border-white/25 text-sm font-medium"
            >
              Sign In
            </Link>
            <Link
              href="/app"
              onClick={() => setMobileOpen(false)}
              className="w-full py-3 text-center bg-white text-[#090909] text-sm font-semibold"
            >
              Open Workspace
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
