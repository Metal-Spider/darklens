/**
 * DarkLens In-Page Highlighter, Tooltip & Floating Pill
 *
 * Highlights flagged DOM elements non-destructively using data attributes
 * and renders a single shared tooltip on hover plus a compact status pill.
 */
(() => {
  const DL = globalThis.DarkLens;

  let findingsById = new Map();
  let elementToFinding = new WeakMap();
  let tooltipEl = null;
  let pillEl = null;
  let pillDismissed = false;
  let cycleIndex = -1;
  let spotlightTimer = null;
  let listenersAttached = false;

  function ensureTooltip() {
    if (tooltipEl && tooltipEl.isConnected) return tooltipEl;
    tooltipEl = document.createElement('div');
    tooltipEl.id = 'darklens-tooltip';
    tooltipEl.setAttribute('data-darklens-ui', 'true');
    tooltipEl.setAttribute('role', 'tooltip');
    (document.body || document.documentElement).appendChild(tooltipEl);
    return tooltipEl;
  }

  function renderTooltipContent(tip, finding) {
    tip.textContent = '';

    const head = document.createElement('div');
    head.className = 'dl-tip-head';

    const title = document.createElement('span');
    title.className = 'dl-tip-title';
    title.textContent = finding.detectorName;

    const badge = document.createElement('span');
    badge.className = 'dl-tip-badge';
    badge.setAttribute('data-sev', finding.severity);
    badge.textContent = finding.severity;

    head.append(title, badge);

    const reason = document.createElement('div');
    reason.className = 'dl-tip-reason';
    reason.textContent = finding.reason;

    tip.append(head, reason);

    if (finding.matched) {
      const match = document.createElement('div');
      match.className = 'dl-tip-match';
      match.textContent = `“${finding.matched}”`;
      tip.append(match);
    }
  }

  function positionTooltip(tip, rect) {
    const pad = 10;
    const tipRect = tip.getBoundingClientRect();
    let top = rect.top - tipRect.height - pad;
    if (top < pad) top = rect.bottom + pad;
    if (top + tipRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - tipRect.height - pad);
    }
    let left = rect.left;
    if (left + tipRect.width > window.innerWidth - pad) {
      left = window.innerWidth - tipRect.width - pad;
    }
    left = Math.max(pad, left);
    tip.style.top = `${Math.round(top)}px`;
    tip.style.left = `${Math.round(left)}px`;
  }

  function showTooltip(finding) {
    if (!finding || !finding.element || !finding.element.isConnected) return;
    const tip = ensureTooltip();
    renderTooltipContent(tip, finding);
    tip.setAttribute('data-visible', 'true');
    positionTooltip(tip, finding.element.getBoundingClientRect());
  }

  function hideTooltip() {
    if (tooltipEl) tooltipEl.removeAttribute('data-visible');
  }

  function attachHoverListeners() {
    if (listenersAttached) return;
    listenersAttached = true;

    document.addEventListener('mouseover', (e) => {
      const flagged = e.target && e.target.closest ? e.target.closest('[data-darklens-id]') : null;
      if (!flagged) return;
      const finding = elementToFinding.get(flagged) || findingsById.get(flagged.getAttribute('data-darklens-id'));
      if (finding) showTooltip(finding);
    }, true);

    document.addEventListener('mouseout', (e) => {
      const flagged = e.target && e.target.closest ? e.target.closest('[data-darklens-id]') : null;
      if (!flagged) return;
      if (e.relatedTarget && flagged.contains(e.relatedTarget)) return;
      hideTooltip();
    }, true);
  }

  function clearHighlights() {
    for (const el of document.querySelectorAll('[data-darklens-id]')) {
      el.removeAttribute('data-darklens-id');
      el.removeAttribute('data-darklens-severity');
      el.removeAttribute('data-darklens-spotlight');
    }
    hideTooltip();
  }

  function removePill() {
    if (pillEl && pillEl.isConnected) pillEl.remove();
    pillEl = null;
  }

  function updatePill(result, { showFloatingBadge = true, showHighlights = true } = {}) {
    if (!showFloatingBadge || pillDismissed || result.summary.counts.total === 0) {
      removePill();
      return;
    }

    if (!pillEl || !pillEl.isConnected) {
      pillEl = document.createElement('div');
      pillEl.id = 'darklens-pill';
      pillEl.setAttribute('data-darklens-ui', 'true');
      (document.body || document.documentElement).appendChild(pillEl);
    }

    pillEl.setAttribute('data-tone', result.summary.tone);
    pillEl.textContent = '';

    const dot = document.createElement('span');
    dot.className = 'dl-pill-dot';

    const label = document.createElement('span');
    const n = result.summary.counts.total;
    label.textContent = `DarkLens · ${n} ${n === 1 ? 'pattern' : 'patterns'}`;

    const nextBtn = document.createElement('button');
    nextBtn.className = 'dl-pill-btn';
    nextBtn.type = 'button';
    nextBtn.textContent = showHighlights ? 'Next ▾' : 'Hidden';
    nextBtn.title = 'Jump to next flagged dark pattern';
    nextBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const ids = [...findingsById.keys()];
      if (!ids.length) return;
      cycleIndex = (cycleIndex + 1) % ids.length;
      focusFinding(ids[cycleIndex]);
    });

    const closeBtn = document.createElement('button');
    closeBtn.className = 'dl-pill-close';
    closeBtn.type = 'button';
    closeBtn.textContent = '×';
    closeBtn.title = 'Hide badge for this page';
    closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      pillDismissed = true;
      removePill();
    });

    pillEl.append(dot, label, nextBtn, closeBtn);
  }

  function apply(result, options = {}) {
    const { showHighlights = true, showFloatingBadge = true } = options;
    clearHighlights();
    findingsById = new Map();
    elementToFinding = new WeakMap();
    cycleIndex = -1;

    for (const f of result.findings) {
      findingsById.set(f.id, f);
      if (f.element && f.element.isConnected) {
        elementToFinding.set(f.element, f);
        if (showHighlights) {
          // If multiple detectors flag the exact same element, keep the highest severity color.
          const existingSev = f.element.getAttribute('data-darklens-severity');
          const sevRank = { high: 0, medium: 1, low: 2 };
          if (!existingSev || (sevRank[f.severity] ?? 3) < (sevRank[existingSev] ?? 3)) {
            f.element.setAttribute('data-darklens-severity', f.severity);
            f.element.setAttribute('data-darklens-id', f.id);
          }
        }
      }
    }

    if (showHighlights && result.findings.length > 0) {
      attachHoverListeners();
    }

    updatePill(result, { showFloatingBadge, showHighlights });
  }

  function focusFinding(id) {
    const finding = findingsById.get(id);
    if (!finding || !finding.element || !finding.element.isConnected) return false;

    const el = finding.element;
    el.setAttribute('data-darklens-severity', finding.severity);
    el.setAttribute('data-darklens-id', finding.id);
    el.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });

    for (const prev of document.querySelectorAll('[data-darklens-spotlight]')) {
      prev.removeAttribute('data-darklens-spotlight');
    }
    el.setAttribute('data-darklens-spotlight', 'true');

    clearTimeout(spotlightTimer);
    // Show tooltip slightly after scroll begins so position matches viewport.
    setTimeout(() => showTooltip(finding), 250);
    spotlightTimer = setTimeout(() => {
      el.removeAttribute('data-darklens-spotlight');
      hideTooltip();
    }, 3600);
    return true;
  }

  function clearAll() {
    clearHighlights();
    removePill();
    findingsById.clear();
  }

  DL.highlighter = { apply, focusFinding, clearHighlights, clearAll };
})();
