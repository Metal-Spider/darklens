/**
 * Detector: Confirmshaming
 *
 * Flags opt-out buttons and links phrased to make you feel foolish,
 * careless, or stingy for declining an offer ("No thanks, I prefer paying
 * full price", "I'll risk it without protection").
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const INTERACTIVE_SELECTOR = 'button, a, [role="button"], [role="link"], input[type="button"], input[type="submit"]';

  const SHAMING_RE = /\b(no\s+thanks?,?\s*i\s+(?:don'?t|do\s+not|hate|prefer|want\s+to|like|would\s+rather|choose\s+to)|no,?\s*i\s+(?:hate|don'?t\s+(?:want|like|care)|prefer\s+to\s+(?:pay|overpay|miss|skip|risk)|want\s+to\s+(?:pay\s+full|pay\s+more|miss\s+out|overpay))|i(?:'ll|\s+will)?\s+(?:pay|keep\s+paying|rather\s+pay)\s+(?:full\s+price|more)|i\s+(?:don'?t|do\s+not)\s+(?:like|want|care\s+about)\s+(?:saving|discounts?|deals?|free\s+\w+|money|offers?|protecting)|i(?:'m|\s+am)\s+(?:happy|fine|okay|ok)\s+(?:paying\s+(?:full|more)|missing\s+out|without\s+(?:protection|coverage|savings?))|risk\s+it\s+without\s+(?:insurance|protection|coverage|warranty)|no,?\s*leave\s+me\s+(?:unprotected|behind|out)|skip\s+(?:my\s+)?(?:savings?|protection)\s+and\s+pay\s+more)\b/i;

  DL.registerDetector({
    id: 'confirmshaming',
    name: 'Confirmshaming',
    severity: 'high',
    description: 'Uses guilt-tripping language on decline buttons to steer you into saying yes.',
    detect(root) {
      const start = root.nodeType === 9 ? root.body || root.documentElement : root;
      if (!start || typeof start.querySelectorAll !== 'function') return [];

      const candidates = [...start.querySelectorAll(INTERACTIVE_SELECTOR)].filter(
        (el) => !dom.isSkippable(el) && dom.isVisible(el),
      );

      const matched = [];
      for (const el of candidates) {
        const text = dom.normalize(el.tagName === 'INPUT' ? el.value : el.textContent);
        if (!text || text.length > 180) continue;
        const m = text.match(SHAMING_RE);
        if (m) matched.push({ element: el, text, match: m });
      }

      const keep = new Set(dom.deepest(matched.map((item) => item.element)));
      return matched
        .filter((item) => keep.has(item.element))
        .map((item) => ({
          element: item.element,
          text: dom.truncate(item.text),
          matched: item.match[0],
          reason: 'Decline option uses manipulative guilt-trip phrasing instead of a neutral "No thanks".',
          confidence: 0.92,
        }));
    },
  });
})();
