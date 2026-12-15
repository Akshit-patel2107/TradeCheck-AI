import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";

export const metadata: Metadata = {
  title: "TradeCheck AI — From Document Verification to Trade Readiness",
  description:
    "TradeCheck AI reads, cross-checks and explains every discrepancy in your trade documents, before freight reaches the gate.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="no-scrollbar">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&family=Unbounded:wght@700&display=swap"
        />
      </head>
      <body className="font-sans antialiased bg-[#F5F7FA] text-[#0A1A3A] no-scrollbar">
        <div className="tc-film-grain" aria-hidden="true" />
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
