const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

test('work activities view preferences persist per authenticated consultant, with validated writes', async () => {
  const db = new PGlite();
  try {
    await db.exec("create table app_settings (key text primary key, payload jsonb not null default '{}'::jsonb, updated_at timestamptz default now())");
    let actor = { ok: false };
    const dependencies = {
      'next/server': { NextResponse: { json: (body, init) => ({ body, ...init }) } },
      '@/lib/local-auth': { requireLocalUser: async () => actor },
      '@/lib/local-db': { query: (sql, values) => db.query(sql, values) },
    };
    const code = ts.transpileModule(fs.readFileSync('app/api/me/work-activities-preferences/route.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const module = { exports: {} };
    new Function('module', 'exports', 'require', code)(module, module.exports, name => {
      assert.ok(name in dependencies); return dependencies[name];
    });
    const { GET, POST } = module.exports;
    const request = body => new Request('https://example.test/api/me/work-activities-preferences', { method: 'POST', body: JSON.stringify(body) });
    assert.equal((await GET(request({}))).status, 401);
    assert.equal((await POST(request({ appointmentsOpen: true }))).status, 401);
    actor = { ok: true, user: { id: 'consultant-a' } };
    assert.deepEqual((await GET(request({}))).body, { groups: {} });
    assert.equal((await POST(request({ groups: { 'category:tasks': 'true' } }))).status, 400);
    assert.equal((await POST(request({ groups: { invalid: true } }))).status, 400);
    assert.equal((await POST(request({ groups: { 'category:tasks': true }, userId: 'consultant-b' }))).status, 200);
    await Promise.all(['task:one', 'module:two', 'expansion:three'].map(key => POST(request({ groups: { [key]: true } }))));
    assert.deepEqual((await GET(request({}))).body.groups, { 'category:tasks': true, 'task:one': true, 'module:two': true, 'expansion:three': true });
    await POST(request({ groups: { 'task:one': false } }));
    assert.equal((await GET(request({}))).body.groups['task:one'], false);
    actor.user.id = 'consultant-b';
    assert.deepEqual((await GET(request({}))).body, { groups: {} });
    await db.exec('drop table app_settings');
    assert.equal((await GET(request({}))).status, 500);
    assert.equal((await POST(request({ groups: { 'category:tasks': true } }))).status, 500);
  } finally { await db.close(); }
});
