"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Check, ChevronDown, KeyRound, LogOut, Settings, UserRound, Users2 } from "lucide-react";
import {
  ROLE_LABELS,
  ROLE_TAB_ACCESS,
  getAccessibleTabs,
  normalizeRoleTabAccess,
  type RoleTabAccessMap,
} from "@/lib/role-tabs";
import { useAuth } from "@/components/auth-provider";

const ADMIN_MENU_TAB_KEYS = ["postcode", "testen", "worldlineMcc", "workActivities", "mailchimp"] as const;
const ADMIN_MENU_TAB_KEY_SET = new Set<string>(ADMIN_MENU_TAB_KEYS);
const SALES_MENU_TAB_KEYS = ["calculator", "deals", "assets", "implementation", "prices"] as const;
const SALES_MENU_TAB_KEY_SET = new Set<string>(SALES_MENU_TAB_KEYS);
const PIN_MENU_TAB_KEYS = ["worldline", "ccv"] as const;
const PIN_MENU_TAB_KEY_SET = new Set<string>(PIN_MENU_TAB_KEYS);

const APPEARANCE_PROFILES = [
  {
    key: "standard",
    name: "Standaard",
    description: "De vertrouwde donkere Smart Trade-opmaak.",
  },
  {
    key: "customer",
    name: "Klantstijl",
    description: "Licht, rustig en zakelijk zoals de klantpagina.",
  },
  {
    key: "neon",
    name: "Neon",
    description: "Donker met heldere cyaan- en groene accenten.",
  },
  {
    key: "corporate-modern",
    name: "Corporate Modern",
    description: "Vertrouwd donkerblauw met een warm oranje accent.",
  },
  {
    key: "modern-tech",
    name: "Modern Tech",
    description: "Strak antraciet met helder blauw en cyaan.",
  },
  {
    key: "warm-b2b",
    name: "Warm B2B",
    description: "Zakelijk blauwgroen met een warme uitstraling.",
  },
] as const;

type AppearanceProfile = (typeof APPEARANCE_PROFILES)[number]["key"];

function normalizeAppearanceProfile(value: string | null): AppearanceProfile {
  return APPEARANCE_PROFILES.some((profile) => profile.key === value)
    ? (value as AppearanceProfile)
    : "standard";
}

