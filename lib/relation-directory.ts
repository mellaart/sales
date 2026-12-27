import { createHash } from "node:crypto";
import {
  contactPersonIsDeleted, getRelationName, isSoftwareRelation, mapPrimaryContact,
  mapRelationRow, mapWithConcurrency, unwrapContactPersonRow, type SmartTradeRelation,
} from "@/lib/smart-trade-api";
import { fetchWithSmartTradeTimeout, getSmartTradePullConfig, getSmartTradePullHeaders } from "@/lib/smart-trade-pull-test";

type Row = Record<string, unknown>;
function record(value: unknown): value is Row {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function text(...values: unknown[]) {
  for (const value of values) {
    if ((typeof value === "string" || typeof value === "number") && String(value).trim()) return String(value).trim();
  }
  return null;
}
function list(value: unknown): Row[] {
  const rows = record(value) ? value.data : value;
  if (!Array.isArray(rows) || !rows.every(record)) throw new Error("Onvolledige lijst.");
  return rows;
}

function hasMoreContacts(people: unknown) {
  if (!record(people) || !record(people.meta)) return false;
  const pagination = record(people.meta.pagination) ? people.meta.pagination : people.meta;
  return Number(pagination.total_pages ?? pagination.last_page) > 1;
}

async function pageOf(path: string, page: number, include?: string) {
  const url = new URL(getSmartTradePullConfig().baseUrl + path);
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", include ? "250" : "100");
  if (include) url.searchParams.set("include", include);
  const response = await fetchWithSmartTradeTimeout(url.toString(), getSmartTradePullHeaders(), "live", { redirect: "error" });
  if (!response.ok) throw new Error("Ophalen uit Smart Trade mislukt.");
  const body = await response.json();
  const rows = list(body.data);
  const pagination = body.meta?.pagination ?? body.pagination ?? body;
  const last = Number(pagination.total_pages ?? pagination.last_page);
  if ((last > page && !rows.length) || (pagination.current_page != null && Number(pagination.current_page) !== page)) {
    throw new Error("Onvolledige pagina.");
  }
  // Some contact endpoints are not paginated and ignore the page argument.
  const unpaged = !include && !Number.isFinite(last) && !body.links?.next && rows.length < 100;
  return { rows, done: !rows.length || last === page || unpaged };
}

// Don't use the capped, term-based quote search. Includes are not supported
// on every installation. Only request individual contacts for software customers.
async function contactsOf(relation: SmartTradeRelation) {
  if (relation.includedContactPersons != null) return relation.includedContactPersons;
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 100; page++) {
    const part = await pageOf("/relations/" + encodeURIComponent(relation.id) + "/contactpersons", page);
    const key = JSON.stringify(part.rows);
    if (seen.has(key)) throw new Error("Herhaalde contactpagina.");
    seen.add(key);
    rows.push(...part.rows.map(unwrapContactPersonRow));
    if (part.done) return rows;
  }
  throw new Error("Onvolledige contactpersonen.");
}

function toEntry(relation: SmartTradeRelation, people: Row[]) {
  const contacts = people.filter(row => !contactPersonIsDeleted(row)).map(row => {
    const person = mapPrimaryContact(row);
    return {
      id: text(row.id), name: person?.name ?? text(row.email) ?? "Contactpersoon",
      email: person?.email ?? text(row.email, row.emailAddress, row.email_address),
      phone: text(row.phone, row.phoneWork, row.phoneMobile, row.mobile, row.telephone),
    };
  }).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  // Never send the raw CRM record or custom fields to a device.
  const entry = {
    id: String(relation.id), name: getRelationName(relation), number: text(relation.debtorNumber),
    email: text(relation.email), phone: text(relation.phone, relation.phoneWork, relation.phoneMobile),
    postcode: text(relation.postcode), city: text(relation.city), contacts,
  };
  return { ...entry, version: createHash("sha256").update(JSON.stringify(entry)).digest("hex").slice(0, 32) };
}

async function loadDirectory() {
  let include = "customFields";
  let first;
  for (const key of ["contactPersons", "contactpersons"]) {
    const candidate = "customFields," + key;
    const probe = await pageOf("/relations", 1, candidate).catch(() => null);
    if (probe?.rows.some(row => row.contactPersons != null || row.contactpersons != null) &&
        probe.rows.some(row => row.customFields != null)) {
      include = candidate;
      first = probe;
      break;
    }
  }
  const customers: SmartTradeRelation[] = [];
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    if (page > 500) throw new Error("Onvolledige relatielijst.");
    const part = page === 1 && first ? first : await pageOf("/relations", page, include);
    if (part.rows.length && !part.rows.some(row => Object.hasOwn(row, "customFields"))) {
      throw new Error("Smart Trade-klantkenmerk ontbreekt.");
    }
    for (const row of part.rows) {
      const id = text(row.id);
      if (!id || !/^\d+$/.test(id) || seen.has(id)) throw new Error("Ongeldige relatiepagina.");
      seen.add(id);
      const fields = row.customFields == null ? [] : list(row.customFields);
      const relation = mapRelationRow({ ...row, id, customFields: fields });
      if (!relation || !isSoftwareRelation(relation) || contactPersonIsDeleted(row)) continue;
      const people = row.contactPersons ?? row.contactpersons;
      if (people == null || hasMoreContacts(people)) {
        relation.includedContactPersons = null;
      } else {
        relation.includedContactPersons = list(people).map(unwrapContactPersonRow);
      }
      customers.push(relation);
    }
    if (part.done) break;
  }
  let failed = false;
  return mapWithConcurrency(customers, 4, async customer => {
    if (failed) throw new Error("Synchronisatie onderbroken.");
    try {
      return toEntry(customer, await contactsOf(customer));
    } catch (error) {
      failed = true;
      throw error;
    }
  });
}

type Entries = Awaited<ReturnType<typeof loadDirectory>>;
const history = new Map<string, Record<string, string>>();
let snapshot: { entries: Entries; until: number; cursor: string } | undefined;
let updating: Promise<void> | undefined;
let retryAfter = 0;

// Share a source refresh across phones. Polling requests carry no customer data.
// Publish only complete snapshots, so failed pages cannot turn into deletions.
export function currentDirectory() {
  if (snapshot && Date.now() < snapshot.until) return snapshot;
  if (Date.now() < retryAfter) throw new Error("Synchronisatie mislukt.");
  updating ??= loadDirectory().then(entries => {
    const versions = Object.fromEntries(entries.map(entry => [entry.id, entry.version]));
    const cursor = createHash("sha256").update(JSON.stringify(versions)).digest("hex");
    history.set(cursor, versions);
    if (history.size > 32) history.delete(history.keys().next().value!);
    snapshot = { entries, cursor, until: Date.now() + 60_000 };
  }).catch(() => {
    retryAfter = Date.now() + 30_000;
  }).finally(() => { updating = undefined; });
  return null;
}

export function changes(current: NonNullable<typeof snapshot>, cursor: string, fallback?: Record<string, string>) {
  const { entries } = current;
  if (cursor === current.cursor) return { cursor, updated: [], removed: [] };
  const known = cursor ? history.get(cursor) ?? fallback : {};
  // After restart or eviction ask once for the device's per-record versions.
  if (!known) return { needVersions: true };

  const missing = new Set(Object.keys(known));
  const updated = entries.filter(entry => {
    missing.delete(entry.id);
    return known[entry.id] !== entry.version;
  });
  return { cursor: current.cursor, updated, removed: [...missing] };
}
