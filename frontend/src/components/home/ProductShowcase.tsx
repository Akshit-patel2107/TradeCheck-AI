"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { ArrowRight, CheckCircle2, FileText, ShieldAlert } from "lucide-react";

gsap.registerPlugin(ScrollTrigger);

type TabId = "upload" | "extract" | "compare" | "report";

const DEMO_DOCS = [
  { name: "Commercial_Invoice_BPE-2026-8841.pdf", category: "Commercial Invoice", pages: 2, status: "Extracted" },
  { name: "Packing_List_BPE-2026-8841.pdf", category: "Packing List", pages: 1, status: "Extracted" },
  { name: "Bill_of_Lading_MAEU-992014.pdf", category: "Bill of Lading", pages: 1, status: "Extracted" },
  { name: "Letter_of_Credit_LC-DE-2026-7712.pdf", category: "Letter of Credit", pages: 3, status: "Extracted" },
];

const DEMO_FIELDS = [
  { group: "Parties", label: "Exporter", value: "Bharat Precision Exports Pvt. Ltd., Pune", doc: "Commercial Invoice", page: "Page 1" },
  { group: "Commercial", label: "Invoice Amount", value: "USD 48,500.00 (1,000 units @ USD 48.50)", doc: "Commercial Invoice", page: "Page 1" },
  { group: "Product", label: "HS Classification", value: "73072100 · Stainless Steel Flanges 316L", doc: "Commercial Invoice", page: "Page 1" },
  { group: "LC Terms", label: "Latest Shipment Date", value: "2026-11-25 (LC-DE-2026-7712)", doc: "Letter of Credit", page: "Page 2" },
];

const DEMO_DISCREPANCIES = [
  {
    severity: "CRITICAL",
    field: "Latest Shipment Date",
    docA: "Bill of Lading: On-Board Date 2026-12-02",
    docB: "Letter of Credit: Latest Shipment 2026-11-25",
    action: "Request LC shipment date amendment or verify bill of lading date prior to bank presentation.",
  },
  {
    severity: "CRITICAL",
    field: "Port of Discharge",
    docA: "Bill of Lading: Rotterdam, Netherlands",
    docB: "LC & Commercial Invoice: Hamburg, Germany",
    action: "Confirm carrier routing and issue corrected B/L port of discharge.",
  },
  {
    severity: "HIGH",
    field: "Quantity & Package Count",
    docA: "Packing List: 950 units / 38 cartons",
    docB: "Commercial Invoice: 1,000 units / 40 cartons",
    action: "Reconcile dispatched quantity and carton count across exporter & warehouse records.",
  },
];

