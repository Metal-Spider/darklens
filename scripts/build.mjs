/**
 * Zero-dependency build script for DarkLens.
 *
 * Produces ready-to-load unpacked folders and packaged archives for:
 *   - Chrome / Edge / Brave  -> dist/chrome/   + dist/darklens-chrome.zip
 *   - Firefox / LibreWolf    -> dist/firefox/  + dist/darklens-firefox.xpi
 *
 * Usage:
 *   node scripts/build.mjs            # build all targets
 *   node scripts/build.mjs firefox    # build Firefox / LibreWolf only
 *   node scripts/build.mjs chrome     # build Chrome / Chromium only
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const TARGETS = {
  chrome: {
    manifest: path.join(ROOT, 'manifest.json'),
    outDir: path.join(DIST, 'chrome'),
    archive: path.join(DIST, 'darklens-chrome.zip'),
  },
  firefox: {
    manifest: path.join(ROOT, 'manifests', 'firefox.json'),
    outDir: path.join(DIST, 'firefox'),
    archive: path.join(DIST, 'darklens-firefox.xpi'),
  },
};

function copyDir(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function collectFiles(dir, prefix = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(full, rel));
    else out.push({ rel, full });
  }
  return out;
}

/**
 * Pure Node ZIP writer (DEFLATE level 9, standard PKZIP format compatible with
 * Chrome Web Store, Firefox AMO, and LibreWolf .xpi installation).
 */
function writeZip(sourceDir, outPath) {
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { rel, full } of files) {
    const nameBuf = Buffer.from(rel, 'utf8');
    const raw = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = zlib.crc32(raw) >>> 0;

    // Local file header (30 bytes + name)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);           // version needed: 2.0
    local.writeUInt16LE(0x0800, 6);       // UTF-8 filename flag
    local.writeUInt16LE(8, 8);            // method: DEFLATE
    local.writeUInt16LE(0, 10);           // mod time
    local.writeUInt16LE(0, 12);           // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);

    localParts.push(local, nameBuf, compressed);

    // Central directory header (46 bytes + name)
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);         // version made by
    central.writeUInt16LE(20, 6);         // version needed
    central.writeUInt16LE(0x0800, 8);     // UTF-8 flag
    central.writeUInt16LE(8, 10);         // method: DEFLATE
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outPath, Buffer.concat([...localParts, centralDir, eocd]));
}

function validateBundle(outDir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  const paths = [
    ...Object.values(manifest.icons || {}),
    ...Object.values((manifest.action && manifest.action.default_icon) || {}),
    manifest.action && manifest.action.default_popup,
    manifest.background && manifest.background.service_worker,
    ...((manifest.background && manifest.background.scripts) || []),
    ...(manifest.content_scripts || []).flatMap((c) => [...(c.js || []), ...(c.css || [])]),
  ].filter(Boolean);

  for (const rel of paths) {
    if (!fs.existsSync(path.join(outDir, rel))) {
      throw new Error(`Missing bundled file: ${rel} in ${outDir}`);
    }
  }
  return { manifest, fileCount: paths.length };
}

function buildTarget(name) {
  const cfg = TARGETS[name];
  if (!cfg) {
    throw new Error(`Unknown target "${name}". Use "chrome" or "firefox".`);
  }

  fs.rmSync(cfg.outDir, { recursive: true, force: true });
  fs.mkdirSync(cfg.outDir, { recursive: true });

  copyDir(path.join(ROOT, 'src'), path.join(cfg.outDir, 'src'));
  copyDir(path.join(ROOT, 'icons'), path.join(cfg.outDir, 'icons'));
  fs.copyFileSync(cfg.manifest, path.join(cfg.outDir, 'manifest.json'));
  fs.copyFileSync(path.join(ROOT, 'LICENSE'), path.join(cfg.outDir, 'LICENSE'));

  const { manifest, fileCount } = validateBundle(cfg.outDir);
  writeZip(cfg.outDir, cfg.archive);

  const kb = (fs.statSync(cfg.archive).size / 1024).toFixed(1);
  console.log(`Built ${name.padEnd(7)} v${manifest.version} (${fileCount} manifest refs) -> ${path.relative(ROOT, cfg.archive)} (${kb} KB)`);
}

const requested = process.argv.slice(2);
const targets = requested.length ? requested : Object.keys(TARGETS);

fs.mkdirSync(DIST, { recursive: true });
for (const t of targets) buildTarget(t);
