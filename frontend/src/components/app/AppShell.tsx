"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  Building2,
  ClipboardList,
  Coins,
  FileCheck2,
  FileText,
  FolderKanban,
  Globe2,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Plus,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  Ship,
  Sliders,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { TradeCheckLogo } from "@/components/marketing/Navbar";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

const NAV_ITEMS = [
  { label: "Command Centre", href: "/app", icon: LayoutDashboard },
  { label: "MUSAFIR AI Voice", href: "/app/musafir", icon: Mic },
  { label: "Trade & HS Intel", href: "/app/intelligence", icon: Globe2 },
  { label: "Buyers & Suppliers", href: "/app/counterparties", icon: UserCheck },
  { label: "Transactions", href: "/app/transactions", icon: FolderKanban },
  { label: "Documents", href: "/app/documents", icon: FileText },
  { label: "Verification", href: "/app/verification", icon: ShieldAlert },
  { label: "LC Intelligence", href: "/app/lc", icon: Landmark },
  { label: "Compliance", href: "/app/compliance", icon: Scale },
  { label: "Shipments", href: "/app/shipments", icon: Ship },
  { label: "Finance & Profit", href: "/app/finance", icon: Coins },
  { label: "Risk, Claims & Tasks", href: "/app/operations", icon: ClipboardList },
  { label: "Reports", href: "/app/reports", icon: FileCheck2 },
  { label: "Analytics", href: "/app/analytics", icon: BarChart3 },
  { label: "Team", href: "/app/team", icon: Users },
  { label: "Settings", href: "/app/settings", icon: Settings },
  { label: "Admin", href: "/app/admin", icon: Sliders },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const qc = useQueryClient();
  const { user, organisations, activeOrg, loading, switchOrganisation, refreshMe, logout } = useAuth();

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [newOrgModal, setNewOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgIec, setNewOrgIec] = useState("");
  const [newOrgError, setNewOrgError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/signin");
    }
  }, [loading, user, router]);

  const { data: notifications = [] } = useQuery<NotificationItem[]>({
    queryKey: ["notifications", activeOrg?.id],
    queryFn: () => apiFetch<NotificationItem[]>("/notifications"),
    enabled: Boolean(user && activeOrg),
  });

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const handleGlobalSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    router.push(q ? `/app/transactions?search=${encodeURIComponent(q)}` : "/app/transactions");
  };

  const handleCreateOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setNewOrgError(null);
    try {
      const created = await apiFetch<{ id: string }>("/organisations", {
        method: "POST",
        body: JSON.stringify({ name: newOrgName.trim(), country: "India", iec_code: newOrgIec.trim() || null }),
      });
      await refreshMe();
      switchOrganisation(created.id);
      setNewOrgName("");
      setNewOrgIec("");
      setNewOrgModal(false);
      qc.invalidateQueries();
    } catch (err) {
      setNewOrgError(err instanceof Error ? err.message : "Could not create organisation.");
    }
  };

  const markNotifRead = async (id: string) => {
    try {
      await apiFetch(`/notifications/${id}/read`, { method: "PATCH" });
      qc.invalidateQueries({ queryKey: ["notifications", activeOrg?.id] });
    } catch {
      // keep UI usable on transient failure
    }
  };

  if (loading || !user) {
    return (
      <div className="min-h-screen bg-[#F5F7F8] flex items-center justify-center">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-[#168C85] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#738091]">Loading TradeCheck Workspace...</p>
        </div>
      </div>
    );
  }

  if (pathname === "/app/musafir") {
    return <div className="min-h-[100dvh] w-full">{children}</div>;
  }

  return (
    <div className="min-h-screen bg-[#F5F7F8] flex text-[#233244]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#10263B]/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-white border-r border-[#E2E8ED] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#E2E8ED]">
          <Link href="/app">
            <TradeCheckLogo />
          </Link>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-[#738091]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.filter((item) => {
            if (item.href !== "/app/admin") return true;
            return user.is_super_admin || activeOrg?.role === "org_owner" || activeOrg?.role === "org_admin";
          }).map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/app"
                ? pathname === "/app"
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setSidebarOpen(false)}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-[13px] font-semibold transition-colors ${
                  active
                    ? "bg-[#E8F4F0] text-[#14283D] border border-[#168C85]/25"
                    : "text-[#738091] hover:bg-[#F5F7F8] hover:text-[#14283D]"
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? "text-[#168C85]" : "text-[#738091]"}`} />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#E2E8ED] text-xs">
          <div className="p-3 rounded-lg bg-[#F5F7F8] border border-[#E2E8ED]">
            <p className="font-bold text-[#14283D] truncate">{activeOrg?.name || "Organisation"}</p>
            <p className="text-[11px] text-[#738091] mt-0.5 capitalize">
              Role: {(activeOrg?.role || "member").replace(/_/g, " ")} · {activeOrg?.plan_tier || "FREE"}
            </p>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-[#E2E8ED] px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#E2E8ED] text-[#233244]"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <form onSubmit={handleGlobalSearch} className="relative max-w-md w-full hidden sm:block">
              <Search className="w-4 h-4 text-[#738091] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions, buyers, sellers, or references..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E2E8ED] bg-[#F5F7F8] text-xs focus:outline-none focus:bg-white focus:border-[#168C85]"
              />
            </form>
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className="sm:hidden p-2 rounded-lg border border-[#E2E8ED] text-[#233244]"
              aria-label="Search transactions"
            >
              <Search className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {/* Organisation Switcher */}
            <div className="relative flex items-center gap-1">
              <Building2 className="w-4 h-4 text-[#168C85] hidden md:block" />
              <select
                aria-label="Select Organisation"
                value={activeOrg?.id || ""}
                onChange={(e) => {
                  switchOrganisation(e.target.value);
                  qc.invalidateQueries();
                }}
                className="text-xs font-semibold bg-[#F5F7F8] border border-[#E2E8ED] rounded-lg px-2.5 py-1.5 text-[#14283D] max-w-[160px] truncate"
              >
                {organisations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setNewOrgModal(true)}
                title="Create new organisation"
                className="p-1.5 rounded-lg border border-[#E2E8ED] hover:bg-[#F5F7F8] text-[#14283D]"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-[#E2E8ED] hover:bg-[#F5F7F8] text-[#233244]"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#C84F55] text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 bg-white border border-[#E2E8ED] rounded-xl shadow-lg p-3 z-50">
                  <div className="flex items-center justify-between pb-2 border-b border-[#E2E8ED]">
                    <span className="text-xs font-bold text-[#14283D]">Notifications</span>
                    <button type="button" onClick={() => setNotifOpen(false)} className="text-xs text-[#738091]">
                      Close
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#E2E8ED]">
                    {notifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#738091]">No notifications yet.</p>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className={`py-2.5 text-xs ${n.is_read ? "opacity-60" : ""}`}>
                          {n.link ? (
                            <Link
                              href={n.link}
                              onClick={() => {
                                if (!n.is_read) void markNotifRead(n.id);
                                setNotifOpen(false);
                              }}
                              className="block hover:text-[#168C85]"
                            >
                              <p className="font-semibold text-[#14283D]">{n.title}</p>
                              <p className="text-[#738091] mt-0.5">{n.message}</p>
                            </Link>
                          ) : (
                            <>
                              <p className="font-semibold text-[#14283D]">{n.title}</p>
                              <p className="text-[#738091] mt-0.5">{n.message}</p>
                            </>
                          )}
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => markNotifRead(n.id)}
                              className="mt-1 text-[11px] font-semibold text-[#168C85]"
                            >
                              Mark read
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Help */}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="p-2 rounded-lg border border-[#E2E8ED] hover:bg-[#F5F7F8] text-[#233244]"
              aria-label="Help"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            {/* User Profile + Logout */}
            <div className="flex items-center gap-2 pl-2 border-l border-[#E2E8ED]">
              <div className="hidden md:block text-right">
                <p className="text-xs font-bold text-[#14283D] leading-none">{user.full_name}</p>
                <p className="text-[11px] text-[#738091] mt-0.5">{user.email}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                className="p-2 rounded-lg border border-[#E2E8ED] hover:bg-[#C84F55]/10 hover:text-[#C84F55] text-[#738091] transition-colors"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Page Body */}
        {mobileSearchOpen && (
          <div className="sm:hidden bg-white border-b border-[#E2E8ED] px-4 py-2.5">
            <form
              onSubmit={(e) => {
                handleGlobalSearch(e);
                setMobileSearchOpen(false);
              }}
              className="relative"
            >
              <Search className="w-4 h-4 text-[#738091] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions, buyers, references..."
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[#E2E8ED] bg-[#F5F7F8] text-xs focus:outline-none focus:bg-white focus:border-[#168C85]"
              />
            </form>
          </div>
        )}
        <main className="flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-24 max-w-[1440px] w-full mx-auto">
          {!user.email_verified && (
            <div className="mb-4 px-4 py-2.5 rounded-xl bg-[#D69B36]/12 border border-[#D69B36]/35 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A5B0C]">
              <span>Your work email ({user.email}) is not verified yet.</span>
              <Link href="/verify-email" className="font-bold underline hover:text-[#14283D]">
                Verify Email Now →
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Floating MUSAFIR AI Assistant Entry Point (Workspace Only) */}
      {pathname !== "/app/musafir" && (
        <Link
          href="/app/musafir"
          title="Open MUSAFIR AI Voice & Trade Companion"
          className="fixed bottom-5 right-5 z-40 group flex items-center gap-2.5 bg-[#090909] hover:bg-[#123B58] text-white pl-1.5 pr-4 py-1.5 rounded-full shadow-lg border border-white/15 transition-all"
        >
          <img
            src="/assets/musafir-avatar.jpg"
            alt="MUSAFIR AI"
            className="w-9 h-9 rounded-full object-cover object-top border border-[#3B82F6]"
          />
          <div className="text-left">
            <p className="text-[11px] font-bold leading-none">MUSAFIR AI</p>
            <p className="text-[10px] text-[#AAB5BE] mt-0.5">Voice · EN / HI / GU</p>
          </div>
        </Link>
      )}

      {/* Create Organisation Modal */}
      {newOrgModal && (
        <div className="fixed inset-0 z-50 bg-[#14283D]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full border border-[#E2E8ED] shadow-xl p-6">
            <h3 className="text-base font-bold text-[#14283D]">Create New Organisation</h3>
            <p className="text-xs text-[#738091] mt-1">Each organisation maintains isolated transactions, documents, and audit trails.</p>
            <form onSubmit={handleCreateOrg} className="mt-4 space-y-3">
              {newOrgError && <div className="p-2.5 rounded bg-[#C84F55]/10 text-xs text-[#C84F55]">{newOrgError}</div>}
              <div>
                <label className="block text-xs font-semibold mb-1">Organisation Name *</label>
                <input
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED] text-sm"
                  placeholder="Mumbai Agro Exports Pvt Ltd"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">DGFT IEC Code (Optional)</label>
                <input
                  value={newOrgIec}
                  onChange={(e) => setNewOrgIec(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-[#E2E8ED] text-sm font-mono uppercase"
                  placeholder="AABCM1234F"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setNewOrgModal(false)} className="px-4 py-2 text-xs font-semibold rounded-lg border border-[#E2E8ED]">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#168C85] text-white">
                  Create Organisation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Help Drawer / Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 bg-[#14283D]/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-lg w-full border border-[#E2E8ED] shadow-xl p-6 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#14283D]">TradeCheck AI Workflow Guide</h3>
              <button type="button" onClick={() => setHelpOpen(false)} className="text-xs text-[#738091]">Close</button>
            </div>
            <ol className="list-decimal list-inside space-y-2 text-xs text-[#233244]">
              <li><strong>Create a Transaction</strong> (or load the clearly labelled Synthetic Demo Workspace).</li>
              <li><strong>Upload Trade Documents</strong> (PDF, JPG, PNG, TIFF). Native PDFs extract immediately; review or override categories anytime.</li>
              <li><strong>Inspect Extracted Fields</strong> and manually correct any ambiguous values while preserving original extraction history.</li>
              <li><strong>Run Verification</strong> to trigger Cross-Document, LC Consistency, and India EXIM checks.</li>
              <li><strong>Resolve Discrepancies &amp; Export PDF</strong> Verification Reports for your documentation team.</li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
