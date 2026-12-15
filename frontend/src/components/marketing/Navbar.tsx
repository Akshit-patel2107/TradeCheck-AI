"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";

interface NavbarProps {
  onOpenDemoModal: () => void;
}

export function TradeCheckLogo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none">
      <svg width={compact ? "22" : "26"} height={compact ? "22" : "26"} viewBox="0 0 28 28" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="24" height="24" rx="6" fill={light ? "rgba(255,255,255,0.18)" : "#10263B"} />
        <path d="M7.5 9.5H20.5M14 9.5V19.5" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M16.5 16.5L18.5 18.5L22 14.5" stroke={light ? "#DCEDE8" : "#168C85"} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className={`font-bold tracking-[0.1em] ${compact ? "text-xs" : "text-sm"} ${light ? "text-white" : "text-[#10263B]"}`}>
        TradeCheck <span className={light ? "text-[#DCEDE8]" : "text-[#168C85]"}>AI</span>
      </span>
    </span>
  );
}

const NAV_DROPDOWNS = [
  {
    label: "Platform",
    href: "#storytelling",
    items: [
      { title: "Scroll Storytelling", desc: "End-to-end cargo to verification narrative", href: "#storytelling" },
      { title: "Interactive Preview", desc: "Inspect synthetic India→Germany workspace", href: "#showcase" },
    ],
  },
  {
    label: "Solutions",
    href: "#capabilities",
    items: [
      { title: "Cross-Document Engine", desc: "Invoice, Packing List, B/L, PO & LC", href: "#capabilities" },
      { title: "Guided Corrections", desc: "7-state human review & PDF reports", href: "#capabilities" },
    ],
  },
  {
    label: "India EXIM",
    href: "#india-exim",
    items: [
      { title: "DGFT & CBIC Rules", desc: "IEC & 8-digit ITC-HS consistency", href: "#india-exim" },
      { title: "ICEGATE & RBI", desc: "Shipping Bill & EDPMS readiness checks", href: "#india-exim" },
    ],
  },
  {
    label: "Security",
    href: "#security",
    items: [
      { title: "Organisation Isolation", desc: "Multi-tenant RLS & signed URLs", href: "#security" },
      { title: "Prompt Hardening", desc: "Untrusted document sanitization", href: "#security" },
    ],
  },
];

export function Navbar({ onOpenDemoModal }: NavbarProps) {
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 64);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed top-0 inset-x-0 z-50 pointer-events-none px-4 sm:px-6 lg:px-10 pt-4">
      <div
        className={`mx-auto transition-all duration-300 pointer-events-auto ${
          scrolled
            ? "max-w-6xl px-4 py-2 rounded-full bg-white/92 backdrop-blur-xl border border-[#DCE4E9] shadow-glass"
            : "max-w-[1380px] px-2 py-1"
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          {/* Brand Pill */}
          <Link
            href="/"
            className={`inline-flex items-center px-4 py-2 rounded-full transition-colors ${
              scrolled
                ? "bg-[#10263B] text-white"
                : "bg-[#168C85] text-white shadow-lg border border-white/25"
            }`}
          >
            <TradeCheckLogo light compact />
          </Link>

          {/* Segmented Translucent Center Pills (Reference 01 Signature) */}
          <nav className="hidden lg:flex items-center gap-2" aria-label="Primary">
            {NAV_DROPDOWNS.map((nav) => {
              const isOpen = openMenu === nav.label;
              return (
                <div
                  key={nav.label}
                  className="relative"
                  onMouseEnter={() => setOpenMenu(nav.label)}
                  onMouseLeave={() => setOpenMenu(null)}
                >
                  <a
                    href={nav.href}
                    className={`inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium transition-all border ${
                      scrolled
                        ? "bg-[#F3F6F7] hover:bg-[#E8F4F0] text-[#10263B] border-[#DCE4E9]"
                        : "bg-[#10263B]/45 hover:bg-[#10263B]/70 text-white/95 border-white/20 backdrop-blur-md"
                    }`}
                  >
                    <span>{nav.label}</span>
                    <ChevronDown className="w-3.5 h-3.5 opacity-70" />
                  </a>

                  {isOpen && (
                    <div className="absolute left-0 top-full pt-2 w-64">
                      <div className="rounded-2xl bg-white border border-[#DCE4E9] shadow-glass p-2 space-y-1">
                        {nav.items.map((item) => (
                          <a
                            key={item.title}
                            href={item.href}
                            onClick={() => setOpenMenu(null)}
                            className="block px-3 py-2.5 rounded-xl hover:bg-[#F3F6F7] transition-colors"
                          >
                            <p className="text-xs font-bold text-[#10263B]">{item.title}</p>
                            <p className="text-[11px] text-[#738091] mt-0.5">{item.desc}</p>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right Action Pills */}
          <div className="hidden lg:flex items-center gap-2">
            <Link
              href="/signin"
              className={`px-4 py-2 rounded-full text-xs font-semibold transition-colors border ${
                scrolled
                  ? "border-[#DCE4E9] text-[#10263B] hover:bg-[#F3F6F7]"
                  : "bg-[#10263B]/45 border-white/20 text-white hover:bg-[#10263B]/70 backdrop-blur-md"
              }`}
            >
              Sign In
            </Link>
            <button
              type="button"
              onClick={onOpenDemoModal}
              className="inline-flex items-center gap-2.5 pl-4 pr-1.5 py-1.5 rounded-full bg-white text-[#10263B] hover:bg-[#DCEDE8] text-xs font-bold shadow-lg border border-[#DCE4E9] transition-colors"
            >
              <span>Request Demo</span>
              <span className="w-6 h-6 rounded-full bg-[#168C85] text-white flex items-center justify-center">
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </button>
          </div>

          {/* Mobile Hamburger */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            className={`lg:hidden p-2.5 rounded-full border backdrop-blur-md ${
              scrolled ? "bg-white border-[#DCE4E9] text-[#10263B]" : "bg-[#10263B]/55 border-white/25 text-white"
            }`}
            aria-label="Toggle navigation menu"
          >
            {mobileOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        {/* Mobile Menu Drawer */}
        {mobileOpen && (
          <div className="lg:hidden mt-3 rounded-2xl bg-white border border-[#DCE4E9] shadow-glass p-4 space-y-2">
            {NAV_DROPDOWNS.map((nav) => (
              <a
                key={nav.label}
                href={nav.href}
                onClick={() => setMobileOpen(false)}
                className="block px-3 py-2 rounded-xl text-sm font-semibold text-[#10263B] hover:bg-[#F3F6F7]"
              >
                {nav.label}
              </a>
            ))}
            <div className="flex items-center gap-2 pt-2 border-t border-[#DCE4E9]">
              <Link
                href="/signin"
                className="flex-1 text-center py-2.5 rounded-full border border-[#DCE4E9] text-xs font-bold text-[#10263B]"
              >
                Sign In
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenDemoModal();
                }}
                className="flex-1 py-2.5 rounded-full bg-[#168C85] text-white text-xs font-bold"
              >
                Request Demo
              </button>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
