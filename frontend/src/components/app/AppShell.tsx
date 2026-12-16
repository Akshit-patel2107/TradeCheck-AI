"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  Bell,
  Building2,
  ChevronRight,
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
  PanelLeftClose,
  PanelLeftOpen,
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
import { accentBtnCls, BannerAlert, inputCls, secondaryBtnCls } from "@/components/app/ui";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

const NAV_GROUPS = [
  {
    group: "Overview",
    items: [
      { label: "Command Centre", href: "/app", icon: LayoutDashboard },
      { label: "MUSAFIR AI Voice", href: "/app/musafir", icon: Mic },
    ],
  },
  {
    group: "Trade & Documents",
    items: [
      { label: "Trade & HS Intel", href: "/app/intelligence", icon: Globe2 },
      { label: "Buyers & Suppliers", href: "/app/counterparties", icon: UserCheck },
      { label: "Transactions", href: "/app/transactions", icon: FolderKanban },
      { label: "Documents", href: "/app/documents", icon: FileText },
    ],
  },
  {
    group: "Verification & Ops",
    items: [
      { label: "Verification", href: "/app/verification", icon: ShieldAlert },
      { label: "LC Intelligence", href: "/app/lc", icon: Landmark },
      { label: "Compliance", href: "/app/compliance", icon: Scale },
      { label: "Shipments", href: "/app/shipments", icon: Ship },
      { label: "Risk, Claims & Tasks", href: "/app/operations", icon: ClipboardList },
    ],
  },
  {
    group: "Finance & Insights",
    items: [
      { label: "Finance & Profit", href: "/app/finance", icon: Coins },
      { label: "Reports", href: "/app/reports", icon: FileCheck2 },
      { label: "Analytics", href: "/app/analytics", icon: BarChart3 },
    ],
  },
];

