import { createHash } from "node:crypto";
import {
  contactPersonIsDeleted, getRelationName, isMobileCustomer, mapPrimaryContact,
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

function paginationOf(value: unknown): Row {
  if (!record(value)) return {};
  const meta = record(value.meta) ? value.meta : {};
  if (record(meta.pagination)) return meta.pagination;
  if (record(value.pagination)) return value.pagination;
  return { ...value, ...meta };
}

function hasMorePages(value: unknown) {
  const pagination = paginationOf(value);
  return Number(pagination.total_pages ?? pagination.last_page) > 1 ||
    Boolean(record(value) && record(value.links) && value.links.next);
}

async function pageOf(path: string, page: number, include?: string) {
  const url = new URL(getSmartTradePullConfig().baseUrl + path);
  url.searchParams.set("page", String(page));
  url.searchParams.set("per_page", include ? "250" : "100");
  if (include) url.searchParams.set("include", include);
  const response = await fetchWithSmartTradeTimeout(url.toString(), getSmartTradePullHeaders(), "live", { redirect: "error" });
  if (!response.ok) throw new Error("Ophalen uit Smart Trade mislukt.");
  const body = await response.json();
  const data = body.data ?? body;
  const rows = list(!include && record(data) ? data.addresses ?? data.items ?? data.results ?? data : data);
  const pagination = paginationOf(body);
  const last = Number(pagination.total_pages ?? pagination.last_page);
  if ((last > page && !rows.length) || (pagination.current_page != null && Number(pagination.current_page) !== page)) {
    throw new Error("Onvolledige pagina.");
  }
  // Some nested endpoints are not paginated and ignore the page argument.
  const unpaged = !include && !Number.isFinite(last) && !body.links?.next && rows.length < 100;
  return { rows, done: !rows.length || last === page || unpaged };
}

// Request missing or paginated collections only for the selected mobile customers.
async function relatedRows(id: string | number, collection: "addresses" | "contactpersons") {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (let page = 1; page <= 100; page++) {
    const part = await pageOf("/relations/" + encodeURIComponent(id) + "/" + collection, page);
    const key = JSON.stringify(part.rows);
    if (seen.has(key)) throw new Error("Herhaalde pagina.");
    seen.add(key);
    rows.push(...part.rows.map(unwrapContactPersonRow));
    if (part.done) return rows;
  }
  throw new Error("Onvolledige lijst.");
}

function flag(value: unknown) {
  return value === true || value === 1 || value === "1" || value === "true";
}

export function addressFields(row: Row) {
  const number = text(row.number, row.houseNumber);
  const suffix = text(row.numberAddition, row.houseNumberAddition, row.addition);
  return {
    ...(text(row.id, row.addressId) ? {id: text(row.id, row.addressId)} : {}),
    ...(text(row.addressName) ? {name: text(row.addressName)} : {}),
    ...(text(row.district) ? {district: text(row.district)} : {}),
    street: text(row.street),
    number: number && suffix && !number.endsWith(suffix) ? number + suffix : number,
    postcode: text(row.postcode, row.postalCode),
    city: text(row.city),
    country: text(row.country, row.countryCode),
    isContact: flag(row.isContact ?? row.contact),
    isDelivery: flag(row.isDelivery ?? row.delivery),
  };
}

function directoryAddresses(rows: Row[]) {
  const unique = new Map<string, ReturnType<typeof addressFields>>();
  for (const row of rows) {
    if (contactPersonIsDeleted(row)) continue;
    const address = addressFields(row);
    const { street, number, postcode, city, country } = address;
    if (!street && !postcode && !city) continue;
    const key = address.id ?? JSON.stringify([street, number, postcode?.replace(/\s/g, ""), city, country]).toLowerCase();
    const previous = unique.get(key);
    if (previous) {
      previous.isContact ||= address.isContact;
      previous.isDelivery ||= address.isDelivery;
    } else {
      unique.set(key, address);
    }
  }
  return [...unique.values()].sort((a, b) =>
    Number(b.isContact) - Number(a.isContact) || Number(b.isDelivery) - Number(a.isDelivery)
    || JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function toEntry(relation: SmartTradeRelation, people: Row[], locations: Row[]) {
  const addresses = directoryAddresses(locations);
  const primary = addresses[0];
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
    postcode: primary?.postcode ?? null, city: primary?.city ?? null, addresses, contacts,
  };
  return { ...entry, version: createHash("sha256").update(JSON.stringify(entry)).digest("hex").slice(0, 32) };
}

async function loadDirectory() {
  let include = "customFields";
  let first;
  // Prefer one request per page. Older installations reject unknown includes.
  for (const candidate of [
    "customFields,contactPersons,addresses", "customFields,contactpersons,addresses",
    "customFields,contactPersons", "customFields,contactpersons", "customFields,addresses",
  ]) {
    const probe = await pageOf("/relations", 1, candidate).catch(() => null);
    if (!probe?.rows.some(row => row.customFields != null)) continue;
    const contacts = probe.rows.some(row => row.contactPersons != null || row.contactpersons != null);
    const addresses = probe.rows.some(row => row.addresses != null);
    if (contacts || addresses) {
      include = candidate;
      first = probe;
      if (contacts) break;
    }
  }
  const customers: { relation: SmartTradeRelation; locations: Row[] | null }[] = [];
  const seen = new Set<string>();
  for (let page = 1; ; page++) {
    if (page > 500) throw new Error("Onvolledige relatielijst.");
    const part = page === 1 && first ? first : await pageOf("/relations", page, include);
    if (part.rows.length && !part.rows.some(row => Object.hasOwn(row, "customFields"))) {
      throw new Error("Klantkenmerken ontbreken.");
    }
    for (const row of part.rows) {
      const id = text(row.id);
      if (!id || !/^\d+$/.test(id) || seen.has(id)) throw new Error("Ongeldige relatiepagina.");
      seen.add(id);
      const fields = row.customFields == null ? [] : list(row.customFields);
      const relation = mapRelationRow({ ...row, id, customFields: fields });
      if (!relation || !isMobileCustomer(relation) || contactPersonIsDeleted(row)) continue;
      const people = row.contactPersons ?? row.contactpersons;
      if (people == null || hasMorePages(people)) {
        relation.includedContactPersons = null;
      } else {
        relation.includedContactPersons = list(people).map(unwrapContactPersonRow);
      }
      const locations = row.addresses == null || hasMorePages(row.addresses)
        ? null : list(row.addresses).map(unwrapContactPersonRow);
      customers.push({ relation, locations });
    }
    if (part.done) break;
  }
  let failed = false;
  return mapWithConcurrency(customers, 4, async customer => {
    if (failed) throw new Error("Synchronisatie onderbroken.");
    try {
      const { relation, locations } = customer;
      const people = relation.includedContactPersons ?? await relatedRows(relation.id, "contactpersons");
      const addresses = locations ?? await relatedRows(relation.id, "addresses");
      return toEntry(relation, people, addresses);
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
let revision = 0;

// Share a source refresh across phones. Polling requests carry no customer data.
// Publish only complete snapshots, so failed pages cannot turn into deletions.
export function currentDirectory() {
  if (snapshot && Date.now() < snapshot.until) return snapshot;
  if (Date.now() < retryAfter) throw new Error("Synchronisatie mislukt.");
  const start = revision;
  updating ??= loadDirectory().then(entries => {
    if (revision !== start) return;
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

// A detail read always uses the source, including the current customer flags.
// Only allow a contact returned by this relation's own collection.
export async function editableRecord(id: string, contactId: string | null) {
  const url = new URL(getSmartTradePullConfig().baseUrl + "/relations/" + id);
  url.searchParams.set("include", "customFields");
  const response = await fetchWithSmartTradeTimeout(url.toString(), getSmartTradePullHeaders(), "live", { redirect: "error" });
  if (!response.ok) throw new Error("Relatie ophalen mislukt.");
  const json = await response.json();
  const row = json.data ?? json;
  if (!record(row) || text(row.id) !== id || contactPersonIsDeleted(row)) return null;
  const relation = mapRelationRow({ ...row, id, customFields: list(row.customFields ?? []) });
  if (!relation || !isMobileCustomer(relation)) return null;
  if (contactId === null) return row;
  const people = await relatedRows(id, "contactpersons");
  return people.find(person => text(person.id) === contactId && !contactPersonIsDeleted(person)) ?? null;
}

export async function activeAddresses(id: string) {
  return (await relatedRows(id, "addresses")).filter(row => !contactPersonIsDeleted(row)).map(addressFields);
}

export async function activeContacts(id: string) {
  return (await relatedRows(id, "contactpersons")).filter(person => !contactPersonIsDeleted(person));
}

export function invalidateDirectory() {
  snapshot = undefined;
  retryAfter = 0;
  // Do not publish a scan started before the write.
  revision++;
}
