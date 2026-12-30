/**
 * Detector: Hidden / Drip Fees
 *
 * Flags late-stage surcharges (convenience fees, platform fees, handling
 * charges, secured packaging fees, surge fees) when accompanied by a price.
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const FEE_RE = /\b(convenience\s+fee|platform\s+fee|handling\s+(?:fee|charge)s?|marketplace\s+fee|protect\s+promise\s+fee|offer\s+handling\s+fee|(?:secured\s+)?packaging\s+(?:fee|charge)s?|booking\s+fee|internet\s+handling|processing\s+fee|service\s+(?:fee|charge)|payment\s+(?:gateway\s+)?fee|small\s+(?:cart|order)\s+fee|surge\s+(?:fee|charge)|rain\s+(?:fee|surge)|high\s+demand\s+(?:fee|surge)|resort\s+fee|cleaning\s+fee|admin(?:istration)?\s+fee)\b/i;

  const PRICE_RE = /(?:[₹$€£¥]\s*\d|\b(?:rs\.?|inr|usd|eur|gbp)\s*\d|\+\s*\d+(?:\.\d{1,2})?|\b\d+(?:\.\d{2})\b)/i;

  /** Climb until the nearest ancestor that holds both the fee label and its price. */
  function findRowWithPrice(el) {
    for (let node = el, i = 0; node && i <= 3; node = node.parentElement, i++) {
      if (dom.isSkippable(node) || node === node.ownerDocument.body) break;
      const text = dom.normalize(node.textContent);
      if (text.length > 200) break;
      if (PRICE_RE.test(text)) return { element: node, text };
    }
    return null;
  }

  DL.registerDetector({
    id: 'hidden-costs',
    name: 'Drip / Junk Fee',
    severity: 'high',
    description: 'Adds unexpected fees (platform, convenience, handling, packaging) late in checkout.',
    detect(root) {
      const hits = dom.findText(root, FEE_RE, { maxLength: 160 });
      const findings = [];
      const seen = new Set();

      for (const hit of hits) {
        const ctx = findRowWithPrice(hit.element);
        if (!ctx) continue;
        // Skip "Free" or "₹0" waived fees
        if (/\b(?:free|waived)\b|[₹$€£]\s*0(?:\.00)?\b/i.test(ctx.text)) continue;
        if (seen.has(ctx.element)) continue;

        seen.add(ctx.element);
        findings.push({
          element: ctx.element,
          text: dom.truncate(ctx.text),
          matched: hit.match[0],
          reason: 'Extra surcharge added on top of the listed item price (drip pricing).',
          confidence: 0.88,
        });
      }

      return findings;
    },
  });
})();
