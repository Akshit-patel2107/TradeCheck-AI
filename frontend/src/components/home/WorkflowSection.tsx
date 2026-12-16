"use client";

import React, { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

const STEPS = [
  {
    step: "01 — UPLOAD",
    description:
      "Bring your Letter of Credit, invoice, packing list and shipping documents into one workspace.",
    previewLabel: "Ingest & Classification",
    rows: [
      ["Letter of Credit", "LC-DE-2026-7712", "PDF · 3 pages"],
      ["Commercial Invoice", "INV-BPE-2026-8841", "PDF · 2 pages"],
      ["Packing List", "PL-BPE-2026-8841", "PDF · 1 page"],
      ["Bill of Lading", "MAEU99201482", "PDF · 1 page"],
    ],
  },
  {
    step: "02 — EXTRACT",
    description:
      "AI extracts important information, clauses, dates, amounts and quantities.",
    previewLabel: "Structured Field Evidence",
    rows: [
      ["Beneficiary", "Bharat Precision Exports", "Page 1 · LC"],
      ["Invoice Total", "USD 48,500.00", "Page 1 · CI"],
      ["Net / Gross Weight", "4,000 kg / 4,250 kg", "Page 1 · PL"],
      ["On-Board Date", "2026-12-02", "Page 1 · B/L"],
    ],
  },
  {
    step: "03 — CROSS-CHECK",
    description:
      "Compare information across documents and identify inconsistencies.",
    previewLabel: "Deterministic Normalization",
    rows: [
      ["Invoice Amount vs LC Max", "48,500 <= 50,000", "MATCHED"],
      ["Goods Quantity (CI vs PL)", "1,000 vs 950 units", "MISMATCH"],
      ["Discharge Port (CI vs B/L)", "Hamburg vs Rotterdam", "MISMATCH"],
      ["Shipment Date vs LC Limit", "Dec 02 > Nov 25", "EXCEEDED"],
    ],
  },
  {
    step: "04 — REVIEW",
    description:
      "Receive an evidence-backed discrepancy report with explanations and suggested corrections for human review.",
    previewLabel: "Correction Workflow",
    rows: [
      ["Resolution Status", "Correction Suggested", "Documentation Team"],
      ["Source Provenance", "Page & Line Quoted", "Audit Preserved"],
      ["Regulatory Context", "UCP 600 / EXIM Ref", "Verified Ruleset"],
      ["Export Output", "Downloadable PDF", "Human Sign-Off"],
    ],
  },
];

export function WorkflowSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);
  const ruleRefs = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        if (headerRef.current) {
          gsap.fromTo(
            headerRef.current,
            { y: 24, opacity: 0.15 },
            {
              y: 0,
              opacity: 1,
              ease: "none",
              scrollTrigger: {
                trigger: headerRef.current,
                start: "top 92%",
                end: "top 64%",
                scrub: 0.6,
              },
            }
          );
        }

        rowRefs.current.forEach((row, idx) => {
          if (!row) return;
          gsap.fromTo(
            row,
            { y: 26, opacity: 0.25 },
            {
              y: 0,
              opacity: 1,
              ease: "none",
              scrollTrigger: {
                trigger: row,
                start: "top 92%",
                end: "top 66%",
                scrub: 0.6,
              },
            }
          );
          const rule = ruleRefs.current[idx];
          if (rule) {
            gsap.fromTo(
              rule,
              { scaleX: 0 },
              {
                scaleX: 1,
                ease: "none",
                scrollTrigger: {
                  trigger: row,
                  start: "top 92%",
                  end: "top 70%",
                  scrub: 0.6,
                },
              }
            );
          }
        });
      }, sectionRef);
      return () => ctx.revert();
    });
    return () => mm.revert();
  }, []);

  return (
    <section
      id="how-it-works"
      ref={sectionRef}
      aria-label="How TradeCheck AI Works"
      className="bg-[#FFFFFF] text-[#090909] py-20 sm:py-28 border-t border-[#E2E5E8]"
    >
      <div className="max-w-[1360px] mx-auto px-5 sm:px-10 lg:px-14 space-y-14 sm:space-y-20">
        <div ref={headerRef} id="intelligence" className="max-w-4xl space-y-4 will-change-transform">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#475569]">
            WORKFLOW ARCHITECTURE
          </p>
          <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(2.2rem,5.2vw,4.8rem)] text-[#090909]">
            FROM DOCUMENTS
            <br />
            TO DECISIONS.
          </h2>
        </div>

        <div className="border-b border-[#E2E5E8]">
          {STEPS.map((item, idx) => (
            <div key={item.step} className="relative">
              <div
                ref={(el) => {
                  ruleRefs.current[idx] = el;
                }}
                aria-hidden="true"
                className="h-px bg-[#090909]/25 origin-left will-change-transform"
              />
              <div
                ref={(el) => {
                  rowRefs.current[idx] = el;
                }}
                className="py-10 sm:py-14 grid lg:grid-cols-12 gap-8 lg:gap-12 items-start will-change-transform"
              >
              <div className="lg:col-span-5 space-y-3">
                <p className="font-mono text-xs font-semibold uppercase tracking-[0.16em] text-[#123B58]">
                  {item.step}
                </p>
                <p className="text-base sm:text-lg text-[#090909] leading-relaxed font-normal">
                  {item.description}
                </p>
              </div>

              <div className="lg:col-span-7 border border-[#E2E5E8] bg-[#F2F3F3]/40">
                <div className="px-4 py-2.5 bg-[#F2F3F3] border-b border-[#E2E5E8] font-mono text-[11px] uppercase tracking-wider text-[#475569]">
                  {item.previewLabel}
                </div>
                <div className="divide-y divide-[#E2E5E8] bg-[#FFFFFF]">
                  {item.rows.map(([col1, col2, col3]) => (
                    <div
                      key={col1}
                      className="px-4 py-2.5 grid grid-cols-12 gap-2 items-center text-xs"
                    >
                      <span className="col-span-5 text-[#475569] truncate">{col1}</span>
                      <span className="col-span-4 font-mono text-[#090909] truncate">{col2}</span>
                      <span
                        className={`col-span-3 text-right font-mono text-[11px] ${
                          col3 === "MISMATCH" || col3 === "EXCEEDED"
                            ? "text-[#090909] font-semibold underline decoration-[#3B82F6] underline-offset-4"
                            : "text-[#123B58]"
                        }`}
                      >
                        {col3}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
