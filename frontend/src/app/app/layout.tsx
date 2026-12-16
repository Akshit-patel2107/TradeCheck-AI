"use client";

import React from "react";
import "@/styles/app-interior.css";
import { AppShell } from "@/components/app/AppShell";

export default function AppSectionLayout({ children }: { children: React.ReactNode }) {
  return (
    <div data-tc-app="true" className="min-h-[100dvh]">
      <AppShell>{children}</AppShell>
    </div>
  );
}
