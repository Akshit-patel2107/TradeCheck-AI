import Link from "next/link";

export const metadata = {
  title: "Terms of Use | TradeCheck AI",
};

export default function TermsOfUsePage() {
  return (
    <main className="min-h-screen bg-[#F5F7FA] text-[#0A1A3A] px-6 py-16">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-teal-700">
            TradeCheck AI · Terms &amp; Scope Notice
          </span>
          <Link href="/" className="text-xs font-semibold text-[#0A1A3A] hover:text-teal-700">
            Back to Home
          </Link>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">Terms of Use</h1>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">1. Advisory Scope — Not Bank or Customs Certification</h2>
          <p>
            TradeCheck AI provides automated pre-submission cross-document checks, LC feasibility analysis, amendment
            wording drafts, India EXIM reference checks, and risk scores. Outputs do not constitute official ICC
            UCP 600 examination approval, bank negotiation clearance, customs clearance, or legal advice.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">2. Human Verification Requirement</h2>
          <p>
            TradeCheck AI never automatically submits Letter of Credit amendments, alters official PDFs silently, or signs
            customs filings. Qualified trade finance professionals, exporters, and licensed customs house agents remain
            responsible for final review and execution.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">3. Third-Party Reference Sources</h2>
          <p>
            Regulatory references, HS guidance, freight estimates, and tariff figures are presented for pre-shipment
            decision support and must be verified against official DGFT, CBIC, ICEGATE, RBI, and counterparty bank records.
          </p>
        </section>
      </div>
    </main>
  );
}