export function AppShellHeader() {
  const { user, role, signOut } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [roleTabAccess, setRoleTabAccess] = useState<RoleTabAccessMap>(ROLE_TAB_ACCESS);
  const [roleTabAccessLoaded, setRoleTabAccessLoaded] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [salesMenuOpen, setSalesMenuOpen] = useState(false);
  const [pinMenuOpen, setPinMenuOpen] = useState(false);
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const [appearanceMenuOpen, setAppearanceMenuOpen] = useState(false);
  const [appearanceProfile, setAppearanceProfile] = useState<AppearanceProfile>("standard");
  const salesMenuRef = useRef<HTMLDivElement | null>(null);
  const pinMenuRef = useRef<HTMLDivElement | null>(null);
  const adminMenuRef = useRef<HTMLDivElement | null>(null);
  const appearanceMenuRef = useRef<HTMLDivElement | null>(null);
  const isAuthPage = pathname === "/login" || pathname === "/reset-password";
  const isPublicUtilityPage = pathname === "/worldline-test"
    || pathname.startsWith("/klantgegevens/")
    || pathname.startsWith("/implementatie-volgen/")
    || pathname.startsWith("/offerte/")
    || pathname.startsWith("/retourpinnen/");
  const isFocusedDealPage = pathname.startsWith("/dealmail/");
  const userId = user?.id;

  useEffect(() => {
    const root = document.documentElement;

    if (!userId || isAuthPage || isPublicUtilityPage || isFocusedDealPage) {
      delete root.dataset.appTheme;
      return;
    }

    const storageKey = `smart-trade-appearance:${userId}`;
    const storedProfile = normalizeAppearanceProfile(window.localStorage.getItem(storageKey));
    setAppearanceProfile(storedProfile);
    root.dataset.appTheme = storedProfile;
  }, [isAuthPage, isFocusedDealPage, isPublicUtilityPage, userId]);

  useEffect(() => {
    if (!user) return;

    let active = true;
    setRoleTabAccessLoaded(false);

    async function loadRoleTabAccess() {
      try {
        const response = await fetch("/api/admin/role-tabs", { cache: "no-store" });
        const json = (await response.json().catch(() => ({}))) as { roleTabAccess?: unknown };

        if (active && response.ok) {
          setRoleTabAccess(normalizeRoleTabAccess(json.roleTabAccess));
        }
      } catch {
        if (active) {
          setRoleTabAccess(ROLE_TAB_ACCESS);
        }
      } finally {
        if (active) setRoleTabAccessLoaded(true);
      }
    }

    function handleRoleTabAccessUpdated(event: Event) {
      setRoleTabAccess(normalizeRoleTabAccess((event as CustomEvent).detail));
      setRoleTabAccessLoaded(true);
    }

    void loadRoleTabAccess();
    window.addEventListener("role-tab-access-updated", handleRoleTabAccessUpdated);

    return () => {
      active = false;
      window.removeEventListener("role-tab-access-updated", handleRoleTabAccessUpdated);
    };
  }, [user]);

  useEffect(() => {
    setSalesMenuOpen(false);
    setPinMenuOpen(false);
    setAdminMenuOpen(false);
    setAppearanceMenuOpen(false);
  }, [pathname, user?.id]);

  useEffect(() => {
    if (!salesMenuOpen && !pinMenuOpen && !adminMenuOpen && !appearanceMenuOpen) return;

    function handleDocumentClick(event: MouseEvent) {
      const target = event.target as Node;
      const clickedSalesMenu = Boolean(salesMenuRef.current?.contains(target));
      const clickedPinMenu = Boolean(pinMenuRef.current?.contains(target));
      const clickedAdminMenu = Boolean(adminMenuRef.current?.contains(target));
      const clickedAppearanceMenu = Boolean(appearanceMenuRef.current?.contains(target));

      if (!clickedSalesMenu) setSalesMenuOpen(false);
      if (!clickedPinMenu) setPinMenuOpen(false);
      if (!clickedAdminMenu) setAdminMenuOpen(false);
      if (!clickedAppearanceMenu) setAppearanceMenuOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (appearanceMenuOpen) appearanceMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
        setSalesMenuOpen(false);
        setPinMenuOpen(false);
        setAdminMenuOpen(false);
        setAppearanceMenuOpen(false);
      }
    }

    document.addEventListener("mousedown", handleDocumentClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleDocumentClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [salesMenuOpen, pinMenuOpen, adminMenuOpen, appearanceMenuOpen]);

  if (!user || isAuthPage || isPublicUtilityPage || isFocusedDealPage) return null;

  const accessibleTabs = roleTabAccessLoaded ? getAccessibleTabs(role ?? "sales", roleTabAccess) : [];
  const salesMenuTabs = SALES_MENU_TAB_KEYS
    .map((tabKey) => accessibleTabs.find((tab) => tab.key === tabKey))
    .filter((tab): tab is (typeof accessibleTabs)[number] => Boolean(tab));
  const pinMenuTabs = PIN_MENU_TAB_KEYS
    .map((tabKey) => accessibleTabs.find((tab) => tab.key === tabKey))
    .filter((tab): tab is (typeof accessibleTabs)[number] => Boolean(tab));
  const adminTab = accessibleTabs.find((tab) => tab.key === "admin") ?? null;
  const adminUtilityTabs = ADMIN_MENU_TAB_KEYS
    .map((tabKey) => accessibleTabs.find((tab) => tab.key === tabKey))
    .filter((tab): tab is (typeof accessibleTabs)[number] => Boolean(tab));
  const mainTabs = accessibleTabs.filter((tab) => {
    if (SALES_MENU_TAB_KEY_SET.has(tab.key)) return false;
    if (PIN_MENU_TAB_KEY_SET.has(tab.key)) return false;
    if (tab.key === "admin") return false;
    if (ADMIN_MENU_TAB_KEY_SET.has(tab.key)) return false;
    return true;
  });
  const adminMenuTabs = adminTab ? [adminTab, ...adminUtilityTabs] : adminUtilityTabs;
  const salesMenuActive = salesMenuTabs.some((tab) => pathname.startsWith(tab.pathPrefix));
  const pinMenuActive = pinMenuTabs.some((tab) => (
    tab.key === "worldline" ? (pathname === "/worldline" || pathname === "/worldline/offerte" || pathname === "/worldline/testen" || pathname === "/retourpinnen") : pathname.startsWith(tab.pathPrefix)
  ));
  const adminMenuActive = pathname.startsWith("/admin/") || adminMenuTabs.some((tab) => pathname.startsWith(tab.pathPrefix));

  const handleLogout = async () => {
    if (loggingOut) return;

    setLoggingOut(true);
    await signOut();
    router.replace("/login");
    router.refresh();
  };

  const selectAppearanceProfile = (profile: AppearanceProfile) => {
    setAppearanceProfile(profile);
    document.documentElement.dataset.appTheme = profile;
    window.localStorage.setItem(`smart-trade-appearance:${user.id}`, profile);
    setAppearanceMenuOpen(false);
  };

  return (
    <header className="app-nav">
      <div className="app-nav-inner">
        <Link href="/" className="app-nav-brand">
          <Image
            src="/icon.png"
            alt=""
            width={24}
            height={24}
            className="app-nav-brand-logo"
            aria-hidden="true"
            priority
          />
          <span className="app-nav-brand-text">Smart Trade</span>
        </Link>

        <nav className="app-nav-tabs" aria-label="Hoofdnavigatie">
          <Link href="/" className={`nav-button ${pathname === "/" ? "active" : ""}`}>
            Dashboard
          </Link>

          {salesMenuTabs.length > 0 ? (
            <div className="nav-menu" ref={salesMenuRef}>
              <button
                type="button"
                className={`nav-button nav-menu-trigger ${salesMenuOpen || salesMenuActive ? "active" : ""}`}
                onClick={() => {
                  setAdminMenuOpen(false);
                  setPinMenuOpen(false);
                  setSalesMenuOpen((open) => !open);
                }}
                aria-haspopup="menu"
                aria-expanded={salesMenuOpen}
              >
                Sales
                <ChevronDown size={13} className="account-menu-chevron" />
              </button>

              {salesMenuOpen ? (
                <div className="nav-menu-panel nav-menu-panel-start" role="menu">
                  {salesMenuTabs.map((tab) => (
                    <Link
                      key={tab.key}
                      href={tab.href}
                      className={`nav-menu-item ${pathname.startsWith(tab.pathPrefix) ? "active" : ""}`}
                      role="menuitem"
                    >
                      {tab.label}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {pinMenuTabs.length > 0 ? (
            <div className="nav-menu" ref={pinMenuRef}>
              <button
                type="button"
                className={`nav-button nav-menu-trigger ${pinMenuOpen || pinMenuActive ? "active" : ""}`}
                onClick={() => {
                  setSalesMenuOpen(false);
                  setAdminMenuOpen(false);
                  setPinMenuOpen((open) => !open);
                }}
                aria-haspopup="menu"
                aria-expanded={pinMenuOpen}
              >
                Pin
                <ChevronDown size={13} className="account-menu-chevron" />
              </button>

              {pinMenuOpen ? (
                <div className="nav-menu-panel" role="menu">
                  {pinMenuTabs.map((tab) => (
                    <Link
                      key={tab.key}
                      href={tab.href}
                      className={`nav-menu-item ${(tab.key === "worldline" ? pathname === tab.href : pathname.startsWith(tab.pathPrefix)) ? "active" : ""}`}
                      role="menuitem"
                    >
                      {tab.key === "worldline" ? "Worldline" : tab.label}
                    </Link>
                  ))}
                  {pinMenuTabs.some(tab => tab.key === "worldline") ? (
                    <>
                    <Link href="/worldline/offerte" className={`nav-menu-item ${pathname === "/worldline/offerte" ? "active" : ""}`} role="menuitem">Offerte</Link>
                    <Link href="/worldline/testen" className={`nav-menu-item ${pathname === "/worldline/testen" ? "active" : ""}`} role="menuitem">Worldline testen</Link>
                    <Link href="/retourpinnen" className={`nav-menu-item ${pathname === "/retourpinnen" ? "active" : ""}`} role="menuitem">Retourpinnen</Link>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {mainTabs.map((tab) => (
            <Link
              key={tab.key}
              href={tab.href}
              className={`nav-button ${pathname.startsWith(tab.pathPrefix) ? "active" : ""}`}
            >
              {tab.label}
            </Link>
          ))}

          {adminMenuTabs.length > 0 ? (
            <div className="nav-menu" ref={adminMenuRef}>
              <button
                type="button"
                className={`nav-button nav-menu-trigger ${adminMenuOpen || adminMenuActive ? "active" : ""}`}
                onClick={() => {
                  setSalesMenuOpen(false);
                  setPinMenuOpen(false);
                  setAdminMenuOpen((open) => !open);
                }}
                aria-haspopup="menu"
                aria-expanded={adminMenuOpen}
              >
                Admin
                <ChevronDown size={13} className="account-menu-chevron" />
              </button>

              {adminMenuOpen ? (
                <div className="nav-menu-panel" role="menu">
                  {adminMenuTabs.map((tab) => (
                    <Link
                      key={tab.key}
                      href={tab.href}
                      className={`nav-menu-item ${(tab.key === "admin" ? pathname === tab.href : pathname.startsWith(tab.pathPrefix)) ? "active" : ""}`}
                      role="menuitem"
                    >
                      {tab.label}
                    </Link>
                  ))}
                  {role === "admin" ? <Link href="/admin/log" className={`nav-menu-item ${pathname === "/admin/log" ? "active" : ""}`} role="menuitem">Log</Link> : null}
                  {role === "admin" ? (
                    <Link href="/admin/instellingen" className={`nav-menu-item ${pathname === "/admin/instellingen" ? "active" : ""}`} role="menuitem">
                      Instellingen
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </nav>

        <div className="app-nav-account">
          <div className="appearance-menu" ref={appearanceMenuRef}>
            <button
              type="button"
              className={`appearance-menu-trigger ${appearanceMenuOpen ? "active" : ""}`}
              onClick={() => {
                setSalesMenuOpen(false);
                setPinMenuOpen(false);
                setAdminMenuOpen(false);
                setAppearanceMenuOpen((open) => !open);
              }}
              aria-label="Account en opmaak"
              aria-haspopup="dialog"
              aria-controls="account-appearance-panel"
              aria-expanded={appearanceMenuOpen}
              title="Account en opmaak"
            >
              <Settings size={17} aria-hidden="true" />
            </button>

            {appearanceMenuOpen ? (
              <div className="appearance-menu-panel" id="account-appearance-panel" role="dialog" aria-label="Account en opmaak">
                <div className="settings-account">
                  <div className="settings-account-avatar"><UserRound size={20} aria-hidden="true" /></div>
                  <div className="settings-account-copy">
                    <strong>{user.email}</strong>
                    <span><Users2 size={13} aria-hidden="true" />{role ? ROLE_LABELS[role] : "Sales"}</span>
                  </div>
                </div>
                <div className="settings-account-actions">
                  <Link href="/reset-password" className="account-menu-item">
                    <KeyRound size={15} aria-hidden="true" />
                    <span>Wachtwoord wijzigen</span>
                  </Link>
                  <button type="button" className="account-menu-item settings-logout" onClick={handleLogout} disabled={loggingOut}>
                    <LogOut size={15} aria-hidden="true" />
                    <span>{loggingOut ? "Uitloggen..." : "Uitloggen"}</span>
                  </button>
                </div>
                <details className="settings-appearance">
                  <summary>
                    <span>Opmaakprofiel<small>{APPEARANCE_PROFILES.find((profile) => profile.key === appearanceProfile)?.name}</small></span>
                    <ChevronDown size={16} aria-hidden="true" />
                  </summary>
                  <div className="appearance-menu-heading">
                    <span>Kies de uitstraling die bij je past.</span>
                  </div>

                  <div className="appearance-profile-list" role="group" aria-label="Opmaakprofiel">
                    {APPEARANCE_PROFILES.map((profile) => {
                      const active = profile.key === appearanceProfile;

                      return (
                        <button
                          type="button"
                          key={profile.key}
                          className={`appearance-profile-option ${active ? "active" : ""}`}
                          onClick={() => selectAppearanceProfile(profile.key)}
                          aria-pressed={active}
                        >
                          <span className={`appearance-profile-preview ${profile.key}`} aria-hidden="true">
                            <span />
                            <span />
                            <span />
                          </span>
                          <span className="appearance-profile-copy">
                            <strong>{profile.name}</strong>
                            <small>{profile.description}</small>
                          </span>
                          <span className="appearance-profile-check" aria-hidden="true">
                            {active ? <Check size={16} /> : null}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </details>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
