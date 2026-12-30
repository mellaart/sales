import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { trainingEmail, trainingKeyDigest } from "./training-identity";

// All state is per session and local to the Next.js process. No application
// database, production authentication, file store, mail or CRM dependencies.
type Row = Record<string, unknown>;
const owner = "10000000-0000-4000-8000-000000000001";
const profile = { id: owner, email: trainingEmail, role: "sales", full_name: "Demo Adviseur" };
const user = { id: owner, email: trainingEmail, user_metadata: { ...profile, must_set_password: false } };
const relation = { id: "42", name: "Demo Tuinen", email: "tuinen@example.invalid", debtorNumber: "42", postcode: "1234 AB" };

function seed() {
  const day = (offset: number) => new Date(Date.now() + offset * 86400000).toISOString();
  const deal = {
    id: randomUUID(), user_id: owner, customer_name: relation.name, customer_email: relation.email,
    contact_name: "Sam Voorbeeld", sales_name: profile.full_name, quote_title: "Prijsvoorstel Smart Trade",
    package_key: "starter", package_name: "Starter", total_users: 1, monthly_total: 99,
    implementation_total: 1200, monthly_base: 99, contract_value: 2388, annual_recurring: 1188,
    contract_months: 1, discount_pct: 0, manual_monthly_adjustment: 0, manual_implementation_adjustment: 0,
    include_vat: false, modules: [], calculator_inputs: { selectedPackage: "starter", quantities: {}, extraUsers: 0 },
    notes: "Fictieve offerte voor de testomgeving.", created_at: day(-1), updated_at: day(-1),
  };
  const accepted = { ...deal, id: randomUUID(), customer_name: "Demo Kwekerij", customer_email: "kwekerij@example.invalid",
    accepted_at: day(-3), created_at: day(-5), accepted_by_name: "Sam Voorbeeld" };
  const implementation = { id: randomUUID(), deal_id: accepted.id, customer_name: accepted.customer_name,
    assigned_consultant_name: profile.full_name, assigned_consultant_id: owner, status: "in_progress",
    planned_go_live_date: day(24).slice(0, 10), implementation_start_date: day(-2).slice(0, 10),
    progress: {}, created_at: day(-3), updated_at: day(-2) };
  return {
    expires: Math.floor(Date.now() / 1000) + 36000,
    deals: [deal, accepted] as Row[], implementations: [implementation] as Row[],
    preferences: new Map<string, Row>(), bytes: 0,
  };
}

