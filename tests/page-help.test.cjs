const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const ts = require('typescript');

const compiled = ts.transpileModule(fs.readFileSync('lib/page-help.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const loaded = { exports: {} };
new Function('module', 'exports', compiled)(loaded, loaded.exports);
const { getPageHelp } = loaded.exports;

test('specific flows keep their own instructions, including nested dossiers', () => {
  assert.equal(getPageHelp('/worldline/offerte').title, 'Offerte');
  assert.equal(getPageHelp('/worldline/testen').title, 'Worldline testen');
  assert.equal(getPageHelp('/admin/instellingen').title, 'Instellingen');
  assert.equal(getPageHelp('/deals/abc').sections[0].title, 'Deals: versturen en opvolgen');
  assert.equal(getPageHelp('/implementatie/abc').sections[0].title, 'Implementatie: uitvoeren en volgen');
  assert.equal(getPageHelp('/calculator/'), getPageHelp('/calculator'));
  assert.equal(getPageHelp('/admin'), getPageHelp('/gebruikers'));
  assert.equal(getPageHelp('/testen/assets').title, 'Assets testen');
  assert.equal(getPageHelp('/testen/relaties').title, 'Relaties testen');
  assert.equal(getPageHelp('/testen/orders').title, 'Orders testen');
});

test('internal help does not leak into public customer links or auth screens', () => {
  for (const path of ['/login', '/reset-password', '/offerte/abc', '/retourpinnen/abc',
    '/klantgegevens/abc', '/implementatie-volgen/abc', '/worldline-test', '/dealmail/abc', '/deals-other']) {
    assert.equal(getPageHelp(path), null, path);
  }
});
