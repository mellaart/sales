"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { markStartupPhase } from "@/lib/startup-diagnostics";
import type { User } from "@supabase/supabase-js";
import { LOCAL_AUTH_TOKEN_KEY } from "@/lib/local-auth-shared";
import { getEffectiveUserRole } from "@/lib/protected-admin";
import { fetchProfile, getSupabaseClient, type ProfileRecord, type UserRole } from "@/lib/supabase";

type AuthContextType = {
  user: User | null;
  profile: ProfileRecord | null;
  role: UserRole | null;
  loading: boolean;
  verifiedPathname: string | null;
  sessionCheckFailed: boolean;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  role: null,
  loading: true,
  verifiedPathname: null,
  sessionCheckFailed: false,
  refreshProfile: async () => {},
  signOut: async () => {},
});

const AUTH_REQUEST_TIMEOUT_MS = 10000;
const AUTH_TIMEOUT_RESULT = { timedOut: true } as const;
const IDLE_LOGOUT_MS = 10 * 60 * 60 * 1000;
const IDLE_CHECK_INTERVAL_MS = 15 * 1000;
const LAST_ACTIVITY_STORAGE_KEY = "smarttrade-last-activity-at";

function fallbackRole(user: User | null): UserRole | null {
  if (!user) return null;
  return getEffectiveUserRole((user.user_metadata?.role as UserRole) || "sales", user.email);
}

function keepUnchanged<T>(current: T, next: T): T {
  return current === next || JSON.stringify(current) === JSON.stringify(next) ? current : next;
}

