import "./globals.css";
import { STARTUP_DIAGNOSTICS_SCRIPT } from "@/lib/startup-diagnostics";

import type { Metadata } from "next";
import { AuthGuard } from "@/components/auth-guard";
import { AuthProvider } from "@/components/auth-provider";
import { AppShellHeader } from "@/components/app-shell";
import { PageHelpLayout } from "@/components/page-help";
import { PricingProvider } from "@/components/pricing-provider";

export const metadata: Metadata = {
  title: "Smart Trade",
  description: "Smart Trade offerteplatform",
  robots: {
    index: false,
    follow: false,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="nl">
      <head><script dangerouslySetInnerHTML={{ __html: STARTUP_DIAGNOSTICS_SCRIPT }} /></head>
      <body>
        <AuthProvider>
          <PricingProvider>
            <AuthGuard>
              <PageHelpLayout header={<AppShellHeader />}>
                {children}
              </PageHelpLayout>
            </AuthGuard>
          </PricingProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
