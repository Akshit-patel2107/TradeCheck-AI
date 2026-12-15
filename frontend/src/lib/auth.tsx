"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { API_BASE, apiFetch } from "@/lib/api";

export interface AuthOrg {
  id: string;
  name: string;
  slug: string;
  country: string;
  plan_tier: string;
  role: string;
}

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  job_title?: string | null;
  is_super_admin: boolean;
  email_verified: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  organisations: AuthOrg[];
  activeOrg: AuthOrg | null;
  loading: boolean;
  setSession: (accessToken: string, refreshToken: string, user: AuthUser, orgs: AuthOrg[]) => void;
  switchOrganisation: (orgId: string) => void;
  refreshMe: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [organisations, setOrganisations] = useState<AuthOrg[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshMe = useCallback(async () => {
    const token = typeof window !== "undefined" ? localStorage.getItem("tc_access_token") : null;
    if (!token) {
      setUser(null);
      setOrganisations([]);
      setLoading(false);
      return;
    }
    try {
      const data = await apiFetch<{ user: AuthUser; organisations: AuthOrg[] }>("/auth/me", { token });
      setUser(data.user);
      setOrganisations(data.organisations);
      const savedOrg = localStorage.getItem("tc_org_id");
      const validSaved = data.organisations.find((o) => o.id === savedOrg);
      const chosen = validSaved?.id || data.organisations[0]?.id || null;
      if (chosen) {
        localStorage.setItem("tc_org_id", chosen);
        setActiveOrgId(chosen);
      }
    } catch {
      localStorage.removeItem("tc_access_token");
      localStorage.removeItem("tc_refresh_token");
      localStorage.removeItem("tc_org_id");
      setUser(null);
      setOrganisations([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const setSession = useCallback((accessToken: string, refreshToken: string, nextUser: AuthUser, orgs: AuthOrg[]) => {
    localStorage.setItem("tc_access_token", accessToken);
    localStorage.setItem("tc_refresh_token", refreshToken);
    const firstOrg = orgs[0]?.id || null;
    if (firstOrg) localStorage.setItem("tc_org_id", firstOrg);
    setUser(nextUser);
    setOrganisations(orgs);
    setActiveOrgId(firstOrg);
    setLoading(false);
  }, []);

  const switchOrganisation = useCallback((orgId: string) => {
    localStorage.setItem("tc_org_id", orgId);
    setActiveOrgId(orgId);
  }, []);

  const logout = useCallback(() => {
    const refresh = typeof window !== "undefined" ? localStorage.getItem("tc_refresh_token") : null;
    if (refresh) {
      void fetch(`${API_BASE}/auth/logout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh_token: refresh }),
      }).catch(() => {});
    }
    localStorage.removeItem("tc_access_token");
    localStorage.removeItem("tc_refresh_token");
    localStorage.removeItem("tc_org_id");
    setUser(null);
    setOrganisations([]);
    setActiveOrgId(null);
    router.push("/signin");
  }, [router]);

  const activeOrg = organisations.find((o) => o.id === activeOrgId) || organisations[0] || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        organisations,
        activeOrg,
        loading,
        setSession,
        switchOrganisation,
        refreshMe,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
