import type { UserRole } from "@/lib/supabase";

export type AppTabKey =
  | "calculator"
  | "deals"
  | "relations"
  | "assetDirectory"
  | "implementation"
  | "assets"
  | "worldline"
  | "ccv"
  | "testen"
  | "prices"
  | "postcode"
  | "worldlineMcc"
  | "workActivities"
  | "mailchimp"
  | "admin"
  | "log";

export type AppTabConfig = {
  key: AppTabKey;
  label: string;
  href: string;
  pathPrefix: string;
};

export type TabPermission = "none" | "read" | "write";
export type RoleTabAccessMap = Record<UserRole, Record<AppTabKey, TabPermission>>;

export const USER_ROLES: UserRole[] = [
  "sales",
  "support",
  "support_plus",
  "consultant",
  "worldline",
  "worldline_consultant",
  "manager",
  "admin",
];

export const ROLE_LABELS: Record<UserRole, string> = {
  sales: "Sales",
  support: "Support",
  support_plus: "Support Plus",
  consultant: "Consultant",
  worldline: "Support Pin",
  worldline_consultant: "Consultant Pin",
  manager: "Manager",
  admin: "Admin",
};

export const APP_TABS: AppTabConfig[] = [
  { key: "calculator", label: "Nieuwe klant", href: "/calculator", pathPrefix: "/calculator" },
  { key: "relations", label: "Relaties (app)", href: "/relaties", pathPrefix: "/relaties" },
  { key: "assetDirectory", label: "Assets (app)", href: "/app-assets", pathPrefix: "/app-assets" },
  { key: "deals", label: "Deals", href: "/deals", pathPrefix: "/deals" },
  { key: "implementation", label: "Implementatie", href: "/implementatie", pathPrefix: "/implementatie" },
  { key: "assets", label: "Offerte", href: "/assets", pathPrefix: "/assets" },
  { key: "worldline", label: "Pin", href: "/worldline", pathPrefix: "/worldline" },
  { key: "ccv", label: "CCV", href: "/ccv", pathPrefix: "/ccv" },
  { key: "testen", label: "Testen", href: "/testen", pathPrefix: "/testen" },
  { key: "prices", label: "Prijzen", href: "/prijzen", pathPrefix: "/prijzen" },
  { key: "postcode", label: "Postcode", href: "/postcode", pathPrefix: "/postcode" },
  { key: "worldlineMcc", label: "Pin MCC", href: "/worldline-mcc", pathPrefix: "/worldline-mcc" },
  { key: "workActivities", label: "Werkzaamheden", href: "/werkzaamheden", pathPrefix: "/werkzaamheden" },
  { key: "mailchimp", label: "Mailchimp", href: "/mailchimp", pathPrefix: "/mailchimp" },
  { key: "log", label: "Log", href: "/admin/log", pathPrefix: "/admin/log" },
  { key: "admin", label: "Gebruikers", href: "/gebruikers", pathPrefix: "/gebruikers" },
];

export const ROLE_TAB_ACCESS: RoleTabAccessMap = {
  sales: buildRoleAccess(["calculator", "deals", "assets", "implementation"], ["relations", "assetDirectory"]),
  consultant: buildRoleAccess(["deals", "assets", "implementation"], ["prices", "postcode"]),
  support: buildRoleAccess(["deals", "assets", "testen"]),
  support_plus: buildRoleAccess(["deals", "assets"], ["prices", "postcode"]),
  worldline: buildRoleAccess(["worldline", "ccv"]),
  worldline_consultant: buildRoleAccess(["worldline", "ccv"]),
  manager: buildRoleAccess(["calculator", "deals", "assets", "testen"], ["implementation"]),
  admin: buildRoleAccess([
    "calculator",
    "deals",
    "implementation",
    "assets",
    "worldline",
    "ccv",
    "testen",
    "prices",
    "postcode",
    "worldlineMcc",
    "workActivities",
    "mailchimp",
    "admin",
  ], ["log", "relations", "assetDirectory"]),
};

const VALID_TAB_KEYS = new Set<AppTabKey>(APP_TABS.map((tab) => tab.key));
const VALID_TAB_PERMISSIONS = new Set<TabPermission>(["none", "read", "write"]);
const PERMISSION_LEVEL: Record<TabPermission, number> = {
  none: 0,
  read: 1,
  write: 2,
};
const MINIMUM_ROLE_TAB_ACCESS: Partial<Record<UserRole, Partial<Record<AppTabKey, TabPermission>>>> = {
  consultant: {
    prices: "read",
    postcode: "read",
  },
  manager: {
    implementation: "read",
  },
};

export function allowsWriteOption(role: UserRole, tab: AppTabKey) {
  if (tab === "relations") return role === "manager" || role === "admin";
  return tab !== "log" && tab !== "assetDirectory";
}

