export const API_BASE = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1").replace(/\/+$/, "");
export const BACKEND_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, "");

export function isProductionApiMisconfigured(): boolean {
  if (typeof window === "undefined") return false;
  const host = window.location.hostname;
  const isLocalHost = host === "localhost" || host === "127.0.0.1" || host === "::1";
  const targetsLocalApi = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(API_BASE);
  return !isLocalHost && targetsLocalApi;
}

export function resolveBackendUrl(path: string) {
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  return `${BACKEND_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

let refreshPromise: Promise<string | null> | null = null;

export async function refreshAccessToken(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  const refresh = localStorage.getItem("tc_refresh_token");
  if (!refresh) return null;

  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refresh_token: refresh }),
        });
        if (!res.ok) {
          localStorage.removeItem("tc_access_token");
          localStorage.removeItem("tc_refresh_token");
          return null;
        }
        const data = await res.json();
        if (data?.access_token) {
          localStorage.setItem("tc_access_token", data.access_token);
          if (data.refresh_token) {
            localStorage.setItem("tc_refresh_token", data.refresh_token);
          }
          return data.access_token as string;
        }
        return null;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

async function parseErrorDetail(res: Response): Promise<string> {
  let detail = `Request failed (${res.status})`;
  try {
    const raw = await res.text();
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (typeof parsed?.detail === "string") return parsed.detail;
      } catch {
        return raw.slice(0, 220);
      }
    }
  } catch {
    // fallback to HTTP status message
  }
  return detail;
}

export async function apiFetch<T = unknown>(
  path: string,
  options: RequestInit & { token?: string | null; orgId?: string | null } = {}
): Promise<T> {
  const { token, orgId, headers, ...rest } = options;
  const normPath = path.startsWith("/") ? path : `/${path}`;
  const isAuthEndpoint =
    normPath.startsWith("/auth/login") ||
    normPath.startsWith("/auth/register") ||
    normPath.startsWith("/auth/refresh");

  const makeRequest = async (overrideToken?: string | null) => {
    if (isProductionApiMisconfigured()) {
      throw new Error(
        "Backend API URL is not configured for this deployment. Set NEXT_PUBLIC_API_URL in your Vercel environment settings to your deployed HTTPS backend URL."
      );
    }
    const authToken =
      overrideToken ?? token ?? (typeof window !== "undefined" ? localStorage.getItem("tc_access_token") : null);
    const activeOrg = orgId ?? (typeof window !== "undefined" ? localStorage.getItem("tc_org_id") : null);

    const reqHeaders = new Headers(headers);
    if (authToken) reqHeaders.set("Authorization", `Bearer ${authToken}`);
    if (activeOrg) reqHeaders.set("X-Organisation-Id", activeOrg);
    if (!(rest.body instanceof FormData) && !reqHeaders.has("Content-Type")) {
      reqHeaders.set("Content-Type", "application/json");
    }

    return fetch(`${API_BASE}${normPath}`, {
      ...rest,
      headers: reqHeaders,
    });
  };

  let res = await makeRequest();

  if (res.status === 401 && !isAuthEndpoint && !token && typeof window !== "undefined") {
    const newToken = await refreshAccessToken();
    if (newToken) {
      res = await makeRequest(newToken);
    }
  }

  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }

  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}
