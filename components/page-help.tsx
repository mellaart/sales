"use client";

import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { CircleHelp, X } from "lucide-react";
import { useAuth } from "@/components/auth-provider";
import { ACCOUNT_HELP, getPageHelp, type HelpSection } from "@/lib/page-help";

const HelpContext = createContext({ open: false, available: false, toggle: () => {} });

export function PageHelpButton() {
  const { open, available, toggle } = useContext(HelpContext);
  if (!available) return null;
  return (
    <button id="page-help-trigger" type="button"
      className={`appearance-menu-trigger page-help-trigger ${open ? "active" : ""}`}
      onClick={toggle} aria-label="Handleiding voor deze pagina" title="Handleiding voor deze pagina"
      aria-expanded={open} aria-controls="page-help-panel">
      <CircleHelp size={19} aria-hidden="true" />
    </button>
  );
}

function Instructions({ section }: { section: HelpSection }) {
  return (
    <section className="page-help-section">
      <h3>{section.title}</h3>
      <ol className="page-help-steps">
        {section.steps.map((step, index) => (
          <li key={step.title}>
            <span className="page-help-step-number" aria-hidden="true">{index + 1}</span>
            <div><h4>{step.title}</h4><p>{step.text}</p></div>
          </li>
        ))}
      </ol>
      <p className="page-help-check"><strong>Controle</strong>{section.check}</p>
      {section.tip ? <p className="page-help-tip">{section.tip}</p> : null}
    </section>
  );
}

export function PageHelpLayout({ header, children }: { header: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(57);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const help = getPageHelp(pathname);
  const visible = Boolean(open && user && help);

  useEffect(() => {
    const headerElement = document.querySelector<HTMLElement>(".app-nav");
    if (!headerElement) return;
    const observer = new ResizeObserver(() => setHeaderHeight(headerElement.getBoundingClientRect().height));
    setHeaderHeight(headerElement.getBoundingClientRect().height);
    observer.observe(headerElement);
    return () => observer.disconnect();
  }, [user, pathname]);

  useEffect(() => {
    if (visible) headingRef.current?.focus({ preventScroll: window.matchMedia("(min-width: 901px)").matches });
  }, [visible]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pathname]);

  useEffect(() => { if (!user) setOpen(false); }, [user]);

  function close() {
    setOpen(false);
    document.getElementById("page-help-trigger")?.focus({ preventScroll: true });
  }

  return (
    <HelpContext.Provider value={{ open: visible, available: Boolean(user && help), toggle: () => setOpen(current => !current) }}>
      {header}
      <div className={`page-help-layout${visible ? " page-help-layout-open" : ""}`}
        style={{ "--app-header-height": `${headerHeight}px` } as CSSProperties}>
        <div className="page-help-workspace">{children}</div>
        {visible && help ? (
          <aside id="page-help-panel" className="page-help-panel" aria-labelledby="page-help-title"
            onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}>
            <div className="page-help-heading">
              <div><span className="eyebrow">Handleiding</span>
                <h2 id="page-help-title" ref={headingRef} tabIndex={-1} aria-live="polite">{help.title}</h2>
              </div>
              <button type="button" className="appearance-menu-trigger" onClick={close}
                aria-label="Handleiding sluiten" title="Handleiding sluiten"><X size={18} aria-hidden="true" /></button>
            </div>
            <div className="page-help-scroll" ref={scrollRef} key={pathname}>
              <p className="page-help-intro">{help.intro}</p>
              {help.sections.map(section => <Instructions key={section.title} section={section} />)}
              <details className="page-help-account">
                <summary>Het tandwieltje: account en opmaak</summary>
                <Instructions section={ACCOUNT_HELP} />
              </details>
              <p className="page-help-tip">Ontbreekt een knop of kun je niet wijzigen? Je rol bepaalt welke onderdelen je mag bekijken en bewerken. Vraag je beheerder om je toegang te controleren.</p>
            </div>
          </aside>
        ) : null}
      </div>
    </HelpContext.Provider>
  );
}
