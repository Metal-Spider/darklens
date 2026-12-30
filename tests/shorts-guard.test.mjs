import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function loadShortsGuard() {
  const sandbox = {
    console,
    Date,
    Math,
    JSON,
    Set,
    Map,
    RegExp,
    Array,
    Object,
    Number,
    String,
    URL,
    setInterval: () => 0,
    clearInterval: () => {},
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  for (const rel of ['src/core/namespace.js', 'src/core/shorts-guard.js']) {
    const code = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    vm.runInContext(code, ctx, { filename: rel });
  }
  return sandbox.DarkLens.shorts;
}

const shorts = loadShortsGuard();

test('parseShortUrl identifies YouTube Shorts, Instagram Reels, TikTok, and Facebook Reels', () => {
  assert.deepEqual(
    { ...shorts.parseShortUrl('https://www.youtube.com/shorts/dQw4w9WgXcQ?feature=share') },
    { platform: 'YouTube Shorts', id: 'yt:dQw4w9WgXcQ', homeUrl: 'https://www.youtube.com/' },
  );
  assert.deepEqual(
    { ...shorts.parseShortUrl('https://www.instagram.com/reels/C8abc123XYZ/') },
    { platform: 'Instagram Reels', id: 'ig:C8abc123XYZ', homeUrl: 'https://www.instagram.com/' },
  );
  assert.deepEqual(
    { ...shorts.parseShortUrl('https://www.tiktok.com/@creator/video/7345678901234567890') },
    { platform: 'TikTok', id: 'tt:7345678901234567890', homeUrl: 'https://www.tiktok.com/' },
  );
  assert.deepEqual(
    { ...shorts.parseShortUrl('https://m.facebook.com/reel/987654321012345') },
    { platform: 'Facebook Reels', id: 'fb:987654321012345', homeUrl: 'https://www.facebook.com/' },
  );
});

test('parseShortUrl ignores normal videos and homepages', () => {
  assert.equal(shorts.parseShortUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(shorts.parseShortUrl('https://www.youtube.com/'), null);
  assert.equal(shorts.parseShortUrl('https://www.instagram.com/explore/'), null);
  assert.equal(shorts.parseShortUrl('https://www.amazon.in/dp/B09V3KXJPB'), null);
});

test('recordShortView deduplicates same short ID and prunes entries older than 1 hour', () => {
  const t0 = 1_700_000_000_000;
  const old = [{ id: 'yt:old1111', platform: 'YouTube Shorts', ts: t0 - shorts.HOUR_MS - 5000 }];

  const r1 = shorts.recordShortView(old, { id: 'yt:abc1234', platform: 'YouTube Shorts' }, t0);
  assert.equal(r1.added, true);
  assert.equal(r1.history.length, 1);

  // Re-visiting the exact same short within the hour does not increment again
  const r2 = shorts.recordShortView(r1.history, { id: 'yt:abc1234', platform: 'YouTube Shorts' }, t0 + 15_000);
  assert.equal(r2.added, false);
  assert.equal(r2.history.length, 1);

  // Viewing a different short increments
  const r3 = shorts.recordShortView(r2.history, { id: 'yt:def5678', platform: 'YouTube Shorts' }, t0 + 30_000);
  assert.equal(r3.added, true);
  assert.equal(r3.history.length, 2);
});

test('getFocusStatus computes remaining slots, next unlock countdown, and bonus override', () => {
  const now = 1_700_000_000_000;
  const history = [
    { id: 'yt:111111', platform: 'YouTube Shorts', ts: now - 40 * 60 * 1000 }, // expires in 20m
    { id: 'yt:222222', platform: 'YouTube Shorts', ts: now - 10 * 60 * 1000 },
    { id: 'ig:333333', platform: 'Instagram Reels', ts: now - 2 * 60 * 1000 },
  ];

  const status = shorts.getFocusStatus(history, 3, now, 0);
  assert.equal(status.used, 3);
  assert.equal(status.remaining, 0);
  assert.equal(status.atLimit, true);
  assert.equal(status.nextSlotInMs, 20 * 60 * 1000);
  assert.equal(status.byPlatform['YouTube Shorts'], 2);
  assert.equal(status.byPlatform['Instagram Reels'], 1);
  assert.equal(shorts.formatDuration(status.nextSlotInMs), '20m 00s');

  // With +5 mindful bonus, user has 5 remaining slots
  const withBonus = shorts.getFocusStatus(history, 3, now, 5);
  assert.equal(withBonus.effectiveLimit, 8);
  assert.equal(withBonus.remaining, 5);
  assert.equal(withBonus.atLimit, false);
});