type Training = ReturnType<typeof seed>;
const scope = globalThis as typeof globalThis & { trainingSessions?: Map<string, Training> };
const sessions = scope.trainingSessions ??= new Map<string, Training>();
function expire() {
  for (const [id, state] of sessions) if (state.expires <= Date.now() / 1000) sessions.delete(id);
}
function session(access_token: string, state: Training) {
  return { access_token, expires_at: state.expires, user };
}
export function startTrainingSession(password: string) {
  if (password.length !== 32 || !timingSafeEqual(createHash("sha256").update(password).digest(), Buffer.from(trainingKeyDigest, "hex"))) return null;
  expire();
  if (sessions.size >= 24) return null;
  const token = "training." + randomBytes(32).toString("base64url");
  const state = seed();
  sessions.set(token, state);
  return session(token, state);
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const deny = () => json({ error: "Deze actie is uitgeschakeld in de testomgeving." }, 403);
const row = (value: unknown): value is Row => typeof value === "object" && !!value && !Array.isArray(value);
function data(state: Training, query: Row) {
  const { table, action, filters = [], payload } = query;
  if (table !== "profiles" && table !== "deals" && table !== "implementations") return deny();
  if (!Array.isArray(filters) || filters.length > 12) return deny();
  const rows: Row[] = table === "profiles" ? [profile] : state[table];
  let found = rows.filter(item => filters.every(f => row(f) && typeof f.column === "string" &&
    Object.hasOwn(item, f.column) && (f.op === "eq" ? item[f.column] === f.value :
      f.op === "in" && Array.isArray(f.value) && f.value.includes(item[f.column]))));
  if (action !== "select") {
    if (table === "profiles" || !row(payload)) return deny();
    const updated_at = new Date().toISOString();
    if (action === "insert" && table === "deals" && rows.length < 60) {
      const item = { ...payload, id: randomUUID(), user_id: owner, created_at: updated_at, updated_at };
      rows.unshift(item);
      found = [item];
    } else if (action === "update" && found.length === 1 && filters.some(f => f.column === "id" && f.op === "eq")) {
      const item = found[0];
      const next = { ...item, ...payload, id: item.id, user_id: owner, created_at: item.created_at, updated_at };
      rows[rows.indexOf(item)] = next;
      found = [next];
    } else return deny();
  }
  if (typeof query.limit === "number") found = found.slice(0, Math.max(0, query.limit));
  return json({ data: query.single || query.maybeSingle ? found[0] ?? null : found });
}

export async function trainingResponse(request: Request, path: string, token: string) {
  expire();
  const state = sessions.get(token);
  if (!state) return json({ error: "Testaanmelding verlopen." }, 401);
  if (request.method === "GET") {
    switch (path) {
      case "local/auth/session": return json({ data: { session: session(token, state), user } });
      case "admin/role-tabs": return json({ storageReady: true, roleTabAccess: {
        sales: { relations: "read", calculator: "write", deals: "write", assets: "write", implementation: "write" },
      } });
      case "prices": return json({ pricingConfig: {} });
      case "dashboard/customer-activities": return json({ activities: [] });
      case "smart-trade/relations/search": return json({ relations: [relation] });
      case "smart-trade/relations/42": return json({ relation, primaryContact: { name: "Sam Voorbeeld" } });
      case "smart-trade/assets/by-relation": return json({ assets: [
        { id: "812", name: "Smart Trade Starter licentie eerste gebruiker", assetClass: "Smart Trade", quantity: 1 },
      ] });
      case "deals/consultants": return json({ consultants: [profile] });
      case "deal-approvals": return json({ approvals: [] });
      case "customer-intakes": return json({ intakes: [] });
    }
    if (/^deals\/[\w-]+\/attachments$/.test(path)) return json({ attachments: [] });
  }
  if (request.method === "POST" && path === "local/auth/logout") {
    sessions.delete(token);
    return json({ data: true });
  }
  if (request.method === "POST" && path === "local/assets") {
    const body = await request.json().catch(() => null);
    const cursor = "demo-assets-1";
    const item = { id: "812", owner: "42", name: "Smart Trade Starter licentie eerste gebruiker", quantity: 1, version: "demo-1" };
    return json({ data: { cursor, updated: body?.cursor === cursor ? [] : [item], removed: [] } });
  }
  if (request.method === "POST" && path === "local/relations") {
    const body = await request.json().catch(() => null);
    const cursor = "demo-directory-2";
    const item = { ...relation, number: "42", version: "demo-2", city: "Voorbeeldstad",
      addresses: [{ street: "Demolaan", number: "42", postcode: relation.postcode, city: "Voorbeeldstad",
        country: "NL", isContact: true, isDelivery: true }],
      contacts: [{ id: "1", name: "Sam Voorbeeld", email: "sam@example.invalid" }] };
    return json({ data: { cursor, updated: body?.cursor === cursor ? [] : [item], removed: [] } });
  }
  const prefs = path === "me/assets-preferences" || path === "me/implementation-preferences";
  if (prefs && request.method === "GET") return json(state.preferences.get(path) ?? {});
  if (request.method !== "POST" || (!prefs && path !== "local/data")) return deny();
  if (!request.headers.get("content-type")?.startsWith("application/json")) return deny();
  const size = Number(request.headers.get("content-length") ?? -1);
  if (size < 0 || size > 131072) return deny();
  const body: unknown = await request.json().catch(() => null);
  if (!row(body)) return deny();
  if (body.action !== "select" || prefs) {
    state.bytes += size;
    if (state.bytes > 2_000_000) return deny();
  }
  if (!prefs) return data(state, body);
  const values = Object.fromEntries(Object.entries(body).filter(([, value]) => typeof value === "boolean"));
  state.preferences.set(path, { ...state.preferences.get(path), ...values });
  return json(state.preferences.get(path));
}
