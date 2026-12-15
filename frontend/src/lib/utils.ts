import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value?: number | null, currency = "USD") {
  if (value === null || value === undefined) return "—";
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toLocaleString()}`;
  }
}

export function formatDate(iso?: string | null) {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function severityBadgeClass(severity: string) {
  switch (severity?.toUpperCase()) {
    case "CRITICAL":
      return "bg-[#C84F55]/10 text-[#C84F55] border-[#C84F55]/30";
    case "HIGH":
      return "bg-[#D69B36]/15 text-[#A46F14] border-[#D69B36]/35";
    case "MEDIUM":
      return "bg-[#315C78]/12 text-[#203B56] border-[#315C78]/25";
    case "LOW":
      return "bg-[#168C85]/10 text-[#168C85] border-[#168C85]/25";
    default:
      return "bg-[#738091]/12 text-[#738091] border-[#738091]/25";
  }
}

export function statusBadgeClass(status: string) {
  const s = (status || "").toLowerCase();
  if (["verified_ready", "verified", "pass", "resolved", "completed", "processed"].includes(s)) {
    return "bg-[#31876B]/12 text-[#31876B] border-[#31876B]/30";
  }
  if (["action_required", "fail", "failed", "rejected", "escalated"].includes(s)) {
    return "bg-[#C84F55]/10 text-[#C84F55] border-[#C84F55]/30";
  }
  if (["review_required", "warning", "under_review", "in_review", "needs_ocr_review", "awaiting_confirmation"].includes(s)) {
    return "bg-[#D69B36]/15 text-[#9C6812] border-[#D69B36]/30";
  }
  return "bg-[#315C78]/10 text-[#315C78] border-[#DCE4E9]";
}
