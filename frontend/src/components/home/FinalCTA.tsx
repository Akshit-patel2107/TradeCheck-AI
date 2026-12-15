"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { TradeCheckBrandMark } from "@/components/Navbar";

type PolicyDoc = "contact" | "privacy" | "terms" | null;

export function FinalCTA() {
  const [modalDoc, setModalDoc] = useState<PolicyDoc>(null);

  return (
    <>
      <section
        aria-label="Final Call to Action"
        className="bg-[#FFFFFF] text-[#090909] pt-20 sm:pt-28"
      >
        <div className="bg-[#090909] text-white py-24 sm:py-32">
          <div className="max-w-[1360px] mx-auto px-5 sm:px-10 lg:px-14 space-y-10">
            <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(2.2rem,5.4vw,4.9rem)]">
              BEFORE THE BANK
              <br />
              FINDS THE DISCREPANCY.
              <br />
              <span className="text-[#3B82F6]">TRADECHECK AI DOES.</span>
            </h2>

            <p className="text-sm sm:text-lg text-[#AAB5BE] max-w-2xl leading-relaxed">
              Review your trade documents. Understand potential discrepancies. Move towards submission with greater confidence.
            </p>

            <div className="flex flex-wrap items-center gap-4 pt-2">
              <Link
                href="/app"
                className="group inline-flex items-center gap-2.5 bg-white text-[#090909] hover:bg-[#F2F3F3] px-7 py-4 text-xs sm:text-sm font-semibold uppercase tracking-wider transition-colors"
              >
                <span>EXPLORE TRADECHECK AI</span>
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex items-center gap-2 border border-white/30 text-white hover:border-white px-7 py-4 text-xs sm:text-sm font-semibold uppercase tracking-wider transition-colors"
              >
                <span>SEE HOW IT WORKS</span>
              </a>
            </div>
          </div>
        </div>
      </section>

      <footer className="bg-[#090909] text-[#AAB5BE] border-t border-white/10">
        <div className="max-w-[1360px] mx-auto px-5 sm:px-10 lg:px-14 py-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <TradeCheckBrandMark light />
            <p className="text-xs text-[#AAB5BE]">
              From document verification to trade readiness.
            </p>
          </div>

          <nav
            aria-label="Footer Navigation"
            className="flex flex-wrap items-center gap-6 text-xs uppercase tracking-wider"
          >
            <a href="#product" className="hover:text-white transition-colors">
              Product
            </a>
            <a href="#how-it-works" className="hover:text-white transition-colors">
              How It Works
            </a>
            <a href="#intelligence" className="hover:text-white transition-colors">
              Features
            </a>
            <button
              type="button"
              onClick={() => setModalDoc("contact")}
              className="hover:text-white transition-colors uppercase"
            >
              Contact
            </button>
            <button
              type="button"
              onClick={() => setModalDoc("privacy")}
              className="hover:text-white transition-colors uppercase"
            >
              Privacy
            </button>
            <button
              type="button"
              onClick={() => setModalDoc("terms")}
              className="hover:text-white transition-colors uppercase"
            >
              Terms
            </button>
          </nav>
        </div>
      </footer>

      {modalDoc && (
        <div className="fixed inset-0 z-[70] bg-[#090909]/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white text-[#090909] max-w-lg w-full border border-[#E2E5E8] p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[#E2E5E8] pb-3">
              <h3 className="font-display text-sm font-bold uppercase tracking-wider">
                {modalDoc === "contact"
                  ? "Contact TradeCheck AI"
                  : modalDoc === "privacy"
                  ? "Privacy & Document Isolation"
                  : "Terms of Review & Responsibility"}
              </h3>
              <button type="button" onClick={() => setModalDoc(null)} aria-label="Close modal">
                <X className="w-4 h-4 text-[#475569] hover:text-[#090909]" />
              </button>
            </div>
            {modalDoc === "contact" && (
              <div className="text-sm text-[#475569] space-y-2 leading-relaxed">
                <p>
                  Sign in to the workspace or create an account to evaluate documents directly in the TradeCheck AI platform.
                </p>
                <div className="pt-2 flex gap-3">
                  <Link href="/signup" className="bg-[#090909] text-white px-4 py-2 text-xs font-semibold uppercase tracking-wider">
                    Create Workspace
                  </Link>
                  <Link href="/signin" className="border border-[#E2E5E8] text-[#090909] px-4 py-2 text-xs font-semibold uppercase tracking-wider">
                    Sign In
                  </Link>
                </div>
              </div>
            )}
            {modalDoc === "privacy" && (
              <p className="text-sm text-[#475569] leading-relaxed">
                Uploaded trade documents are stored in private organisation-isolated storage and accessed through signed, scoped workspace endpoints. Cross-organisation access is strictly blocked.
              </p>
            )}
            {modalDoc === "terms" && (
              <p className="text-sm text-[#475569] leading-relaxed">
                TradeCheck AI provides pre-submission discrepancy detection and documentation review support for human decision-making. Verification reports do not constitute bank approval or government customs clearance certificates.
              </p>
            )}
          </div>
        </div>
      )}
    </>
  );
}
