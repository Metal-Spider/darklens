/**
 * Detector: Pre-Selected Add-Ons & Opt-Ins
 *
 * Flags checkboxes and toggle switches that arrive checked by default for
 * paid extras (insurance, warranties, donations, tips, priority shipping)
 * or marketing / newsletter opt-ins.
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const CONTROL_SELECTOR = 'input[type="checkbox"], [role="checkbox"], [role="switch"]';

  const PAID_ADDON_RE = /\b(insurance|protect(?:ion|ed)?\s*(?:plan|order|trip|baggage|package)?|extended\s+warranty|damage\s+protection|donat(?:e|ion)|charity|feeding\s+india|contribute|tip\s+(?:your|the|driver|delivery)|priority\s+(?:delivery|shipping|handling)|express\s+protection|gift\s+wrap|add[- ]?on|membership|vip\s+pass|plus\s+trial|auto[- ]?renew|save\s+my\s+card|store\s+my\s+card)\b/i;

  const MARKETING_RE = /\b(newsletter|promotional|marketing|offers?\s+and\s+updates?|special\s+offers?|whatsapp\s+updates?|sms\s+(?:alerts?|updates?)|email\s+(?:offers?|updates?|deals?)|partner\s+offers?|third[- ]party\s+(?:offers?|partners?))\b/i;

  const BENIGN_RE = /\b(terms\s+(?:and|&)\s+conditions|privacy\s+policy|same\s+as\s+(?:billing|shipping)|remember\s+me|keep\s+me\s+signed\s+in|i\s+am\s+not\s+a\s+robot)\b/i;

  function isChecked(el) {
    if (el.tagName === 'INPUT') return !!el.checked;
    return el.getAttribute('aria-checked') === 'true';
  }

  DL.registerDetector({
    id: 'preselected',
    name: 'Pre-Selected Add-On',
    severity: 'high',
    description: 'Pre-checks optional paid extras or marketing opt-ins hoping you will not notice.',
    detect(root) {
      const start = root.nodeType === 9 ? root.body || root.documentElement : root;
      if (!start || typeof start.querySelectorAll !== 'function') return [];

      const findings = [];
      const seenTargets = new Set();

      for (const el of start.querySelectorAll(CONTROL_SELECTOR)) {
        if (dom.isSkippable(el) || !isChecked(el)) continue;
        // Hidden checkboxes are often wrapped in styled custom switches; check target visibility.
        const target = dom.highlightTargetFor(el);
        if (!dom.isVisible(el) && !dom.isVisible(target)) continue;
        if (seenTargets.has(target)) continue;

        const label = dom.labelFor(el);
        const text = label || dom.context(el, 220).text;
        if (!text || BENIGN_RE.test(text)) continue;

        const paidMatch = text.match(PAID_ADDON_RE);
        const mktMatch = text.match(MARKETING_RE);
        if (!paidMatch && !mktMatch) continue;

        seenTargets.add(target);
        findings.push({
          element: target,
          text: dom.truncate(text),
          matched: (paidMatch || mktMatch)[0],
          reason: paidMatch
            ? 'Optional paid add-on or donation is pre-selected by default — review before paying.'
            : 'Marketing / promotional opt-in is pre-checked by default.',
          confidence: paidMatch ? 0.9 : 0.82,
        });
      }

      return findings;
    },
  });
})();
