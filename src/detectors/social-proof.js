/**
 * Detector: Pressured Social Proof
 *
 * Flags real-time activity claims ("47 people are viewing this right now",
 * "In 14 people's carts", "Rohan from Bengaluru just bought this") that are
 * frequently inflated, simulated, or used to trigger herd behavior.
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const SOCIAL_RE = /\b(\d[\d,]*\+?\s+(?:people|users|shoppers|customers|visitors|travelers|guests|buyers|others)\s+(?:are\s+)?(?:currently\s+)?(?:viewing|looking\s+at|watching|checking|browsing|considering|interested\s+in|bought|booked|ordered|purchased)|in\s+\d[\d,]*\+?\s+(?:people'?s\s+|other\s+)?(?:carts?|bags?|baskets?)|\d[\d,]*\+?\s+(?:bought|ordered|sold|booked|claimed)\s+(?:in\s+the\s+(?:past|last)\s+\d*\s*(?:hour|hr|minute|min|day)s?|today|recently)|someone\s+(?:in|from)\s+[A-Z][a-zA-Z\s]{1,24}\s+(?:just\s+)?(?:bought|ordered|purchased|booked|signed\s+up)|high\s+demand\s*[!—–:-]?\s*(?:booked|ordered|viewed)\s+\d+\s+times)\b/i;

  DL.registerDetector({
    id: 'social-proof',
    name: 'Pressured Social Proof',
    severity: 'medium',
    description: 'Shows live viewer or purchase counters to nudge herd behavior.',
    detect(root) {
      const hits = dom.findText(root, SOCIAL_RE, { maxLength: 200 });
      return hits.map((hit) => ({
        element: hit.element,
        text: dom.truncate(hit.text),
        matched: hit.match[0],
        reason: 'Live activity badges are often unverifiable and designed to manufacture urgency.',
        confidence: 0.82,
      }));
    },
  });
})();
