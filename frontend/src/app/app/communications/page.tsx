"use client";

import React from "react";
import { ListPageHeader } from "@/components/app/ui";
import { TradeCommunicationPanel } from "@/components/transactions/TradeCommunicationPanel";

export default function CommunicationsPage() {
  return (
    <div className="space-y-6">
      <ListPageHeader
        breadcrumb="Trade Communication Centre"
        title="Trade Communication Centre"
        description="Draft audit-ready buyer, supplier, CHA, freight forwarder, and carrier notifications anchored to live discrepancies & LC terms."
      />
      <TradeCommunicationPanel />
    </div>
  );
}
