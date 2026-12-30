/**
 * DarkLens Popup Controller
 */

const DEFAULT_SETTINGS = {
  enabled: true,
  showHighlights: true,
  showFloatingBadge: true,
  disabledDetectors: [],
  pausedHosts: [],
};

const FALLBACK_DETECTORS = [
  { id: 'urgency', name: 'Fake Urgency', severity: 'high', description: 'Countdown timers and artificial FOMO deadlines.' },
  { id: 'scarcity', name: 'False Scarcity', severity: 'medium', description: 'Low-stock warnings pushing impulse buys.' },
  { id: 'social-proof', name: 'Pressured Social Proof', severity: 'medium', description: 'Unverifiable live viewer and purchase counters.' },
  { id: 'confirmshaming', name: 'Confirmshaming', severity: 'high', description: 'Guilt-tripping wording on opt-out buttons.' },
  { id: 'preselected', name: 'Pre-Selected Add-On', severity: 'high', description: 'Pre-checked extras, insurance, donations, or marketing.' },
  { id: 'hidden-costs', name: 'Drip / Junk Fee', severity: 'high', description: 'Platform, convenience, handling, or packaging surcharges.' },
  { id: 'subscription', name: 'Subscription Trap', severity: 'medium', description: 'Auto-renewing trials and hard-to-cancel clauses.' },
];

const RING_CIRCUMFERENCE = 2 * Math.PI * 26;

let activeTab = null;
let currentReport = null;
let settings = { ...DEFAULT_SETTINGS };
let activeFilter = 'all';

const $ = (id) => document.getElementById(id);

function setStatus(msg, ttl = 2000) {
  const el = $('status-msg');
  el.textContent = msg;
  if (ttl > 0) {
    setTimeout(() => {
      if (el.textContent === msg) el.textContent = '';
    }, ttl);
  }
}

function getSettings() {
  return new Promise((resolve) => {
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

    if (chrome.storage && chrome.storage.sync) {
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

function saveSettings(patch) {
  settings = { ...settings, ...patch };
  return new Promise((resolve) => {
    const writeLocal = () => {
      if (!chrome.storage || !chrome.storage.local) {
        resolve(settings);
        return;
      }
      chrome.storage.local.set(settings, () => {
        void chrome.runtime.lastError;
        resolve(settings);
      });
    };

    if (chrome.storage && chrome.storage.sync) {
      try {
        chrome.storage.sync.set(settings, () => {
          if (chrome.runtime.lastError) {
            writeLocal();
            return;
          }
          resolve(settings);
        });
      } catch {
        writeLocal();
      }
    } else {
      writeLocal();
    }
  });
}

function queryActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      void chrome.runtime.lastError;
      resolve((tabs && tabs[0]) || null);
    });
  });
}

function sendToTab(tabId, message) {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response) => {
      if (chrome.runtime.lastError) {
        resolve(null);
        return;
      }
      resolve(response);
    });
  });
}

function renderSummary(report) {
  const card = $('score-card');
  const score = report.paused ? 0 : report.summary.score;
  const tone = report.paused ? 'clean' : report.summary.tone;
  const rating = report.paused ? 'Paused' : report.summary.rating;
  const total = report.summary.counts.total;

  card.setAttribute('data-tone', tone);
  $('score-value').textContent = String(score);
  $('rating-badge').textContent = rating;
  $('total-count').textContent = `${total} ${total === 1 ? 'pattern' : 'patterns'} found`;
  $('count-high').textContent = String(report.summary.counts.high || 0);
  $('count-medium').textContent = String(report.summary.counts.medium || 0);

  const offset = RING_CIRCUMFERENCE * (1 - score / 100);
  $('ring-progress').style.strokeDashoffset = String(offset);

  const pauseBtn = $('btn-pause-site');
  const isHostPaused = settings.pausedHosts.includes(report.host);
  pauseBtn.textContent = isHostPaused ? 'Resume site' : 'Pause site';
  pauseBtn.classList.toggle('paused', isHostPaused);
}

function renderFindings(report) {
  const list = $('findings-list');
  list.textContent = '';

  if (report.paused) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">⏸️</div>
        <strong>DarkLens is paused on this site</strong>
        Click "Resume site" above to scan this page again.
      </div>`;
    return;
  }

  const items = report.findings.filter((f) => activeFilter === 'all' || f.severity === activeFilter);

  if (!items.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">🛡️</div>
        <strong>${report.findings.length ? 'No matches for this filter' : 'Looks clean!'}</strong>
        ${report.findings.length ? 'Switch to "All" to view other severity levels.' : 'No common manipulative dark patterns were detected on this page.'}
      </div>`;
    return;
  }

  for (const f of items) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'finding-card';

    const head = document.createElement('div');
    head.className = 'finding-head';

    const title = document.createElement('span');
    title.className = 'finding-title';
    title.textContent = f.detectorName;

    const tag = document.createElement('span');
    tag.className = `sev-tag ${f.severity}`;
    tag.textContent = f.severity;

    head.append(title, tag);

    const excerpt = document.createElement('div');
    excerpt.className = 'finding-text';
    excerpt.textContent = f.text || f.matched;

    const reason = document.createElement('div');
    reason.className = 'finding-reason';
    reason.textContent = f.reason;

    card.append(head, excerpt, reason);
    card.addEventListener('click', async () => {
      if (!activeTab) return;
      const res = await sendToTab(activeTab.id, { type: 'DARKLENS_FOCUS', findingId: f.id });
      setStatus(res && res.ok ? 'Highlighted on page' : 'Element no longer visible');
    });

    list.appendChild(card);
  }
}

