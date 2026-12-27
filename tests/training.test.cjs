const assert = require("node:assert/strict");
const { test } = require("node:test");
const { createHash, randomBytes } = require("node:crypto");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

const key = randomBytes(24).toString("base64url");
const identity = { trainingEmail: "demo@example.invalid", trainingKeyDigest: createHash("sha256").update(key).digest("hex") };
const source = readFileSync(require.resolve("../lib/training.ts"), "utf8");
const mod = { exports: {} };
new Function("require", "exports", ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 }
}).outputText)(name => {
  if (name === "./training-identity") return identity;
  // No production modules or network clients in the training environment.
  assert.equal(name, "node:crypto");
  return require(name);
}, mod.exports);
const { startTrainingSession, trainingResponse } = mod.exports;

function run(token, path, body) {
  const data = body && JSON.stringify(body);
  const request = new Request("https://example.invalid/", !body ? {} : {
    method: "POST", body: data, headers: { "content-type": "application/json", "content-length": String(Buffer.byteLength(data)) }
  });
  return trainingResponse(request, path, token);
}

test("isolated training sessions, no employee grants, no privileged or external actions", async t => {
  assert.equal(startTrainingSession(randomBytes(24).toString("base64url")), null);
  const a = startTrainingSession(key).access_token, b = startTrainingSession(key).access_token;
  assert.notEqual(a, b);
  assert.equal((await run("training.invalid", "local/auth/session")).status, 401);
  for (const path of ["local/auth/device", "admin/role-tabs", "outlook/send", "smart-trade/relations", "deals/42/order", "new/unknown"]) {
    assert.equal((await run(a, path, {})).status, 403);
  }
  for (const table of ["profiles", "app_settings", "app_sessions", "audit_log", "__proto__"]) {
    assert.equal((await run(a, "local/data", { table, action: "insert", payload: {} })).status, 403);
  }
  const directory = (await (await run(a, "local/relations", {cursor:""})).json()).data;
  assert.deepEqual(directory.updated.map(r=>r.id), ["42"]);
  assert.equal(directory.updated[0].addresses[0].street, "Demolaan");
  assert.equal(directory.updated[0].contacts[0].email, "sam@example.invalid");
  assert.deepEqual((await (await run(a, "local/relations", {cursor:directory.cursor})).json()).data.updated, []);
  const created = await run(a, "local/data", { table: "deals", action: "insert", single: true, payload: { user_id: "other" } });
  const { data } = await created.json();
  assert.ok(data.id);
  assert.notEqual(data.user_id, "other");
  const filters = [{ column: "id", op: "eq", value: data.id }];
  const select = { table: "deals", action: "select", filters, single: true };
  const change = await run(a, "local/data", { ...select, action: "update", payload: { customer_name: "Test" } });
  assert.equal((await change.json()).data.customer_name, "Test");
  assert.equal((await (await run(b, "local/data", select)).json()).data, null);
  assert.equal((await run(a, "local/auth/logout", {})).status, 200);
  assert.equal((await run(a, "local/auth/session")).status, 401);
  assert.equal((await run(b, "local/auth/session")).status, 200);
  t.mock.method(Date, "now", () => 4102444800000);
  assert.equal((await run(b, "local/auth/session")).status, 401);
});
