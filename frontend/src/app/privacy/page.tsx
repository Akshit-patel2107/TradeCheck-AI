import Link from "next/link";

export const metadata = {
  title: "Privacy Policy | TradeCheck AI",
};

export default function PrivacyPolicyPage() {
  return (
    <main className="min-h-screen bg-[#F5F7FA] text-[#0A1A3A] px-6 py-16">
      <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-8 sm:p-10 shadow-sm space-y-6">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-teal-700">
            TradeCheck AI · Legal &amp; Data Protection
          </span>
          <Link href="/" className="text-xs font-semibold text-[#0A1A3A] hover:text-teal-700">
            Back to Home
          </Link>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">Privacy Policy</h1>
        <p className="text-sm text-slate-600 leading-relaxed">
          TradeCheck AI processes uploaded commercial invoices, packing lists, transport documents, and Letters of
          Credit exclusively on behalf of the authenticated tenant organisation to perform pre-submission verification,
          compliance intelligence, and audit reporting.
        </p>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">1. Data Isolation &amp; Storage</h2>
          <p>
            Every trade transaction, extracted field, and report is scoped strictly by organisation identifier and
            authenticated role permissions. Original files are stored privately and served only via short-lived
            HMAC-signed URLs.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">2. AI Processing &amp; API Security</h2>
          <p>
            Server-side AI keys never leave backend infrastructure. Live voice sessions use short-lived single-use
            ephemeral tokens, and untrusted document strings are sanitized against prompt injection before LLM invocation.
          </p>
        </section>

        <section className="space-y-2 text-sm text-slate-700 leading-relaxed">
          <h2 className="font-semibold text-[#0A1A3A]">3. Audio &amp; Digital Human Rendering</h2>
          <p>
            Live microphone streams and Stork Live lip-sync audio operate strictly inside the active session in your
            browser after explicit permission. Audio is never retained for model training by TradeCheck AI.
          </p>
        </section>
      </div>
    </main>
  );
}
