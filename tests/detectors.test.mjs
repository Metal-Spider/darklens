import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseHTML } from './mini-dom.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadDarkLens() {
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Set,
    Map,
    WeakMap,
    RegExp,
    Array,
    Object,
    Number,
    String,
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  const files = [
    'src/core/namespace.js',
    'src/core/dom.js',
    'src/detectors/urgency.js',
    'src/detectors/scarcity.js',
    'src/detectors/social-proof.js',
    'src/detectors/confirmshaming.js',
    'src/detectors/preselected.js',
    'src/detectors/hidden-costs.js',
    'src/detectors/subscription.js',
    'src/core/scanner.js',
  ];

  for (const rel of files) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return sandbox.DarkLens;
}

const DarkLens = loadDarkLens();

test('registers all 7 detectors with valid metadata', () => {
  assert.equal(DarkLens.detectors.length, 7);
  const ids = Array.from(DarkLens.detectors, (d) => d.id).sort();
  assert.deepEqual(ids, [
    'confirmshaming',
    'hidden-costs',
    'preselected',
    'scarcity',
    'social-proof',
    'subscription',
    'urgency',
  ]);
});

test('urgency: flags deal countdown timers but ignores media durations', () => {
  const doc = parseHTML(`
    <div class="banner">Flash Sale ends in <span>04:59</span>!</div>
    <div class="video">Product review video duration: 06:42</div>
    <p>Meeting starts at 10:30 AM IST</p>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const urgency = findings.filter((f) => f.detectorId === 'urgency');
  assert.equal(urgency.length, 1);
  assert.match(urgency[0].text, /04:59/);
});

test('scarcity: flags low-stock pressure messages', () => {
  const doc = parseHTML(`
    <span>Only 2 left in stock — order soon</span>
    <p>Turn left at the next intersection.</p>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const scarcity = findings.filter((f) => f.detectorId === 'scarcity');
  assert.equal(scarcity.length, 1);
  assert.match(scarcity[0].matched, /Only 2 left/i);
});

test('social-proof: flags live viewer and fake purchase toasts', () => {
  const doc = parseHTML(`
    <div>43 people are viewing this right now</div>
    <div>Someone from Mumbai just bought this</div>
    <p>Trusted by engineers worldwide.</p>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const social = findings.filter((f) => f.detectorId === 'social-proof');
  assert.equal(social.length, 2);
});

test('confirmshaming: flags guilt-trip opt-out buttons, ignores neutral decline', () => {
  const doc = parseHTML(`
    <button>No thanks, I prefer paying full price</button>
    <a href="#">I'll risk it without protection</a>
    <button>No thanks</button>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const shaming = findings.filter((f) => f.detectorId === 'confirmshaming');
  assert.equal(shaming.length, 2);
});

test('preselected: flags checked paid add-ons and marketing, ignores unchecked or benign boxes', () => {
  const doc = parseHTML(`
    <label><input type="checkbox" checked /> Add Travel Insurance (+₹199)</label>
    <label><input type="checkbox" checked /> Send me promotional WhatsApp updates</label>
    <label><input type="checkbox" /> Add Extended Warranty (+₹499)</label>
    <label><input type="checkbox" checked /> Shipping address is same as billing address</label>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const pre = findings.filter((f) => f.detectorId === 'preselected');
  assert.equal(pre.length, 2);
});

test('hidden-costs: flags drip fees with prices, ignores waived ₹0 / free fees', () => {
  const doc = parseHTML(`
    <div class="row"><span>Platform Fee</span><span>₹15</span></div>
    <div class="row"><span>Secured Packaging Fee</span><span>₹59</span></div>
    <div class="row"><span>Convenience Fee</span><span>FREE (₹0)</span></div>
    <p>What is a convenience fee? Read our FAQ.</p>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const fees = findings.filter((f) => f.detectorId === 'hidden-costs');
  assert.equal(fees.length, 2);
});

test('subscription: flags auto-renewal and phone-to-cancel traps', () => {
  const doc = parseHTML(`
    <p>After your free trial, membership automatically renews at ₹299/month.</p>
    <p>Subscriptions cannot be cancelled online — call support to cancel.</p>
  `);
  const { findings } = DarkLens.scanner.scan(doc);
  const subs = findings.filter((f) => f.detectorId === 'subscription');
  assert.equal(subs.length, 2);
});

test('demo/index.html triggers all 7 detectors and skips decoys and UI bar', () => {
  const html = fs.readFileSync(path.join(ROOT, 'demo/index.html'), 'utf8');
  const doc = parseHTML(html, '/demo/index.html');
  const result = DarkLens.scanner.scan(doc);

  const triggered = new Set(result.findings.map((f) => f.detectorId));
  for (const id of ['urgency', 'scarcity', 'social-proof', 'confirmshaming', 'preselected', 'hidden-costs', 'subscription']) {
    assert.ok(triggered.has(id), `Expected demo page to trigger "${id}"`);
  }

  // Verify decoys were NOT flagged
  const allText = result.findings.map((f) => f.text).join('\n');
  assert.doesNotMatch(allText, /06:42/);
  assert.doesNotMatch(allText, /same as billing address/i);
  assert.doesNotMatch(allText, /Standard Delivery/i);
  assert.equal(result.summary.rating, 'Manipulative');
  assert.ok(result.summary.score >= 70);
});

test('scanner respects disabledDetectors option', () => {
  const doc = parseHTML(`
    <div>Only 2 left in stock</div>
    <button>No thanks, I hate saving money</button>
  `);
  const res = DarkLens.scanner.scan(doc, { disabledDetectors: ['scarcity'] });
  assert.equal(res.findings.length, 1);
  assert.equal(res.findings[0].detectorId, 'confirmshaming');
});

test('Chrome and Firefox/LibreWolf manifests stay in sync and valid', () => {
  const chrome = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const firefox = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifests/firefox.json'), 'utf8'));

  assert.equal(chrome.manifest_version, 3);
  assert.equal(firefox.manifest_version, 3);
  assert.equal(chrome.version, firefox.version);
  assert.deepEqual(chrome.content_scripts, firefox.content_scripts);

  assert.ok(chrome.background.service_worker, 'Chrome manifest must use background.service_worker');
  assert.ok(Array.isArray(firefox.background.scripts) && firefox.background.scripts.length > 0, 'Firefox manifest must use background.scripts');
  assert.ok(firefox.browser_specific_settings?.gecko?.id, 'Firefox/LibreWolf manifest must declare gecko.id');
  assert.ok(firefox.host_permissions?.includes('https://*/*'), 'Firefox/LibreWolf manifest must declare host_permissions');
});