export function ProductShowcase() {
  const [activeTab, setActiveTab] = useState<TabId>("compare");
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mm = gsap.matchMedia();
    mm.add("(prefers-reduced-motion: no-preference)", () => {
      const ctx = gsap.context(() => {
        if (headerRef.current) {
          gsap.fromTo(
            headerRef.current,
            { y: 26, opacity: 0.15 },
            {
              y: 0,
              opacity: 1,
              ease: "none",
              scrollTrigger: {
                trigger: headerRef.current,
                start: "top 92%",
                end: "top 62%",
                scrub: 0.6,
              },
            }
          );
        }
        if (frameRef.current) {
          gsap.fromTo(
            frameRef.current,
            { y: 36, opacity: 0.25 },
            {
              y: 0,
              opacity: 1,
              ease: "none",
              scrollTrigger: {
                trigger: frameRef.current,
                start: "top 94%",
                end: "top 58%",
                scrub: 0.6,
              },
            }
          );
        }
      }, sectionRef);
      return () => ctx.revert();
    });
    return () => mm.revert();
  }, []);

  const tabs: { id: TabId; label: string }[] = [
    { id: "upload", label: "01 · Uploaded Files" },
    { id: "extract", label: "02 · Extracted Fields" },
    { id: "compare", label: "03 · Discrepancy Review" },
    { id: "report", label: "04 · Compliance Report" },
  ];

  return (
    <section
      id="product"
      ref={sectionRef}
      aria-label="TradeCheck AI Product Workspace"
      className="bg-[#FFFFFF] text-[#090909] py-24 sm:py-32 border-t border-[#E2E5E8]"
    >
      <div className="max-w-[1360px] mx-auto px-5 sm:px-10 lg:px-14 space-y-12 sm:space-y-16">
        <div ref={headerRef} className="grid lg:grid-cols-12 gap-8 items-end will-change-transform">
          <div className="lg:col-span-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#123B58] mb-3">
              THE WORKSPACE
            </p>
            <h2 className="font-display font-bold uppercase tracking-[-0.03em] leading-[0.95] text-[clamp(2rem,4.6vw,4.1rem)] text-[#090909]">
              DOCUMENT INTELLIGENCE.
              <br />
              BUILT FOR GLOBAL TRADE.
            </h2>
          </div>
          <div className="lg:col-span-4 space-y-4">
            <p className="text-sm sm:text-base text-[#475569] leading-relaxed">
              TradeCheck AI transforms disconnected trade documents into an explainable, structured compliance review.
            </p>
            <Link
              href="/app"
              className="group inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#090909] hover:text-[#3B82F6] transition-colors"
            >
              <span>Launch Live Application</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </Link>
          </div>
        </div>

        {/* Interactive Enterprise Review Frame */}
        <div ref={frameRef} className="border border-[#E2E5E8] bg-[#F2F3F3]/45 will-change-transform">
          {/* Workspace Header Strip */}
          <div className="bg-[#FFFFFF] border-b border-[#E2E5E8] px-5 sm:px-7 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono text-xs font-semibold text-[#090909]">
                  TXN · BPE-EXP-2026-001
                </span>
                <span className="px-2 py-0.5 bg-[#071B2C] text-white font-mono text-[10px] uppercase tracking-wider">
                  Sample Workflow Structure
                </span>
              </div>
              <p className="text-xs text-[#475569]">
                Nhava Sheva (INNSA) → Hamburg (DEHAM) · CIF Hamburg · USD 48,500.00
              </p>
            </div>
            <Link
              href="/app/transactions"
              className="inline-flex items-center gap-2 bg-[#090909] hover:bg-[#123B58] text-white px-4 py-2 text-xs font-semibold uppercase tracking-wider w-fit transition-colors"
            >
              <span>Inspect in Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Tab Bar */}
          <div className="bg-[#FFFFFF] border-b border-[#E2E5E8] px-5 sm:px-7 flex overflow-x-auto no-scrollbar gap-6">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-3.5 text-xs font-mono uppercase tracking-wider whitespace-nowrap border-b-2 transition-colors ${
                    active
                      ? "border-[#090909] text-[#090909] font-semibold"
                      : "border-transparent text-[#64748B] hover:text-[#090909]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Tab Panel Content */}
          <div className="p-5 sm:p-8 bg-[#FFFFFF]">
            {activeTab === "upload" && (
              <div className="space-y-4">
                <p className="text-xs font-mono uppercase tracking-wider text-[#475569]">
                  Uploaded Trade Package (PDF / Image · Private Signed Storage)
                </p>
                <div className="border border-[#E2E5E8] divide-y divide-[#E2E5E8]">
                  {DEMO_DOCS.map((doc) => (
                    <div
                      key={doc.name}
                      className="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-3">
                        <FileText className="w-4 h-4 text-[#123B58] shrink-0" />
                        <span className="font-mono font-medium text-[#090909]">{doc.name}</span>
                      </div>
                      <div className="flex items-center gap-4 text-[#475569] font-mono">
                        <span>{doc.category}</span>
                        <span>{doc.pages} pg</span>
                        <span className="text-[#123B58] font-semibold">{doc.status}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "extract" && (
              <div className="space-y-4">
                <p className="text-xs font-mono uppercase tracking-wider text-[#475569]">
                  Structured Field Extraction with Source Evidence (Original Values Preserved)
                </p>
                <div className="border border-[#E2E5E8] overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F2F3F3] text-[#475569] font-mono uppercase">
                      <tr>
                        <th className="px-4 py-3 font-medium">Group</th>
                        <th className="px-4 py-3 font-medium">Field</th>
                        <th className="px-4 py-3 font-medium">Extracted Value</th>
                        <th className="px-4 py-3 font-medium">Source Document</th>
                        <th className="px-4 py-3 font-medium">Evidence</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E5E8]">
                      {DEMO_FIELDS.map((row) => (
                        <tr key={row.label}>
                          <td className="px-4 py-3 font-mono text-[#475569]">{row.group}</td>
                          <td className="px-4 py-3 font-semibold text-[#090909]">{row.label}</td>
                          <td className="px-4 py-3 text-[#090909]">{row.value}</td>
                          <td className="px-4 py-3 font-mono text-[#475569]">{row.doc}</td>
                          <td className="px-4 py-3 font-mono text-[#123B58]">{row.page}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {activeTab === "compare" && (
              <div className="space-y-4">
                <p className="text-xs font-mono uppercase tracking-wider text-[#475569]">
                  Cross-Document Discrepancy Findings (Rule Engine + Evidence Attribution)
                </p>
                <div className="border border-[#E2E5E8] divide-y divide-[#E2E5E8]">
                  {DEMO_DISCREPANCIES.map((item) => (
                    <div key={item.field} className="p-4 sm:p-5 grid lg:grid-cols-12 gap-4 items-start">
                      <div className="lg:col-span-3 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            item.severity === "CRITICAL"
                              ? "bg-[#090909] text-white"
                              : "bg-[#F2F3F3] text-[#090909] border border-[#E2E5E8]"
                          }`}
                        >
                          <ShieldAlert className="w-3 h-3" />
                          {item.severity}
                        </span>
                        <p className="text-sm font-semibold text-[#090909] pt-1">{item.field}</p>
                      </div>
                      <div className="lg:col-span-5 font-mono text-xs space-y-1 text-[#090909]">
                        <p>{item.docA}</p>
                        <p className="text-[#475569]">{item.docB}</p>
                      </div>
                      <div className="lg:col-span-4 text-xs text-[#475569] leading-relaxed">
                        <span className="font-mono uppercase text-[10px] text-[#123B58] block mb-1">
                          Recommended Action
                        </span>
                        {item.action}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeTab === "report" && (
              <div className="grid md:grid-cols-12 gap-6 items-start">
                <div className="md:col-span-7 space-y-4">
                  <p className="font-mono text-xs uppercase tracking-wider text-[#123B58]">
                    Structured Compliance Report · Human Review Summary
                  </p>
                  <p className="text-sm text-[#475569] leading-relaxed">
                    Every verification generates an audit-referenced PDF report detailing documents analysed, side-by-side field comparisons, severity classification, India EXIM / LC rule provenance, and explicit human-review limitations.
                  </p>
                  <div className="space-y-2 pt-2 text-xs text-[#090909]">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#3B82F6]" />
                      <span>Preserves original extracted fields separately from manual user corrections</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#3B82F6]" />
                      <span>Prepared as a pre-submission decision support record for human review</span>
                    </div>
                  </div>
                </div>
                <div className="md:col-span-5 border border-[#E2E5E8] bg-[#F2F3F3]/60 p-5 space-y-3 font-mono text-xs">
                  <div className="flex justify-between border-b border-[#E2E5E8] pb-2">
                    <span className="text-[#475569]">REPORT REF</span>
                    <span className="font-semibold text-[#090909]">TC-RPT-2026-001</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">DOCUMENTS ANALYSED</span>
                    <span>4 PDFs (7 pages)</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">CRITICAL DISCREPANCIES</span>
                    <span>2 Flagged</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[#475569]">EXIM &amp; LC SCOPE</span>
                    <span>DGFT / CBIC / UCP 600 Ref</span>
                  </div>
                  <div className="pt-2 border-t border-[#E2E5E8]">
                    <Link
                      href="/app/reports"
                      className="inline-flex items-center gap-1.5 text-[#090909] hover:text-[#3B82F6] font-semibold"
                    >
                      <span>Open Reports Module</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
