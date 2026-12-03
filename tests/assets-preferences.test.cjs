const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

test('asset section preferences persist per authenticated consultant, with validated writes', async () => {
  const db = new PGlite();
  try {
    await db.exec("create table app_settings (key text primary key, payload jsonb not null default '{}'::jsonb, updated_at timestamptz default now())");
    let actor = { ok: false };
    const dependencies = {
      'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
      '@/lib/local-auth': { requireLocalUser: async () => actor },
      '@/lib/local-db': { query: (sql, values) => db.query(sql, values) },
    };
    const code = ts.transpileModule(fs.readFileSync('app/api/me/assets-preferences/route.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    new Function('module', 'exports', 'require', code)(module, module.exports, name => {
      assert.ok(name in dependencies); return dependencies[name];
    });
    const { GET, POST } = module.exports;
    const request = body => new Request('https://example.test/api/me/assets-preferences', { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await GET(request({}))).status, 401);
    assert.equal((await POST(request({ extraUsers: true }))).status, 401);
    actor = { ok: true, user: { id: 'consultant-a' } };
    const keys = ['extraUsers', 'modules', 'customerPortal', 'smartConnect', 'serviceCosts', 'extraAdministration', 'inspectionAdministration', 'miscellaneous', 'priceComparison', 'implementationTravel'];
    const defaults = Object.fromEntries(keys.map(key => [key, false]));
    assert.deepEqual((await GET(request({}))).body, defaults);
    assert.equal((await POST(request({ extraUsers: 'true' }))).status, 400);
    assert.equal((await POST(request({ unknown: true }))).status, 400);
    assert.equal((await POST(request({ extraUsers: true, userId: 'consultant-b' }))).status, 200);
    await Promise.all(keys.map(key => POST(request({ [key]: true }))));
    assert.deepEqual((await GET(request({}))).body, Object.fromEntries(keys.map(key => [key, true])));
    await POST(request({ extraUsers: false }));
    assert.equal((await GET(request({}))).body.extraUsers, false);
    assert.equal((await GET(request({}))).body.modules, true);
    actor.user.id = 'consultant-b';
    assert.deepEqual((await GET(request({}))).body, defaults);
    await db.exec('drop table app_settings');
    assert.equal((await GET(request({}))).status, 500);
    assert.equal((await POST(request({ extraUsers: true }))).status, 500);
  } finally { await db.close(); }
});
