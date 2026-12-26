const assert = require("node:assert/strict");
const { before, beforeEach, after, test } = require("node:test");
const { readFileSync } = require("node:fs");
const { resolve } = require("node:path");
const { createHash } = require("node:crypto");

const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

const root = resolve(__dirname, "..");
const db = new PGlite();

async function query(sql, values = [], executor = db) {
  const result = await executor.query(sql, values);
  return { rows: result.rows, rowCount: result.affectedRows || result.rows.length };
}

function loader(overrides) {
  const cache = new Map();
  return function load(name) {
    if (Object.hasOwn(overrides, name)) return overrides[name];
    if (!name.startsWith("@/")) return require(name);
    if (cache.has(name)) return cache.get(name).exports;
    const filename = resolve(root, `${name.slice(2)}.ts`);
    const module = { exports: {} };
    cache.set(name, module);
    const code = ts.transpileModule(readFileSync(filename, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    new Function("require", "module", "exports", code)(load, module, module.exports);
    return module.exports;
  };
}

const load = loader({
  "@/lib/local-db": {
    ensureLocalSchema: async () => {},
    query, queryWithoutSchema: query,
    withTransaction: callback => db.transaction(tx => callback({ query: (sql, values) => query(sql, values, tx) })),
  },
  "@/lib/two-factor": {
    decryptTwoFactorSecret: () => "fixture", verifyTotpCode: (_, code) => code === "123456",
  },
});
const auth = load("@/lib/local-auth");
const verify = load("@/app/api/local/auth/2fa/verify/route");
const device = load("@/app/api/local/auth/device/route");

before(async () => {
  const source = ts.createSourceFile("local-db.ts", readFileSync(resolve(root, "lib/local-db.ts"), "utf8"), ts.ScriptTarget.Latest);
  let schema;
  const visit = (node) => {
    if (ts.isNoSubstitutionTemplateLiteral(node) && node.text.includes("create table if not exists public.profiles")) schema = node.text;
    ts.forEachChild(node, visit);
  };
  visit(source);
  assert.ok(schema, "Use the real schema migration");
  // gen_random_uuid is built into PostgreSQL; PGlite does not need the pgcrypto extension.
  await db.exec(schema.replace("create extension if not exists pgcrypto;", ""));
});


const user = "00000000-0000-4000-8000-000000000001";
beforeEach(async () => {
  await db.exec("truncate public.profiles cascade");
  await query("insert into profiles(id,email,password_hash,two_factor_enabled,two_factor_secret) values ($1,'demo@example.test','fixture',true,'demo')", [user]);
  await query("insert into app_2fa_challenges (token_hash,user_id,mode,expires_at) values ($1,$2,'verify',now()+interval '10 minutes')",
    [createHash("sha256").update("challenge").digest("hex"),user]);
});
after(() => db.close());

function request(payload, token) {
  return new Request("https://example.test/", {
    method: "POST", body: JSON.stringify(payload),
    headers: token ? { authorization: "Bearer " + token } : {},
  });
}
async function enroll(options = { enrollPhone: true }) {
  const response = await verify.POST(request({ challengeToken: "challenge", code: "123456", ...options }));
  assert.equal(response.status, 200);
  return (await response.json()).data;
}
const extend = pair => device.POST(request({ refreshToken: pair.device.refreshToken },pair.session.access_token));
const expire = () => db.exec("update app_sessions set expires_at=now()-interval '1 minute'");

test("enrollment needs successful MFA and explicit opt-in, separate from remembered browsers", async () => {
  assert.equal((await verify.POST(request({challengeToken:"challenge",code:"000000",enrollPhone:true}))).status,401);
  assert.equal((await enroll({rememberDevice:true})).device,undefined);
  assert.equal((await device.POST(request({refreshToken:"a".repeat(43)}))).status,401);
});
test("an expired session renews once, rotates both secrets and preserves the deadline",async () => {
  const pair = await enroll();
  assert.ok(Math.abs(pair.device.expiresAt - Date.now()/1000 - 30*86400) < 10);
  assert.equal((await extend(pair)).status,401);
  const stored = JSON.stringify((await query("select * from app_trusted_devices")).rows);
  assert.ok(!stored.includes(pair.device.refreshToken) && !stored.includes(pair.session.access_token));
  await expire();
  assert.equal((await device.POST(request({refreshToken:"x".repeat(43)},pair.session.access_token))).status,401);
  const [a,b] = await Promise.all([extend(pair),extend(pair)]);
  assert.deepEqual([a.status,b.status].sort(),[200,401]);
  const response = a.ok ? a : b;
  assert.equal(response.headers.get("cache-control"),"no-store");
  const next = (await response.json()).data;
  assert.equal(next.session.user.id,user);
  assert.notEqual(next.device.refreshToken,pair.device.refreshToken);
  assert.notEqual(next.session.access_token,pair.session.access_token);
  assert.equal(next.device.expiresAt,pair.device.expiresAt);
  assert.ok(Math.abs(next.session.expires_at-Date.now()/1000-36000)<10);
  assert.equal((await extend(pair)).status,401);
  await expire();
  await db.exec("update app_trusted_devices set expires_at=now()+interval '5 minutes'");
  const last = (await (await extend(next)).json()).data;
  assert.equal(last.session.expires_at,last.device.expiresAt);
});
for (const [name,revoke] of Object.entries({
  logout: token => auth.signOutLocal(token),
  disabled: token => device.POST(request({forget:true},token)),
  reset2fa: () => auth.resetLocalTwoFactorForUser(user),
  password: token => auth.updateLocalPassword(token,"changed-fixture"),
  deadline: () => db.exec("update app_trusted_devices set expires_at=now()-interval '1 minute'"),
  mustSetPassword: () => db.exec("update profiles set must_set_password=true"),
})) test("no renewal after " + name,async () => {
  const pair = await enroll();
  await revoke(pair.session.access_token);
  await expire();
  assert.equal((await extend(pair)).status,401);
});
