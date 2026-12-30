/**
 * DarkLens Shorts Focus Guard
 *
 * Tracks short-form video views (YouTube Shorts, Instagram Reels, TikTok,
 * Facebook Reels) over a rolling 1-hour window and blocks autoplay with a
 * calm Focus Shield once the user's hourly limit is reached.
 */
(() => {
  const DL = globalThis.DarkLens;

  const HOUR_MS = 60 * 60 * 1000;
  const STORAGE_KEY = 'darklensShortsHistory';
  const BONUS_KEY = 'darklensShortsBonus';

  /**
   * Parse a URL to determine if it is a short-form video page.
   * Returns `{ platform, id, homeUrl }` or `null` for normal pages.
   */
  function parseShortUrl(rawUrl) {
    if (!rawUrl) return null;
    let u;
    try {
      u = new URL(rawUrl);
    } catch {
      return null;
    }

    const host = u.hostname.replace(/^www\.|^m\./i, '').toLowerCase();
    const path = u.pathname;

    // YouTube Shorts: youtube.com/shorts/<videoId>
    if (host === 'youtube.com') {
      const m = path.match(/^\/shorts\/([A-Za-z0-9_-]{6,})/);
      if (m) return { platform: 'YouTube Shorts', id: `yt:${m[1]}`, homeUrl: 'https://www.youtube.com/' };
      return null;
    }

    // Instagram Reels: instagram.com/reels/<id> or /reel/<id>
    if (host === 'instagram.com') {
      const m = path.match(/^\/reels?\/([A-Za-z0-9_-]{5,})/);
      if (m) return { platform: 'Instagram Reels', id: `ig:${m[1]}`, homeUrl: 'https://www.instagram.com/' };
      return null;
    }

    // TikTok: tiktok.com/@user/video/<id>
    if (host === 'tiktok.com') {
      const m = path.match(/^\/@[^/]+\/video\/(\d+)/);
      if (m) return { platform: 'TikTok', id: `tt:${m[1]}`, homeUrl: 'https://www.tiktok.com/' };
      return null;
    }

    // Facebook Reels: facebook.com/reel/<id>
    if (host === 'facebook.com') {
      const m = path.match(/^\/reel\/(\d+)/);
      if (m) return { platform: 'Facebook Reels', id: `fb:${m[1]}`, homeUrl: 'https://www.facebook.com/' };
      return null;
    }

    return null;
  }

  /** Keep only view events from the last 60 minutes. */
  function pruneHistory(history, now = Date.now()) {
    if (!Array.isArray(history)) return [];
    const cutoff = now - HOUR_MS;
    return history.filter((item) => item && typeof item.ts === 'number' && item.ts > cutoff);
  }

  /**
   * Record a short-form view if this exact video ID hasn't already been
   * counted in the current rolling hour.
   * Returns `{ history, added }`.
   */
  function recordShortView(history, item, now = Date.now()) {
    const fresh = pruneHistory(history, now);
    if (!item || !item.id) return { history: fresh, added: false };
    if (fresh.some((entry) => entry.id === item.id)) {
      return { history: fresh, added: false };
    }
    const next = [...fresh, { id: item.id, platform: item.platform || 'Shorts', ts: now }];
    return { history: next, added: true };
  }

  /**
   * Compute current hourly usage and whether the user has exceeded `limit`.
   */
  function getFocusStatus(history, limit = 10, now = Date.now(), bonus = 0) {
    const safeLimit = Math.max(1, Number(limit) || 10);
    const effectiveLimit = safeLimit + Math.max(0, Number(bonus) || 0);
    const fresh = pruneHistory(history, now).sort((a, b) => a.ts - b.ts);
    const used = fresh.length;
    const remaining = Math.max(0, effectiveLimit - used);
    const reached = used > effectiveLimit;
    const atLimit = used >= effectiveLimit;

    const byPlatform = {};
    for (const entry of fresh) {
      byPlatform[entry.platform] = (byPlatform[entry.platform] || 0) + 1;
    }

    // Time until the oldest view ages out of the 1-hour window
    const nextSlotInMs = fresh.length > 0 ? Math.max(0, fresh[0].ts + HOUR_MS - now) : 0;

    return {
      used,
      limit: safeLimit,
      effectiveLimit,
      bonus: Math.max(0, Number(bonus) || 0),
      remaining,
      atLimit,
      reached,
      nextSlotInMs,
      byPlatform,
    };
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
  }

  // --- In-page runtime guard (runs on supported short-form video hosts) ---

  let guardConfig = { enabled: true, maxShortsPerHour: 10 };
  let lastUrl = '';
  let pollTimer = null;
  let countdownTimer = null;
  let pillEl = null;
  let overlayEl = null;
  let bonusCooldownTimer = null;

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
        resolve({});
        return;
      }
      chrome.storage.local.get(keys, (items) => {
        void chrome.runtime.lastError;
        resolve(items || {});
      });
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
        resolve();
        return;
      }
      chrome.storage.local.set(obj, () => {
        void chrome.runtime.lastError;
        resolve();
      });
    });
  }

  function getActiveBonus(bonusData, now = Date.now()) {
    if (!bonusData || typeof bonusData.expiresAt !== 'number') return 0;
    return bonusData.expiresAt > now ? Number(bonusData.extra) || 0 : 0;
  }

  function pauseAllVideos() {
    for (const v of document.querySelectorAll('video')) {
      try {
        if (!v.paused) v.pause();
      } catch {
        // Ignore cross-origin / media errors
      }
    }
  }

  function removeFocusUI() {
    if (pillEl && pillEl.isConnected) pillEl.remove();
    pillEl = null;
    if (overlayEl && overlayEl.isConnected) overlayEl.remove();
    overlayEl = null;
    clearInterval(countdownTimer);
    countdownTimer = null;
    clearInterval(bonusCooldownTimer);
    bonusCooldownTimer = null;
  }

  function renderCounterPill(status) {
    if (!pillEl || !pillEl.isConnected) {
      pillEl = document.createElement('div');
      pillEl.id = 'darklens-shorts-pill';
      pillEl.setAttribute('data-darklens-ui', 'true');
      (document.body || document.documentElement).appendChild(pillEl);
    }

    const ratio = status.used / status.effectiveLimit;
    const tone = status.reached ? 'danger' : ratio >= 0.8 ? 'warn' : 'ok';
    pillEl.setAttribute('data-tone', tone);
    pillEl.textContent = '';

    const dot = document.createElement('span');
    dot.className = 'dl-sp-dot';

    const txt = document.createElement('span');
    txt.textContent = `Shorts: ${status.used} / ${status.effectiveLimit} this hour`;

    pillEl.append(dot, txt);
  }

  function renderBlockOverlay(status, currentShort) {
    pauseAllVideos();

    if (!overlayEl || !overlayEl.isConnected) {
      overlayEl = document.createElement('div');
      overlayEl.id = 'darklens-shorts-overlay';
      overlayEl.setAttribute('data-darklens-ui', 'true');
      overlayEl.setAttribute('role', 'dialog');
      overlayEl.setAttribute('aria-modal', 'true');
      (document.body || document.documentElement).appendChild(overlayEl);
    }

    overlayEl.textContent = '';

    const card = document.createElement('div');
    card.className = 'dl-focus-card';

    const badge = document.createElement('div');
    badge.className = 'dl-focus-badge';
    badge.textContent = 'DarkLens Focus Guard';

    const h2 = document.createElement('h2');
    h2.textContent = `Hourly ${currentShort.platform} limit reached`;

    const desc = document.createElement('p');
    desc.className = 'dl-focus-desc';
    desc.textContent = `You’ve viewed ${status.used} short-form videos in the past hour (limit: ${status.effectiveLimit}). Stepping away breaks the infinite-scroll loop.`;

    const timerBox = document.createElement('div');
    timerBox.className = 'dl-focus-timer';
    const timerLabel = document.createElement('span');
    timerLabel.textContent = 'Next slot unlocks in';
    const timerVal = document.createElement('strong');
    timerVal.id = 'dl-focus-countdown';
    timerVal.textContent = formatDuration(status.nextSlotInMs);
    timerBox.append(timerLabel, timerVal);

    const actions = document.createElement('div');
    actions.className = 'dl-focus-actions';

    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.className = 'dl-focus-primary';
    leaveBtn.textContent = 'Leave Shorts Feed';
    leaveBtn.addEventListener('click', () => {
      location.href = currentShort.homeUrl;
    });

    const bonusBtn = document.createElement('button');
    bonusBtn.type = 'button';
    bonusBtn.className = 'dl-focus-secondary';
    bonusBtn.disabled = true;
    let waitSec = 3;
    bonusBtn.textContent = `Allow 5 more (${waitSec}s)…`;

    clearInterval(bonusCooldownTimer);
    bonusCooldownTimer = setInterval(() => {
      waitSec -= 1;
      if (waitSec <= 0) {
        clearInterval(bonusCooldownTimer);
        bonusBtn.disabled = false;
        bonusBtn.textContent = 'Allow 5 more this hour';
      } else {
        bonusBtn.textContent = `Allow 5 more (${waitSec}s)…`;
      }
    }, 1000);

    bonusBtn.addEventListener('click', async () => {
      const data = await storageGet([BONUS_KEY]);
      const now = Date.now();
      const prevExtra = getActiveBonus(data[BONUS_KEY], now);
      await storageSet({
        [BONUS_KEY]: { extra: prevExtra + 5, expiresAt: now + HOUR_MS },
      });
      if (overlayEl && overlayEl.isConnected) overlayEl.remove();
      overlayEl = null;
      await checkCurrentPage(true);
    });

    actions.append(leaveBtn, bonusBtn);
    card.append(badge, h2, desc, timerBox, actions);
    overlayEl.append(card);

    clearInterval(countdownTimer);
    countdownTimer = setInterval(async () => {
      pauseAllVideos();
      const data = await storageGet([STORAGE_KEY, BONUS_KEY]);
      const now = Date.now();
      const bonus = getActiveBonus(data[BONUS_KEY], now);
      const latest = getFocusStatus(data[STORAGE_KEY], guardConfig.maxShortsPerHour, now, bonus);
      const el = document.getElementById('dl-focus-countdown');
      if (el) el.textContent = formatDuration(latest.nextSlotInMs);
      if (!latest.atLimit) {
        clearInterval(countdownTimer);
        if (overlayEl && overlayEl.isConnected) overlayEl.remove();
        overlayEl = null;
        checkCurrentPage(true);
      }
    }, 1000);
  }

  async function checkCurrentPage(force = false) {
    if (!guardConfig.enabled) {
      removeFocusUI();
      return;
    }

    const href = location.href;
    const parsed = parseShortUrl(href);

    if (!parsed) {
      lastUrl = href;
      removeFocusUI();
      return;
    }

    const urlChanged = href !== lastUrl;
    lastUrl = href;
    if (!urlChanged && !force) {
      // Keep video paused while blocked
      if (overlayEl && overlayEl.isConnected) pauseAllVideos();
      return;
    }

    const now = Date.now();
    const data = await storageGet([STORAGE_KEY, BONUS_KEY]);
    const bonus = getActiveBonus(data[BONUS_KEY], now);
    const fresh = pruneHistory(data[STORAGE_KEY], now);
    const alreadySeen = fresh.some((entry) => entry.id === parsed.id);
    const preStatus = getFocusStatus(fresh, guardConfig.maxShortsPerHour, now, bonus);

    // Block before recording a new Short once the hourly limit is already full.
    if (!alreadySeen && preStatus.atLimit) {
      if (Array.isArray(data[STORAGE_KEY]) && fresh.length !== data[STORAGE_KEY].length) {
        await storageSet({ [STORAGE_KEY]: fresh });
      }
      renderCounterPill({ ...preStatus, reached: true });
      renderBlockOverlay({ ...preStatus, reached: true }, parsed);
      return;
    }

    const { history, added } = recordShortView(fresh, parsed, now);
    if (added || (Array.isArray(data[STORAGE_KEY]) && history.length !== data[STORAGE_KEY].length)) {
      await storageSet({ [STORAGE_KEY]: history });
    }

    const status = getFocusStatus(history, guardConfig.maxShortsPerHour, now, bonus);
    renderCounterPill(status);

    if (status.reached) {
      renderBlockOverlay(status, parsed);
    } else if (overlayEl && overlayEl.isConnected) {
      overlayEl.remove();
      overlayEl = null;
      clearInterval(countdownTimer);
    }
  }

  function configure(nextConfig = {}) {
    guardConfig = {
      enabled: nextConfig.shortsGuardEnabled !== false,
      maxShortsPerHour: Math.max(1, Number(nextConfig.maxShortsPerHour) || 10),
    };
    checkCurrentPage(true);
  }

  function start(initialConfig = {}) {
    configure(initialConfig);
    if (pollTimer) return;

    window.addEventListener('popstate', () => checkCurrentPage(false));
    window.addEventListener('hashchange', () => checkCurrentPage(false));
    pollTimer = setInterval(() => checkCurrentPage(false), 800);
  }

  DL.shorts = {
    HOUR_MS,
    STORAGE_KEY,
    BONUS_KEY,
    parseShortUrl,
    pruneHistory,
    recordShortView,
    getFocusStatus,
    formatDuration,
    start,
    configure,
    checkCurrentPage,
  };
})();