const SECONDARY_ITEMS = [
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
  const [collapsed, setCollapsed] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [newOrgModal, setNewOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgIec, setNewOrgIec] = useState("");
  const [newOrgError, setNewOrgError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setCollapsed(localStorage.getItem("tc_sidebar_collapsed") === "1");
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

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

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem("tc_sidebar_collapsed", next ? "1" : "0");
      }
      return next;
    });
  };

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
      <div className="min-h-screen bg-[#F6F8FB] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-teal-600 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-slate-500">Loading TradeCheck Workspace...</p>
        </div>
      </div>
    );
  }

  if (pathname === "/app/musafir") {
    return <div className="min-h-[100dvh] w-full">{children}</div>;
  }

  const canAdmin = user.is_super_admin || activeOrg?.role === "org_owner" || activeOrg?.role === "org_admin";
  const initials = (user.full_name || user.email || "U")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");

  const renderNavLink = (item: { label: string; href: string; icon: React.ComponentType<{ className?: string }> }) => {
    const Icon = item.icon;
    const active =
      item.href === "/app"
        ? pathname === "/app"
        : pathname === item.href || pathname.startsWith(`${item.href}/`);
    return (
      <Link
        key={item.href}
        href={item.href}
        title={collapsed ? item.label : undefined}
        onClick={() => setSidebarOpen(false)}
        className={`group relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-all ${
          collapsed ? "justify-center" : ""
        } ${
          active
            ? "bg-slate-900 text-white shadow-sm"
            : "text-slate-600 hover:bg-slate-100/90 hover:text-slate-900"
        }`}
      >
        <Icon
          className={`h-4 w-4 shrink-0 transition-colors ${
            active ? "text-teal-400" : "text-slate-500 group-hover:text-slate-800"
          }`}
        />
        {!collapsed && <span className="truncate">{item.label}</span>}
        {collapsed && (
          <span className="pointer-events-none absolute left-full ml-2.5 hidden whitespace-nowrap rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white shadow-lg group-hover:lg:block z-50">
            {item.label}
          </span>
        )}
      </Link>
    );
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-950/35 backdrop-blur-[2px] lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 inset-y-0 left-0 z-50 h-[100dvh] bg-white border-r border-slate-200/85 flex flex-col transition-all duration-200 shrink-0 ${
          collapsed ? "lg:w-[72px] w-64" : "w-64"
        } ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}
      >
        {/* Brand + Collapse Toggle */}
        <div className={`h-14 px-3.5 flex items-center border-b border-slate-200/75 ${collapsed ? "justify-center" : "justify-between"}`}>
          {!collapsed && (
            <Link href="/app" className="min-w-0">
              <TradeCheckLogo />
            </Link>
          )}
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={toggleCollapsed}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Grouped Navigation */}
        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {NAV_GROUPS.map((grp) => (
            <div key={grp.group}>
              {!collapsed && (
                <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                  {grp.group}
                </p>
              )}
              <div className="space-y-0.5">{grp.items.map(renderNavLink)}</div>
            </div>
          ))}

          {/* Secondary Settings & Admin */}
          <div className="border-t border-slate-200/75 pt-3">
            {!collapsed && (
              <p className="px-2.5 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                Workspace
              </p>
            )}
            <div className="space-y-0.5">
              {SECONDARY_ITEMS.filter((item) => (item.href === "/app/admin" ? canAdmin : true)).map(renderNavLink)}
            </div>
          </div>
        </nav>

        {/* Active Organisation Footer */}
        <div className="p-2.5 border-t border-slate-200/75">
          {collapsed ? (
            <div
              title={`${activeOrg?.name || "Organisation"} (${activeOrg?.plan_tier || "FREE"})`}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 font-mono text-xs font-semibold text-slate-700"
            >
              {(activeOrg?.name || "T")[0]?.toUpperCase()}
            </div>
          ) : (
            <div className="rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-slate-900">{activeOrg?.name || "Organisation"}</p>
                <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-teal-700 border border-slate-200">
                  {activeOrg?.plan_tier || "FREE"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] capitalize text-slate-500 truncate">
                {(activeOrg?.role || "member").replace(/_/g, " ")}
              </p>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Command Bar */}
        <header className="h-14 bg-white/85 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>

            <form onSubmit={handleGlobalSearch} className="relative max-w-md w-full hidden sm:block">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions, buyers, LC refs..."
                className="w-full pl-8 pr-12 py-1.5 rounded-lg border border-slate-200/90 bg-slate-50/75 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:border-teal-600 focus:ring-2 focus:ring-teal-600/15 transition-all"
              />
              <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden md:inline-flex items-center rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                Ctrl K
              </kbd>
            </form>
            <button
              type="button"
              onClick={() => setMobileSearchOpen((v) => !v)}
              className="sm:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700"
              aria-label="Search transactions"
            >
              <Search className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5">
            {/* Organisation Switcher */}
            <div className="flex items-center gap-1">
              <div className="flex items-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-50/80 px-2 py-1">
                <Building2 className="w-3.5 h-3.5 text-teal-600 hidden md:block shrink-0" />
                <select
                  aria-label="Select Organisation"
                  value={activeOrg?.id || ""}
                  onChange={(e) => {
                    switchOrganisation(e.target.value);
                    qc.invalidateQueries();
                  }}
                  className="bg-transparent text-xs font-medium text-slate-800 max-w-[140px] sm:max-w-[175px] truncate focus:outline-none"
                >
                  {organisations.map((org) => (
                    <option key={org.id} value={org.id}>
                      {org.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => setNewOrgModal(true)}
                title="Create new organisation"
                aria-label="Create new organisation"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-red-600 text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="tc-enter absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-[0_12px_32px_-8px_rgba(15,23,42,0.16)] overflow-hidden z-50">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/70">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-slate-900">Activity &amp; Alerts</span>
                      {unreadCount > 0 && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
                          {unreadCount} unread
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => setNotifOpen(false)}
                      className="text-xs text-slate-500 hover:text-slate-800"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 px-4">
                    {notifications.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-500">All caught up — no notifications.</p>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className={`py-3 text-xs ${n.is_read ? "opacity-60" : ""}`}>
                          <div className="flex items-start justify-between gap-2">
                            {n.link ? (
                              <Link
                                href={n.link}
                                onClick={() => {
                                  if (!n.is_read) void markNotifRead(n.id);
                                  setNotifOpen(false);
                                }}
                                className="group block flex-1 hover:text-teal-700"
                              >
                                <p className="font-semibold text-slate-900 group-hover:text-teal-700">{n.title}</p>
                                <p className="text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                              </Link>
                            ) : (
                              <div className="flex-1">
                                <p className="font-semibold text-slate-900">{n.title}</p>
                                <p className="text-slate-600 mt-0.5 leading-relaxed">{n.message}</p>
                              </div>
                            )}
                            {!n.is_read && <span className="mt-1 h-2 w-2 rounded-full bg-teal-600 shrink-0" />}
                          </div>
                          {!n.is_read && (
                            <button
                              type="button"
                              onClick={() => markNotifRead(n.id)}
                              className="mt-1.5 text-[11px] font-semibold text-teal-700 hover:underline"
                            >
                              Mark as read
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
              className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition-colors"
              aria-label="Help"
            >
              <HelpCircle className="w-4 h-4" />
            </button>

            {/* User Profile + Logout */}
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="hidden md:flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#0A1A3A] text-[11px] font-semibold text-white">
                  {initials}
                </div>
                <div className="text-left leading-tight">
                  <p className="text-xs font-semibold text-slate-900">{user.full_name}</p>
                  <p className="text-[11px] text-slate-500">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Sign out"
                aria-label="Sign out"
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:border-red-200 hover:bg-red-50 hover:text-red-600 text-slate-500 transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Search Bar */}
        {mobileSearchOpen && (
          <div className="sm:hidden bg-white border-b border-slate-200 px-4 py-2.5">
            <form
              onSubmit={(e) => {
                handleGlobalSearch(e);
                setMobileSearchOpen(false);
              }}
              className="relative"
            >
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search transactions, buyers, references..."
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:bg-white focus:border-teal-600"
              />
            </form>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="tc-enter flex-1 p-4 pb-24 sm:p-6 sm:pb-24 lg:p-8 lg:pb-24 max-w-[1440px] w-full mx-auto">
          {!user.email_verified && (
            <div className="mb-5 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
              <span>Your work email ({user.email}) is pending verification.</span>
              <Link href="/verify-email" className="inline-flex items-center gap-1 font-semibold underline hover:text-slate-900">
                Verify Email Now <ChevronRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>

      {/* Floating MUSAFIR AI Assistant Pill */}
      {pathname !== "/app/musafir" && (
        <Link
          href="/app/musafir"
          title="Open MUSAFIR AI Voice & Trade Companion"
          className="fixed bottom-5 right-5 z-40 group flex items-center gap-2.5 rounded-full bg-[#0A1A3A] hover:bg-[#132B59] text-white pl-1.5 pr-4 py-1.5 shadow-[0_12px_28px_-6px_rgba(10,26,58,0.45)] border border-white/10 transition-all hover:-translate-y-0.5"
        >
          <div className="w-8 h-8 rounded-full bg-teal-500 text-white flex items-center justify-center shrink-0">
            <Mic className="w-4 h-4" />
          </div>
          <div className="text-left">
            <p className="text-[11px] font-semibold leading-none tracking-tight">MUSAFIR AI</p>
            <p className="text-[10px] text-slate-300 mt-0.5">Voice · EN / HI / GU</p>
          </div>
        </Link>
      )}

      {/* Create Organisation Modal */}
      {newOrgModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="tc-enter bg-white rounded-2xl max-w-md w-full border border-slate-200 shadow-2xl p-6">
            <h3 className="text-base font-semibold text-slate-900">Create New Organisation</h3>
            <p className="text-xs text-slate-500 mt-1">
              Each organisation maintains isolated transactions, documents, and audit trails.
            </p>
            <form onSubmit={handleCreateOrg} className="mt-4 space-y-3.5">
              {newOrgError && <BannerAlert tone="error">{newOrgError}</BannerAlert>}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Organisation Name *</label>
                <input
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  className={inputCls}
                  placeholder="Mumbai Agro Exports Pvt Ltd"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">DGFT IEC Code (Optional)</label>
                <input
                  value={newOrgIec}
                  onChange={(e) => setNewOrgIec(e.target.value)}
                  className={`${inputCls} font-mono uppercase`}
                  placeholder="AABCM1234F"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setNewOrgModal(false)} className={secondaryBtnCls}>
                  Cancel
                </button>
                <button type="submit" className={accentBtnCls}>
                  Create Organisation
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Help Modal */}
      {helpOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="tc-enter bg-white rounded-2xl max-w-lg w-full border border-slate-200 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-base font-semibold text-slate-900">TradeCheck AI Workflow Guide</h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-2.5 text-xs leading-relaxed text-slate-700">
              <li>
                <strong>Create a Transaction</strong> (or load the clearly labelled Synthetic Demo Workspace).
              </li>
              <li>
                <strong>Upload Trade Documents</strong> (PDF, JPG, PNG, TIFF). Native PDFs extract immediately; review or override categories anytime.
              </li>
              <li>
                <strong>Inspect Extracted Fields</strong> and manually correct ambiguous values while preserving immutable extraction history.
              </li>
              <li>
                <strong>Run Verification</strong> to trigger Cross-Document, LC Consistency, and India EXIM checks.
              </li>
              <li>
                <strong>Resolve Discrepancies &amp; Export PDF</strong> Verification Reports for your documentation team.
              </li>
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
