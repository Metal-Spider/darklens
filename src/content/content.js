/**
 * DarkLens Content Script Entrypoint
 *
 * Loads user settings, scans the page on load and on DOM mutations,
 * applies highlights, reports results to the background worker (for the
 * toolbar badge), and answers commands from the popup.
 */
(() => {
  const DL = globalThis.DarkLens;

  const DEFAULT_SETTINGS = {
    enabled: true,
    showHighlights: true,
    showFloatingBadge: true,
    disabledDetectors: [],
    pausedHosts: [],
    shortsGuardEnabled: true,
    maxShortsPerHour: 10,
  };

  let settings = { ...DEFAULT_SETTINGS };
  let lastResult = null;
  let observer = null;
  let scanTimer = null;

  function currentHost() {
    return location.hostname || location.protocol;
  }

  function isPausedHere() {
    return !settings.enabled || settings.pausedHosts.includes(currentHost());
  }

  function loadSettings() {
    return new Promise((resolve) => {
      if (typeof chrome === 'undefined' || !chrome.storage) {
        resolve({ ...DEFAULT_SETTINGS });
        return;
      }
      const readLocal = () => {
        if (!chrome.storage.local) {
          resolve({ ...DEFAULT_SETTINGS });
          return;
        }
        chrome.storage.local.get(DEFAULT_SETTINGS, (items) => {
          void chrome.runtime.lastError;
          resolve({ ...DEFAULT_SETTINGS, ...(items || {}) });
        });
      };
      // Prefer storage.sync, falling back to storage.local (e.g. LibreWolf / Firefox without Sync).
      if (chrome.storage.sync) {
        try {
          chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
            if (chrome.runtime.lastError || !items) {
              readLocal();
              return;
            }
            resolve({ ...DEFAULT_SETTINGS, ...items });
          });
        } catch {
          readLocal();
        }
      } else {
        readLocal();
      }
    });
  }

  function notifyBackground(report) {
    if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.sendMessage) return;
    try {
      chrome.runtime.sendMessage({ type: 'DARKLENS_REPORT', report }, () => {
        // Swallow lastError when service worker is spinning up or unavailable.
        void chrome.runtime.lastError;
      });
    } catch {
      // Extension context may be invalidated after reload.
    }
  }

  function runScan() {
    if (isPausedHere()) {
      DL.highlighter.clearAll();
      lastResult = {
        findings: [],
        summary: DL.scanner.computeSummary([]),
        scannedAt: Date.now(),
      };
      notifyBackground({
        ...DL.scanner.serialize(lastResult, location.href),
        paused: true,
        host: currentHost(),
      });
      return;
    }

    lastResult = DL.scanner.scan(document, {
      disabledDetectors: settings.disabledDetectors,
    });

    DL.highlighter.apply(lastResult, {
      showHighlights: settings.showHighlights,
      showFloatingBadge: settings.showFloatingBadge,
    });

    notifyBackground({
      ...DL.scanner.serialize(lastResult, location.href),
      paused: false,
      host: currentHost(),
    });
  }

  function scheduleScan(delay = 450) {
    clearTimeout(scanTimer);
    scanTimer = setTimeout(runScan, delay);
  }

  function isOwnMutation(record) {
    if (record.type === 'attributes' && record.attributeName && record.attributeName.startsWith('data-darklens')) {
      return true;
    }
    const target = record.target;
    if (target && target.nodeType === 1 && target.closest && target.closest(DL.dom.UI_SELECTOR)) {
      return true;
    }
    if (record.addedNodes && record.addedNodes.length) {
      const allOwn = [...record.addedNodes].every(
        (n) => n.nodeType === 1 && n.hasAttribute && n.hasAttribute('data-darklens-ui'),
      );
      if (allOwn) return true;
    }
    return false;
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver((records) => {
      if (isPausedHere()) return;
      const relevant = records.some((r) => !isOwnMutation(r));
      if (relevant) scheduleScan(600);
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
    });
  }

  // Handle messages from the popup
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || !msg.type) return;

      if (msg.type === 'DARKLENS_GET_REPORT') {
        if (!lastResult) runScan();
        sendResponse({
          ...DL.scanner.serialize(lastResult, location.href),
          paused: isPausedHere(),
          host: currentHost(),
          showHighlights: settings.showHighlights,
          detectors: DL.detectors.map(({ id, name, severity, description }) => ({
            id, name, severity, description,
          })),
        });
        return;
      }

      if (msg.type === 'DARKLENS_RESCAN') {
        loadSettings().then((next) => {
          settings = next;
          runScan();
          sendResponse({
            ...DL.scanner.serialize(lastResult, location.href),
            paused: isPausedHere(),
            host: currentHost(),
            showHighlights: settings.showHighlights,
          });
        });
        return true; // async response
      }

      if (msg.type === 'DARKLENS_FOCUS') {
        const ok = DL.highlighter.focusFinding(msg.findingId);
        sendResponse({ ok });
        return;
      }

      if (msg.type === 'DARKLENS_SETTINGS_UPDATED') {
        loadSettings().then((next) => {
          settings = next;
          runScan();
          if (DL.shorts) DL.shorts.configure(settings);
          sendResponse({ ok: true });
        });
        return true;
      }
    });
  }

  // React to settings changes from other tabs/popup (sync or local fallback)
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((_changes, area) => {
      if (area !== 'sync' && area !== 'local') return;
      loadSettings().then((next) => {
        settings = next;
        runScan();
        if (DL.shorts) DL.shorts.configure(settings);
      });
    });
  }

  // Boot
  loadSettings().then((loaded) => {
    settings = loaded;
    runScan();
    startObserver();
    if (DL.shorts) DL.shorts.start(settings);
  });
})();
