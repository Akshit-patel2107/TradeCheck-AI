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
  Send,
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
import { FloatingMusafirPill } from "@/components/app/FloatingMusafirPill";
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
    group: "OVERVIEW",
    items: [
      { label: "Command Centre", href: "/app", icon: LayoutDashboard },
      { label: "MUSAFIR AI Voice", href: "/app/musafir", icon: Mic },
    ],
  },
  {
    group: "TRADE & DOCUMENTS",
    items: [
      { label: "Trade & HS Intel", href: "/app/intelligence", icon: Globe2 },
      { label: "Buyers & Suppliers", href: "/app/counterparties", icon: UserCheck },
      { label: "Transactions", href: "/app/transactions", icon: FolderKanban },
      { label: "Documents", href: "/app/documents", icon: FileText },
    ],
  },
  {
    group: "VERIFICATION & OPS",
    items: [
      { label: "Verification", href: "/app/verification", icon: ShieldAlert },
      { label: "LC Intelligence", href: "/app/lc", icon: Landmark },
      { label: "Compliance", href: "/app/compliance", icon: Scale },
      { label: "Shipments", href: "/app/shipments", icon: Ship },
      { label: "Trade Comms", href: "/app/communications", icon: Send },
      { label: "Risk, Claims & Tasks", href: "/app/operations", icon: ClipboardList },
    ],
  },
  {
    group: "FINANCE & INSIGHTS",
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

function getBreadcrumbLabel(pathname: string): string {
  if (pathname === "/app") return "Command Centre";
  if (pathname.startsWith("/app/transactions/")) return "Transactions / Workspace";
  const all = [...NAV_GROUPS.flatMap((g) => g.items), ...SECONDARY_ITEMS];
  const found = all.find((i) => i.href !== "/app" && pathname.startsWith(i.href));
  return found?.label || "Workspace";
}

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
  const [emailBannerDismissed, setEmailBannerDismissed] = useState(false);
  const [newOrgModal, setNewOrgModal] = useState(false);
  const [newOrgName, setNewOrgName] = useState("");
  const [newOrgIec, setNewOrgIec] = useState("");
  const [newOrgError, setNewOrgError] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const saved = localStorage.getItem("tc_sidebar_collapsed");
      if (saved === "1") {
        setCollapsed(true);
      }
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
      if (e.key === "Escape") {
        setNotifOpen(false);
        setHelpOpen(false);
        setNewOrgModal(false);
        setSidebarOpen(false);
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
      <div className="min-h-screen bg-[var(--tc-bg-outer)] flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-[var(--tc-teal)] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-medium text-[var(--tc-ink-muted)]">Loading TradeCheck Workspace...</p>
        </div>
      </div>
    );
  }

  if (pathname === "/app/opportunity-map") {
    return <>{children}</>;
  }

  if (pathname === "/app/musafir") {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[var(--tc-bg-outer)] p-0 sm:p-3 lg:p-4">
        <div className="tc-shell mx-auto flex h-full max-w-[1600px] overflow-hidden rounded-none sm:rounded-[24px]">
          {children}
        </div>
      </div>
    );
  }

  const canAdmin = user.is_super_admin || activeOrg?.role === "org_owner" || activeOrg?.role === "org_admin";
  const initials = (user.full_name || user.email || "U")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || "")
    .join("");
  const currentBreadcrumb = getBreadcrumbLabel(pathname);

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
        title={item.label}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          setSidebarOpen(false);
          if (pathname === item.href) e.preventDefault();
        }}
        className={`group tc-touch-target relative flex h-[44px] min-h-[44px] items-center gap-3 rounded-[12px] px-3 text-[13px] font-medium transition-all duration-150 touch-manipulation ${
          collapsed ? "justify-center px-2" : ""
        } ${
          active
            ? "bg-[var(--tc-navy)] text-white shadow-sm"
            : "text-[var(--tc-ink-body)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)]"
        }`}
      >
        <Icon
          className={`h-[18px] w-[18px] shrink-0 transition-colors ${
            active ? "text-[var(--tc-teal-bright)]" : "text-[var(--tc-ink-muted)] group-hover:text-[var(--tc-ink)]"
          }`}
        />
        {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
      </Link>
    );
  };

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-[var(--tc-bg-outer)]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[var(--tc-navy)]/35 backdrop-blur-[2px] md:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Permanently Pinned Left Sidebar (w-64 full-height rail with top org card, scrollable nav, bottom user profile) */}
      <aside
        aria-label="Workspace Navigation"
        className={`fixed md:static inset-y-0 left-0 z-50 h-full shrink-0 flex flex-col border-r border-[var(--tc-border)] bg-white transition-all duration-200 overflow-hidden ${
          collapsed ? "w-64 md:w-[72px]" : "w-64"
        } ${sidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}
      >
        {/* Top Pinned Brand Logo + Collapse Toggle */}
        <div
          className={`h-16 shrink-0 px-4 flex items-center border-b border-[var(--tc-border)] ${
            collapsed ? "justify-center" : "justify-between"
          }`}
        >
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
              className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tc-border)] text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)] transition-colors"
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1.5 rounded-full text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)]"
              aria-label="Close navigation"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Top Pinned Organisation Switcher Card */}
        <div className="shrink-0 border-b border-[var(--tc-border)] p-3 bg-[var(--tc-surface-subtle)]/45">
          {collapsed ? (
            <div
              title={`${activeOrg?.name || "Organisation"} (${activeOrg?.plan_tier || "FREE"})`}
              className="mx-auto flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--tc-navy)] font-mono text-xs font-semibold text-white"
            >
              {(activeOrg?.name || "T")[0]?.toUpperCase()}
            </div>
          ) : (
            <div className="rounded-[14px] bg-[var(--tc-navy)] text-white px-3.5 py-2.5 shadow-[0_6px_16px_rgba(15,29,51,0.14)] border border-white/10">
              <div className="flex items-center justify-between gap-2 min-w-0">
                <p
                  title={activeOrg?.name || "Organisation"}
                  className="min-w-0 flex-1 truncate text-xs font-semibold text-white"
                >
                  {activeOrg?.name || "Organisation"}
                </p>
                <span className="tc-chip bg-white/12 border border-white/20 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#5EEAD4] shrink-0">
                  {activeOrg?.plan_tier || "FREE"}
                </span>
              </div>
              <p className="mt-0.5 text-[11px] capitalize text-white/75 truncate">
                {(activeOrg?.role || "member").replace(/_/g, " ")}
              </p>
            </div>
          )}
        </div>

        {/* Independently Scrollable Navigation Menu */}
        <nav className="tc-scroll-contain flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-4">
          {NAV_GROUPS.map((grp) => (
            <div key={grp.group}>
              {!collapsed && (
                <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-[var(--tc-ink-muted)]">
                  {grp.group}
                </p>
              )}
              <div className="space-y-1">{grp.items.map(renderNavLink)}</div>
            </div>
          ))}

          <div className="border-t border-[var(--tc-border)] pt-3.5">
            {!collapsed && (
              <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.13em] text-[var(--tc-ink-muted)]">
                WORKSPACE
              </p>
            )}
            <div className="space-y-1">
              {SECONDARY_ITEMS.filter((item) => (item.href === "/app/admin" ? canAdmin : true)).map(renderNavLink)}
            </div>
          </div>
        </nav>

        {/* Bottom Pinned User Profile + Notification Bell */}
        <div className="shrink-0 border-t border-[var(--tc-border)] p-3 bg-[var(--tc-surface-subtle)]/55">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <div
                title={`${user.full_name} (${user.email})`}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tc-navy)] text-[11px] font-semibold text-white"
              >
                {initials}
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Toggle sidebar notifications"
                className="relative flex h-8 w-8 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
              >
                <Bell className="h-3.5 w-3.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 h-3.5 w-3.5 rounded-full bg-[var(--tc-red)] text-[9px] font-bold text-white flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--tc-navy)] text-[11px] font-semibold text-white shrink-0">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <p title={user.full_name} className="truncate text-xs font-semibold text-[var(--tc-ink)]">
                    {user.full_name}
                  </p>
                  <p title={user.email} className="truncate text-[10px] text-[var(--tc-ink-muted)]">
                    {user.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-label="Open notifications"
                title="Notifications"
                className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)] transition-colors"
              >
                <Bell className="h-3.5 w-3.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[14px] h-3.5 px-1 rounded-full bg-[var(--tc-red)] text-[9px] font-semibold text-white flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Workspace Column (Viewport-Locked Container; Only <main> Scrolls) */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden bg-[var(--tc-bg)]">
        {/* Top Bar */}
        <header className="h-16 shrink-0 bg-[var(--tc-surface)]/95 backdrop-blur-md border-b border-[var(--tc-border)] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 z-30">
            {/* Left: Breadcrumb */}
            <div className="flex items-center gap-2 shrink-0 min-w-0">
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                className="md:hidden flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)]"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <nav aria-label="Breadcrumb" className="hidden sm:flex min-w-0 items-center gap-1.5 text-xs">
                <Link href="/app" className="shrink-0 text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]">
                  Home
                </Link>
                <span className="shrink-0 text-[var(--tc-ink-muted)]">/</span>
                <span
                  title={currentBreadcrumb}
                  className="min-w-0 truncate font-semibold text-[var(--tc-ink)]"
                >
                  {currentBreadcrumb}
                </span>
              </nav>
            </div>

            {/* Center: Ctrl+K Search Field */}
            <div className="flex-1 min-w-0 max-w-md hidden sm:block">
              <form onSubmit={handleGlobalSearch} className="relative">
                <Search className="w-4 h-4 text-[var(--tc-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  ref={searchInputRef}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search transactions, buyers, LC refs..."
                  className="w-full h-10 rounded-[12px] border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] pl-10 pr-14 text-xs text-[var(--tc-ink)] placeholder:text-[var(--tc-ink-muted)] focus:outline-none focus:bg-[var(--tc-surface)] focus:border-[var(--tc-teal)] focus:ring-2 focus:ring-[var(--tc-teal)]/15 transition-all"
                />
                <kbd className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 hidden lg:inline-flex items-center rounded-md border border-[var(--tc-border)] bg-[var(--tc-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--tc-ink-muted)]">
                  Ctrl+K
                </kbd>
              </form>
            </div>

            {/* Right: Org Switcher + Quick Add + Bell + Help + User Chip */}
            <div className="flex items-center gap-1 sm:gap-2 min-w-0 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                className="sm:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)]"
                aria-label="Search transactions"
              >
                <Search className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                <div className="flex h-9 sm:h-10 items-center gap-1.5 rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface-subtle)] px-2 sm:px-3 min-w-0">
                  <Building2 className="w-3.5 h-3.5 text-[var(--tc-teal)] hidden lg:block shrink-0" />
                  <select
                    aria-label="Select Organisation"
                    title={activeOrg?.name || "Select Organisation"}
                    value={activeOrg?.id || ""}
                    onChange={(e) => {
                      switchOrganisation(e.target.value);
                      qc.invalidateQueries();
                    }}
                    className="bg-transparent text-[11px] sm:text-xs font-semibold text-[var(--tc-ink)] max-w-[82px] sm:max-w-[140px] truncate focus:outline-none"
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
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-teal)] transition-colors"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              {/* Notifications Trigger */}
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                aria-expanded={notifOpen}
                className="relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-teal)] transition-colors"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[var(--tc-red)] text-white text-[10px] font-semibold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink)] hover:border-[var(--tc-teal)] transition-colors"
                aria-label="Help"
                title="Workflow Guide"
              >
                <HelpCircle className="w-4 h-4" />
              </button>

              {/* User Chip + Circular Logout */}
              <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-[var(--tc-border)] shrink-0">
                <div className="hidden xl:flex h-10 max-w-[196px] items-center gap-2 rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] pl-1.5 pr-3">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--tc-navy)] text-[10px] font-semibold text-white">
                    {initials}
                  </div>
                  <div className="min-w-0 flex-1 text-left leading-tight">
                    <p title={user.full_name} className="truncate text-[11px] font-semibold text-[var(--tc-ink)]">
                      {user.full_name}
                    </p>
                    <p title={user.email} className="truncate text-[10px] text-[var(--tc-ink-muted)]">
                      {user.email}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={logout}
                  title="Sign out"
                  aria-label="Sign out"
                  className="flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-full border border-[var(--tc-border)] bg-[var(--tc-surface)] text-[var(--tc-ink-muted)] hover:border-[var(--tc-red)]/40 hover:bg-[var(--tc-red-soft)] hover:text-[var(--tc-red)] transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            </div>
          </header>

          {/* Collision-Safe Notifications Popover */}
          {notifOpen && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setNotifOpen(false)} />
              <div
                role="dialog"
                aria-label="Notifications"
                className="tc-enter fixed right-3 sm:right-6 top-[72px] w-[min(calc(100vw-24px),360px)] bg-[var(--tc-surface)] border border-[var(--tc-border)] rounded-[20px] shadow-[0_14px_34px_-8px_rgba(10,26,58,0.18)] overflow-hidden z-50"
              >
                <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--tc-border)] bg-[var(--tc-surface-subtle)]">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold text-[var(--tc-ink)]">Activity &amp; Alerts</span>
                    {unreadCount > 0 && (
                      <span className="tc-chip bg-[var(--tc-teal-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tc-teal)]">
                        {unreadCount} unread
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setNotifOpen(false)}
                    className="text-xs font-medium text-[var(--tc-ink-muted)] hover:text-[var(--tc-ink)]"
                  >
                    Close
                  </button>
                </div>
                <div className="tc-scroll-contain max-h-[min(60dvh,320px)] overflow-y-auto divide-y divide-[var(--tc-border)] px-4">
                  {notifications.length === 0 ? (
                    <p className="py-8 text-center text-xs text-[var(--tc-ink-muted)]">
                      All caught up — no notifications.
                    </p>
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
                              className="group block min-w-0 flex-1 hover:text-[var(--tc-teal)]"
                            >
                              <p className="font-semibold text-[var(--tc-ink)] group-hover:text-[var(--tc-teal)] break-words">
                                {n.title}
                              </p>
                              <p className="text-[var(--tc-ink-muted)] mt-0.5 leading-relaxed break-words">{n.message}</p>
                            </Link>
                          ) : (
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[var(--tc-ink)] break-words">{n.title}</p>
                              <p className="text-[var(--tc-ink-muted)] mt-0.5 leading-relaxed break-words">{n.message}</p>
                            </div>
                          )}
                          {!n.is_read && <span className="mt-1 h-2 w-2 rounded-full bg-[var(--tc-teal)] shrink-0" />}
                        </div>
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => markNotifRead(n.id)}
                            className="mt-1.5 text-[11px] font-semibold text-[var(--tc-teal)] hover:underline"
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {/* Mobile Search Bar */}
          {mobileSearchOpen && (
            <div className="sm:hidden shrink-0 bg-[var(--tc-surface)] border-b border-[var(--tc-border)] px-4 py-2.5">
              <form
                onSubmit={(e) => {
                  handleGlobalSearch(e);
                  setMobileSearchOpen(false);
                }}
                className="relative"
              >
                <Search className="w-3.5 h-3.5 text-[var(--tc-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search transactions, buyers, references..."
                  className={`${inputCls} pl-8 py-2 text-xs`}
                />
              </form>
            </div>
          )}

          {/* Independently Scrollable Main Page Content */}
          <main className="tc-enter tc-scroll-contain flex-1 min-w-0 h-full overflow-y-auto overflow-x-hidden px-4 pt-5 pb-24 sm:px-6 sm:pt-6 sm:pb-24 lg:px-8 lg:pt-7 lg:pb-24">
            <div className="mx-auto w-full max-w-[1440px] min-w-0">
              {!user.email_verified && !emailBannerDismissed && (
                <div className="mb-6 px-4 py-2.5 rounded-[14px] sm:rounded-full bg-[var(--tc-cream)] border border-[var(--tc-cream-strong)] flex flex-wrap items-center justify-between gap-2 text-xs text-[#78500D]">
                  <span className="min-w-0 flex-1 break-words leading-relaxed">
                    Your work email (<span className="font-mono">{user.email}</span>) is pending verification.
                  </span>
                  <div className="flex items-center gap-3 ml-auto shrink-0">
                    <Link
                      href="/verify-email"
                      className="inline-flex items-center gap-1 whitespace-nowrap font-semibold underline hover:text-[var(--tc-ink)]"
                    >
                      Verify Email Now <ChevronRight className="h-3.5 w-3.5" />
                    </Link>
                    <button
                      type="button"
                      onClick={() => setEmailBannerDismissed(true)}
                      aria-label="Dismiss verification banner"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full hover:bg-black/5 text-[#78500D]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
              {children}
            </div>
          </main>
        </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-0 inset-x-0 z-30 flex md:hidden items-center justify-around border-t border-[var(--tc-border)] bg-[var(--tc-surface)]/95 backdrop-blur-md px-2 py-1.5"
      >
        {[
          { label: "Command", href: "/app", icon: LayoutDashboard },
          { label: "Transactions", href: "/app/transactions", icon: FolderKanban },
          { label: "Documents", href: "/app/documents", icon: FileText },
          { label: "Finance", href: "/app/finance", icon: Coins },
        ].map((item) => {
          const Icon = item.icon;
          const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium ${
                active ? "text-[var(--tc-navy)] font-semibold" : "text-[var(--tc-ink-muted)]"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-[var(--tc-teal)]" : ""}`} />
              <span>{item.label}</span>
            </Link>
          );
        })}
        <button
          type="button"
          onClick={() => setSidebarOpen(true)}
          className="flex min-h-[44px] min-w-[44px] flex-col items-center justify-center gap-0.5 rounded-xl px-3 py-1 text-[10px] font-medium text-[var(--tc-ink-muted)]"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      {/* Floating MUSAFIR AI Voice Pill */}
      <FloatingMusafirPill />

      {/* Create Organisation Modal */}
      {newOrgModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create New Organisation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNewOrgModal(false);
          }}
          className="fixed inset-0 z-50 bg-[var(--tc-navy)]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="tc-enter bg-[var(--tc-surface)] rounded-[20px] max-w-md w-full border border-[var(--tc-border)] shadow-2xl p-6">
            <h3 className="text-base font-semibold text-[var(--tc-ink)]">Create New Organisation</h3>
            <p className="text-xs text-[var(--tc-ink-muted)] mt-1">
              Each organisation maintains isolated transactions, documents, and audit trails.
            </p>
            <form onSubmit={handleCreateOrg} className="mt-4 space-y-3.5">
              {newOrgError && <BannerAlert tone="error">{newOrgError}</BannerAlert>}
              <div>
                <label className="block text-xs font-medium text-[var(--tc-ink-body)] mb-1">
                  Organisation Name *
                </label>
                <input
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  className={inputCls}
                  placeholder="Mumbai Agro Exports Pvt Ltd"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--tc-ink-body)] mb-1">
                  DGFT IEC Code (Optional)
                </label>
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
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TradeCheck AI Workflow Guide"
          onClick={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
          className="fixed inset-0 z-50 bg-[var(--tc-navy)]/45 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="tc-enter bg-[var(--tc-surface)] rounded-[20px] max-w-lg w-full border border-[var(--tc-border)] shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-[var(--tc-border)] pb-3">
              <h3 className="text-base font-semibold text-[var(--tc-ink)]">TradeCheck AI Workflow Guide</h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                className="rounded-full p-1 text-[var(--tc-ink-muted)] hover:bg-[var(--tc-surface-subtle)] hover:text-[var(--tc-ink)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="list-decimal list-inside space-y-2.5 text-xs leading-relaxed text-[var(--tc-ink-body)]">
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
