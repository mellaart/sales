const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

function load(name, deps = {}) {
  const mod = { exports: {} };
  const code = ts.transpileModule(readFileSync("lib/" + name + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  new Function("module", "exports", "require", code)(mod, mod.exports, id => deps[id] ?? {});
  return mod.exports;
}

test("consultants may edit a colleague's records without taking ownership or gaining admin actions", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create table deals(id text primary key, user_id text, customer_name text, archived_at timestamp, updated_at timestamp);
    create table implementations(id text primary key, deal_id text, created_by text, assigned_consultant_id text,
      customer_name text, status text, notes text, updated_at timestamp);
    insert into deals values ('d','alice','Test');
    insert into implementations values ('i','d','alice','alice','Test','planned');
  `);
  const tabs = load("role-tabs");
  let access = tabs.ROLE_TAB_ACCESS;
  const deps = {
    "@/lib/role-tabs": tabs,
    "@/lib/protected-admin": load("protected-admin"),
    "@/lib/role-tab-access-storage": { readLocalRoleTabAccess: async () => access },
    "@/lib/local-db": { query: db.query.bind(db) },
    "@/lib/implementation-assets-progress": { withImplementationAssetProgress: rows => rows },
  };
  deps["@/lib/local-auth"] = load("local-auth", deps);
  const { executeLocalTableQuery } = load("local-table", deps);
  const { requireImplementationAccess } = load("implementation-access", deps);
  const actor = { user: { id: "bob" }, profile: { role: "consultant" } };
  const run = (table, action, payload) => executeLocalTableQuery({
    table, action, payload, filters: action === "select" ? [] :
      [{ column: "id", op: "eq", value: table === "deals" ? "d" : "i" }],
  }, actor);
  for (const table of ["deals", "implementations"]) assert.equal((await run(table, "select")).data.length, 1);
  assert.equal((await requireImplementationAccess("i", actor, "write")).ok, true);
  assert.equal((await run("deals", "update", { customer_name: "New" })).data[0].user_id, "alice");
  assert.equal((await run("deals", "update", { user_id: "alice", customer_name: "Saved" })).data[0].customer_name, "Saved");
  const [saved] = (await run("implementations", "update", { notes: "OK", status: "in_progress" })).data;
  assert.equal(saved.notes, "OK");
  assert.equal(saved.created_by, "alice");
  assert.equal(saved.assigned_consultant_id, "alice");
  assert.equal((await run("deals", "update", { user_id: "bob" })).data.length, 0);
  assert.equal((await run("deals", "update", { archived_at: new Date() })).data.length, 0);
  assert.ok((await run("deals", "delete")).error);
  await assert.rejects(run("implementations", "update", { assigned_consultant_id: "bob" }), /toewijzen/);
  await assert.rejects(run("implementations", "update", { status: "cancelled" }), /Alleen/);
  access = tabs.normalizeRoleTabAccess({ consultant: { deals: "read", implementation: "read" } });
  await assert.rejects(run("implementations", "update", { notes: "No" }), /leesrechten/);
  await assert.rejects(run("deals", "update", { customer_name: "No" }), /leesrechten/);
  assert.equal((await requireImplementationAccess("i", actor, "write")).status, 403);
  actor.profile.role = "sales";
  for (const table of ["deals", "implementations"]) assert.equal((await run(table, "select")).data.length, 0);
});
