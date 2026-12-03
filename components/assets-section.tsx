"use client";

import { useEffect, useId, useState, type ReactNode } from "react";
import { LoaderCircle, Minus, Plus } from "lucide-react";

export type AssetsSectionPreference = "extraUsers" | "modules" | "customerPortal" | "smartConnect" | "serviceCosts" | "extraAdministration" | "inspectionAdministration" | "miscellaneous" | "priceComparison" | "implementationTravel";

export default function AssetsSection({ children, preference, title, header, enabled = true }: {
  children: ReactNode;
  preference: AssetsSectionPreference;
  title: string;
  header: (toggle: ReactNode) => ReactNode;
  enabled?: boolean;
}) {
  const contentId = useId();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setError("");
    void (async () => {
      try {
        const response = await fetch("/api/me/assets-preferences", { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!response.ok || typeof data[preference] !== "boolean") throw new Error(data.error || "Weergavevoorkeur laden mislukt.");
        if (!controller.signal.aborted) {
          setOpen(data[preference]);
          setLoaded(true);
        }
      } catch (error) {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Weergavevoorkeur laden mislukt.");
      }
    })();
    return () => controller.abort();
  }, [attempt, preference, enabled]);

  async function toggle() {
    const next = !open;
    setOpen(next);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/me/assets-preferences", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [preference]: next }),
      });
      const data = await response.json();
      if (!response.ok || data[preference] !== next) throw new Error(data.error || "Weergavevoorkeur opslaan mislukt. Probeer opnieuw.");
    } catch (error) {
      setOpen(!next);
      setError(error instanceof Error ? error.message : "Weergavevoorkeur opslaan mislukt. Probeer opnieuw.");
    } finally { setBusy(false); }
  }

  if (!enabled) return <section className="card panel">{header(title)}{children}</section>;

  return <section className="card panel assets-collapsible-panel">
    {header(
      <button type="button" className="implementation-section-toggle" aria-expanded={open}
        aria-controls={contentId} disabled={!loaded || busy} onClick={() => void toggle()}>
        <span>{title}</span>
        {busy || (!loaded && !error) ? <LoaderCircle className="implementation-dns-spinner" size={22} aria-hidden="true" />
          : open ? <Minus size={22} aria-hidden="true" /> : <Plus size={22} aria-hidden="true" />}
      </button>
    )}
    {error ? <div className="implementation-inline-error" role="alert">{error}
      {!loaded ? <button type="button" className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Opnieuw laden</button> : null}
    </div> : null}
    <div id={contentId} hidden={!open}>{children}</div>
  </section>;
}
