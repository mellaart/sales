"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/auth-provider";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, verifiedPathname, sessionCheckFailed } = useAuth();
  const pathname = usePathname();

  const isLoginPage = pathname === "/login";
  const isResetPasswordPage = pathname === "/reset-password";
  const isPublicPage = isLoginPage
    || isResetPasswordPage
    || pathname === "/worldline-test"
    || pathname.startsWith("/klantgegevens/")
    || pathname.startsWith("/implementatie-volgen/")
    || pathname.startsWith("/offerte/")
    || pathname.startsWith("/retourpinnen/");
  const mustSetPassword = Boolean(user?.user_metadata?.must_set_password);

  useEffect(() => {
    if (loading || sessionCheckFailed || isPublicPage) return;

    if (!user) {
      const returnTo = window.location.pathname + window.location.search;
      window.location.replace(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    } else if (mustSetPassword) {
      window.location.replace("/reset-password");
    }
  }, [isPublicPage, loading, mustSetPassword, pathname, sessionCheckFailed, user]);

  if (isPublicPage) return <>{children}</>;

  const canShowPage = user && verifiedPathname === pathname && !mustSetPassword;
  const showStatus = loading || sessionCheckFailed || !canShowPage;

  return (
    <>
      {showStatus && (
        <main style={{ padding: "3rem 1.5rem", textAlign: "center" }}>
          <p role="status">
            {loading ? "Je sessie wordt gecontroleerd…"
              : sessionCheckFailed ? "Je sessie kon niet worden gecontroleerd."
              : "Je wordt doorgestuurd…"}
          </p>
          {sessionCheckFailed && (
            <button type="button" onClick={() => window.location.reload()}>Opnieuw proberen</button>
          )}
        </main>
      )}
      {canShowPage && (
        <div hidden={showStatus} style={{ display: showStatus ? "none" : "contents" }}>
          {children}
        </div>
      )}
    </>
  );
}
