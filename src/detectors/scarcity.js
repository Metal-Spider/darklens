/**
 * Detector: False Scarcity
 *
 * Flags low-stock warnings ("Only 2 left in stock!", "Almost sold out",
 * "Only 1 room left at this price") that manufacture fear of scarcity.
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const SCARCITY_RE = /\b((?:only|just)\s+[1-9]\d?\s+(?:left|remaining|in\s+stock|items?\s+left|units?\s+left|rooms?\s+left|seats?\s+left|tickets?\s+left|spots?\s+left)|[1-9]\d?\s+(?:items?|units?|rooms?|seats?|tickets?)\s+(?:left|remaining)(?:\s+(?:in\s+stock|at\s+this\s+price))?|(?:only|just)\s+[1-9]\d?\s+left\s+(?:in\s+stock|at\s+this\s+price|on\s+our\s+site)|hurry[,!]?\s*(?:only\s+)?(?:a\s+few|[1-9]\d?)\s+left|almost\s+(?:sold\s+out|gone)|(?:very\s+)?few\s+left(?:\s+in\s+stock)?|low\s+stock(?:\s*[—–-]\s*order\s+soon)?|selling\s+(?:out\s+)?fast|last\s+[1-9]\d?\s+(?:items?|units?|rooms?|seats?|pieces?)\s+(?:left|remaining|available))\b/i;

  DL.registerDetector({
    id: 'scarcity',
    name: 'False Scarcity',
    severity: 'medium',
    description: 'Claims inventory is almost gone to push an impulse purchase.',
    detect(root) {
      const hits = dom.findText(root, SCARCITY_RE, { maxLength: 180 });
      return hits.map((hit) => ({
        element: hit.element,
        text: dom.truncate(hit.text),
        matched: hit.match[0],
        reason: 'Low-stock claim may be exaggerated or per-warehouse to create buying pressure.',
        confidence: 0.84,
      }));
    },
  });
})();