async function withAuthTimeout<T>(promise: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<typeof AUTH_TIMEOUT_RESULT>((resolve) => {
        timer = setTimeout(() => resolve(AUTH_TIMEOUT_RESULT), AUTH_REQUEST_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function isAuthTimeout<T>(value: T | typeof AUTH_TIMEOUT_RESULT): value is typeof AUTH_TIMEOUT_RESULT {
  return value === AUTH_TIMEOUT_RESULT;
}

function clearSupabaseAuthStorage() {
  if (typeof window === "undefined") return;

  for (const storageName of ["localStorage", "sessionStorage"] as const) {
    try {
      const storage = window[storageName];
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter(
        (key): key is string => Boolean(key),
      );

      for (const key of keys) {
        if ((key.startsWith("sb-") && key.includes("auth-token")) || key === "supabase.auth.token" || key === LOCAL_AUTH_TOKEN_KEY) {
          storage.removeItem(key);
        }
      }
    } catch {
      // Storage can be unavailable; React auth state must still be cleared.
    }
  }
}

function getLastActivityAt() {
  if (typeof window === "undefined") return Date.now();

  try {
    const storedValue = Number(window.localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY));
    return Number.isFinite(storedValue) && storedValue > 0 ? storedValue : Date.now();
  } catch {
    return Date.now();
  }
}

function setLastActivityAt(value = Date.now()) {
  if (typeof window === "undefined") return;

  try {
    window.localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(value));
  } catch {
    // Server-side session expiry remains authoritative without browser storage.
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRecord | null>(null);
  const [role, setRole] = useState<UserRole | null>(null);
  const [loading, setLoading] = useState(true);
  const pathname = usePathname();
  const [checkedPathname, setCheckedPathname] = useState<string | null>(null);
  const [verifiedPathname, setVerifiedPathname] = useState<string | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);
  const idleLogoutInProgressRef = useRef(false);
  const lastActivityWriteRef = useRef(0);
  const authRevisionRef = useRef(0);
  const signingOutRef = useRef(false);

  const applyUser = useCallback(async (nextUser: User | null) => {
    const revision = ++authRevisionRef.current;

    setUser(current => keepUnchanged(current, nextUser));

    if (nextUser) {
      markStartupPhase("profile-start");
      const result = await withAuthTimeout(fetchProfile(nextUser.id)).catch(() => null);
      markStartupPhase("profile-ready");
      const nextProfile = isAuthTimeout(result) ? null : result;
      if (revision !== authRevisionRef.current) return;

      const nextRole = getEffectiveUserRole(nextProfile?.role ?? fallbackRole(nextUser), nextUser.email ?? nextProfile?.email);
      const effectiveProfile = nextProfile && nextRole ? { ...nextProfile, role: nextRole } : nextProfile;
      setProfile(current => keepUnchanged(current, effectiveProfile));
      setRole(nextRole);
    } else {
      setProfile(null);
      setRole(null);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    if (!user) return;

    const revision = authRevisionRef.current;
    const nextProfile = await fetchProfile(user.id);
    if (revision !== authRevisionRef.current) return;

    const nextRole = getEffectiveUserRole(nextProfile?.role ?? fallbackRole(user), user.email ?? nextProfile?.email);
    setProfile(nextProfile && nextRole ? { ...nextProfile, role: nextRole } : nextProfile);
    setRole(nextRole);
  }, [user]);

  const signOut = useCallback(async () => {
    signingOutRef.current = true;
    ++authRevisionRef.current;
    setLoading(true);

    try {
      const supabase = getSupabaseClient();
      if (supabase) {
        await withAuthTimeout(supabase.auth.signOut({ scope: "local" }));
      }
    } catch {
      // A failed logout request must not prevent returning to the login page.
    } finally {
      clearSupabaseAuthStorage();
      setVerifiedPathname(null);
      setCheckFailed(false);
      setUser(null);
      setProfile(null);
      setRole(null);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    markStartupPhase("react-ready");
    let active = true;
    let syncing = false;
    let checkAgain = false;
    let verifiedUserId: string | null = null;
    const supabase = getSupabaseClient();
    setVerifiedPathname(previous => previous === pathname ? previous : null);

    function invalidatePendingCheck() {
      ++authRevisionRef.current;
    }

    async function syncAuthState(inBackground = false) {
      if (!active || signingOutRef.current) return;
      if (syncing) return;
      syncing = true;
      const revision = authRevisionRef.current;
      const isCurrent = () => active && !signingOutRef.current && revision === authRevisionRef.current;
      if (!inBackground || !verifiedUserId) setLoading(true);
      setCheckFailed(false);

      try {
        markStartupPhase("session-start");
        let verifiedUser: User | null = null;
        if (supabase && typeof supabase.auth.getUser === "function") {
          const result = await withAuthTimeout(supabase.auth.getUser());
          if (isAuthTimeout(result)) throw new Error("Session check timed out");
          const { data, error } = result;
          if (error && error.name !== "AuthSessionMissingError" && ![400, 401, 403].includes(error.status ?? 0)) throw error;
          verifiedUser = error ? null : data.user;
        } else if (supabase) {
          const result = await withAuthTimeout(supabase.auth.getSession());
          if (isAuthTimeout(result)) throw new Error("Session check timed out");
          if (result.error) throw result.error;
          verifiedUser = result.data.session?.user ?? null;
        }
        markStartupPhase("session-ready");

        if (!isCurrent()) return;
        if (verifiedUserId && verifiedUserId !== verifiedUser?.id) {
          setVerifiedPathname(null);
          setLoading(true);
        }
        const applyingUser = applyUser(verifiedUser);
        const appliedRevision = authRevisionRef.current;
        await applyingUser;
        if (!active || signingOutRef.current || appliedRevision !== authRevisionRef.current) return;

        verifiedUserId = verifiedUser?.id ?? null;
        setVerifiedPathname(verifiedUser ? pathname : null);
        setCheckedPathname(pathname);
        setLoading(false);
        markStartupPhase("auth-ready");
      } catch {
        if (isCurrent()) {
          verifiedUserId = null;
          setCheckFailed(true);
          setCheckedPathname(pathname);
          setLoading(false);
        }
      } finally {
        syncing = false;
        if (checkAgain) {
          checkAgain = false;
          void syncAuthState();
        }
      }
    }

    const subscription = supabase?.auth.onAuthStateChange((event, session) => {
      if (!active || (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "PASSWORD_RECOVERY")) return;
      if (event === "SIGNED_OUT") {
        if (signingOutRef.current) return;
        verifiedUserId = null;
        void applyUser(null);
        setVerifiedPathname(null);
        setCheckedPathname(pathname);
        setCheckFailed(false);
        setLoading(false);
        return;
      }
      if (event === "SIGNED_IN") {
        if (verifiedUserId && verifiedUserId === session?.user.id && !signingOutRef.current) return;
        signingOutRef.current = false;
      }
      invalidatePendingCheck();
      setLoading(true);

      // Supabase auth callbacks run while the client holds its auth lock.
      setTimeout(() => {
        if (syncing) checkAgain = true;
        else void syncAuthState();
      }, 0);
    }).data.subscription;

    function handleReturn() {
      if (document.visibilityState === "visible") void syncAuthState(true);
    }

    function handlePageShow(event: PageTransitionEvent) {
      if (event.persisted) void syncAuthState();
    }

    window.addEventListener("pageshow", handlePageShow);
    window.addEventListener("focus", handleReturn);
    document.addEventListener("visibilitychange", handleReturn);
    void syncAuthState();

    return () => {
      active = false;
      invalidatePendingCheck();
      subscription?.unsubscribe();
      window.removeEventListener("pageshow", handlePageShow);
      window.removeEventListener("focus", handleReturn);
      document.removeEventListener("visibilitychange", handleReturn);
    };
  }, [applyUser, pathname]);

  const userId = user?.id;

  useEffect(() => {
    if (!userId) {
      idleLogoutInProgressRef.current = false;
      return;
    }

    idleLogoutInProgressRef.current = false;
    setLastActivityAt();

    function recordActivity() {
      const now = Date.now();
      if (now - lastActivityWriteRef.current < 1000) return;

      lastActivityWriteRef.current = now;
      setLastActivityAt(now);
    }

    async function logoutAfterIdle() {
      if (idleLogoutInProgressRef.current) return;

      idleLogoutInProgressRef.current = true;
      // Start revoking the session, but do not keep the screen blocked by a
      // suspended/offline request when returning to a mobile browser tab.
      void signOut();
      if (window.location.pathname !== "/login") {
        window.location.replace("/login?timeout=1&reauth=1");
      }
    }

    function checkIdleTime() {
      if (Date.now() - getLastActivityAt() >= IDLE_LOGOUT_MS) {
        void logoutAfterIdle();
      }
    }

    function handleWindowFocus() {
      checkIdleTime();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        checkIdleTime();
      }
    }

    const activityEvents: Array<keyof WindowEventMap> = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "pointerdown"];
    activityEvents.forEach((eventName) => {
      window.addEventListener(eventName, recordActivity, { passive: true });
    });
    window.addEventListener("focus", handleWindowFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    const intervalId = window.setInterval(checkIdleTime, IDLE_CHECK_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
      activityEvents.forEach((eventName) => {
        window.removeEventListener(eventName, recordActivity);
      });
      window.removeEventListener("focus", handleWindowFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [signOut, userId]);

  return (
    <AuthContext.Provider value={{
      user, profile, role, verifiedPathname, refreshProfile, signOut,
      loading: loading || checkedPathname !== pathname,
      sessionCheckFailed: checkFailed && checkedPathname === pathname,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