function buildRoleAccess(writeTabs: AppTabKey[], readTabs: AppTabKey[] = []): Record<AppTabKey, TabPermission> {
  const writeTabSet = new Set(writeTabs);
  const readTabSet = new Set(readTabs);

  return APP_TABS.reduce((access, tab) => {
    const readOnly = tab.key === "log" || tab.key === "relations" || tab.key === "assetDirectory";
    access[tab.key] = writeTabSet.has(tab.key) ? (readOnly ? "read" : "write") : readTabSet.has(tab.key) ? "read" : "none";
    return access;
  }, {} as Record<AppTabKey, TabPermission>);
}

function normalizePermission(value: unknown): TabPermission {
  if (typeof value === "string" && VALID_TAB_PERMISSIONS.has(value as TabPermission)) {
    return value as TabPermission;
  }

  if (value === true) return "write";
  return "none";
}

function maxPermission(currentPermission: TabPermission, minimumPermission: TabPermission) {
  return PERMISSION_LEVEL[currentPermission] >= PERMISSION_LEVEL[minimumPermission]
    ? currentPermission
    : minimumPermission;
}

function applyMinimumRoleTabAccess(access: RoleTabAccessMap) {
  return USER_ROLES.reduce((nextAccess, role) => {
    const minimumAccess = MINIMUM_ROLE_TAB_ACCESS[role];

    if (!minimumAccess) {
      nextAccess[role] = access[role];
      return nextAccess;
    }

    nextAccess[role] = APP_TABS.reduce((roleAccess, tab) => {
      const minimumPermission = minimumAccess[tab.key];
      roleAccess[tab.key] = minimumPermission
        ? maxPermission(access[role][tab.key], minimumPermission)
        : access[role][tab.key];
      return roleAccess;
    }, {} as Record<AppTabKey, TabPermission>);

    return nextAccess;
  }, {} as RoleTabAccessMap);
}

export function normalizeRoleTabAccess(input: unknown): RoleTabAccessMap {
  const source = input && typeof input === "object" ? (input as Partial<Record<UserRole, unknown>>) : {};

  const normalizedAccess = USER_ROLES.reduce((access, role) => {
    const rawRoleAccess = source[role];

    if (Array.isArray(rawRoleAccess)) {
      const writeTabs = rawRoleAccess.filter((tabKey): tabKey is AppTabKey => {
        if (typeof tabKey !== "string") return false;
        return VALID_TAB_KEYS.has(tabKey as AppTabKey);
      });

      access[role] = buildRoleAccess(writeTabs);
      access[role].relations = ROLE_TAB_ACCESS[role].relations;
      if (access[role].relations !== "none" && access[role].assets !== "none") access[role].assetDirectory = "read";
      return access;
    }

    const rawPermissions =
      rawRoleAccess && typeof rawRoleAccess === "object"
        ? (rawRoleAccess as Partial<Record<AppTabKey, unknown>>)
        : ROLE_TAB_ACCESS[role];

    access[role] = APP_TABS.reduce((roleAccess, tab) => {
      const rawPermission = rawPermissions[tab.key];
      roleAccess[tab.key] =
        rawPermission === undefined ? ROLE_TAB_ACCESS[role][tab.key] : normalizePermission(rawPermission);
      // Legacy booleans granted visibility only for the mobile directory.
      if (roleAccess[tab.key] === "write" && (!allowsWriteOption(role, tab.key) ||
          (tab.key === "relations" && rawPermission !== "write"))) roleAccess[tab.key] = "read";
      return roleAccess;
    }, {} as Record<AppTabKey, TabPermission>);
    // Only migrate roles that already receive the asset cache. Explicit choices always win.
    if (rawPermissions.assetDirectory === undefined) {
      access[role].assetDirectory = access[role].relations !== "none" && access[role].assets !== "none" ? "read" : "none";
    }

    return access;
  }, {} as RoleTabAccessMap);

  return applyMinimumRoleTabAccess(normalizedAccess);
}

export function getTabPermission(
  role: UserRole | null,
  tabKey: AppTabKey,
  accessMap: RoleTabAccessMap = ROLE_TAB_ACCESS,
): TabPermission {
  if (!role) return "none";
  return accessMap[role]?.[tabKey] ?? "none";
}

export function canAccessTab(
  role: UserRole | null,
  tabKey: AppTabKey,
  accessMap: RoleTabAccessMap = ROLE_TAB_ACCESS,
) {
  return getTabPermission(role, tabKey, accessMap) !== "none";
}

export function canWriteTab(
  role: UserRole | null,
  tabKey: AppTabKey,
  accessMap: RoleTabAccessMap = ROLE_TAB_ACCESS,
) {
  return !!role && allowsWriteOption(role, tabKey) && getTabPermission(role, tabKey, accessMap) === "write";
}

export function getAccessibleTabs(role: UserRole | null, accessMap: RoleTabAccessMap = ROLE_TAB_ACCESS) {
  return APP_TABS.filter((tab) => tab.key !== "relations" && tab.key !== "assetDirectory" && canAccessTab(role, tab.key, accessMap));
}