function renderDetectors(detectors) {
  const list = $('detectors-list');
  list.textContent = '';
  const disabled = new Set(settings.disabledDetectors || []);

  for (const d of detectors) {
    const row = document.createElement('label');
    row.className = 'detector-row';

    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = d.name;
    const desc = document.createElement('p');
    desc.textContent = d.description;
    info.append(title, desc);

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !disabled.has(d.id);
    checkbox.addEventListener('change', async () => {
      const next = new Set(settings.disabledDetectors || []);
      if (checkbox.checked) next.delete(d.id);
      else next.add(d.id);
      await saveSettings({ disabledDetectors: [...next] });
      await refreshReport(true);
      setStatus('Detectors updated');
    });

    row.append(info, checkbox);
    list.appendChild(row);
  }
}

function renderUnsupported(reason) {
  $('host-label').textContent = activeTab && activeTab.url ? activeTab.url.split('/')[0] : 'Unavailable';
  $('findings-list').innerHTML = `
    <div class="empty-state">
      <div class="empty-icon">🔒</div>
      <strong>Cannot scan this page</strong>
      ${reason}
    </div>`;
}

async function refreshReport(forceRescan = false) {
  if (!activeTab) return;
  const msgType = forceRescan ? 'DARKLENS_RESCAN' : 'DARKLENS_GET_REPORT';
  const report = await sendToTab(activeTab.id, { type: msgType });
  if (!report) {
    renderUnsupported('Unable to reach the page scanner. Browser internal pages are restricted, and in Firefox/LibreWolf MV3 you may need to grant site access (click the Extensions button → DarkLens → Always Allow) then reload.');
    return;
  }
  currentReport = report;
  $('host-label').textContent = report.host || 'Current tab';
  renderSummary(report);
  renderFindings(report);
  renderDetectors(report.detectors || FALLBACK_DETECTORS);
}

function bindEvents() {
  // Tabs
  for (const tabBtn of document.querySelectorAll('.tab')) {
    tabBtn.addEventListener('click', () => {
      for (const b of document.querySelectorAll('.tab')) {
        b.classList.toggle('active', b === tabBtn);
        b.setAttribute('aria-selected', String(b === tabBtn));
      }
      const target = tabBtn.dataset.tab;
      $('panel-findings').classList.toggle('hidden', target !== 'findings');
      $('panel-detectors').classList.toggle('hidden', target !== 'detectors');
    });
  }

  // Filters
  for (const pill of document.querySelectorAll('.filter-pill')) {
    pill.addEventListener('click', () => {
      activeFilter = pill.dataset.filter;
      for (const p of document.querySelectorAll('.filter-pill')) {
        p.classList.toggle('active', p === pill);
      }
      if (currentReport) renderFindings(currentReport);
    });
  }

  // Highlights toggle
  $('toggle-highlights').addEventListener('change', async (e) => {
    await saveSettings({ showHighlights: e.target.checked });
    await refreshReport(true);
    setStatus(e.target.checked ? 'Highlights on' : 'Highlights off');
  });

  // Floating pill toggle
  $('toggle-badge').addEventListener('change', async (e) => {
    await saveSettings({ showFloatingBadge: e.target.checked });
    await refreshReport(true);
    setStatus(e.target.checked ? 'Page pill on' : 'Page pill off');
  });

  // Pause host
  $('btn-pause-site').addEventListener('click', async () => {
    if (!currentReport || !currentReport.host) return;
    const hosts = new Set(settings.pausedHosts || []);
    if (hosts.has(currentReport.host)) hosts.delete(currentReport.host);
    else hosts.add(currentReport.host);
    await saveSettings({ pausedHosts: [...hosts] });
    await refreshReport(true);
  });

  // Rescan
  $('btn-rescan').addEventListener('click', async () => {
    await refreshReport(true);
    setStatus('Rescanned');
  });

  // Export JSON
  $('btn-export').addEventListener('click', () => {
    if (!currentReport) return;
    const blob = new Blob([JSON.stringify(currentReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `darklens-${currentReport.host || 'report'}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setStatus('Exported JSON');
  });
}

async function init() {
  bindEvents();
  settings = await getSettings();
  $('toggle-highlights').checked = settings.showHighlights;
  $('toggle-badge').checked = settings.showFloatingBadge;
  renderDetectors(FALLBACK_DETECTORS);

  activeTab = await queryActiveTab();
  if (!activeTab || !activeTab.url || !/^https?:|^file:/i.test(activeTab.url)) {
    renderUnsupported('Open an HTTP/HTTPS shopping site (or the included demo page) to run DarkLens.');
    return;
  }

  await refreshReport(false);
}

init();
