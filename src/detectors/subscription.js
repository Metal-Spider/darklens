/**
 * Detector: Subscription Traps & Roach Motel
 *
 * Flags automatic renewal clauses after free trials and obstacles to
 * cancelling (having to phone or email support to cancel).
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const AUTO_RENEW_RE = /\b((?:automatically\s+|auto[- ]?)renews?\s+(?:at|for|after|every|unless)|renews?\s+automatically|billed\s+(?:automatically|monthly|annually|yearly)\s+(?:after|unless)|recurring\s+(?:charge|billing|payment)\s+(?:applies|unless|after)|after\s+(?:your\s+)?(?:free\s+)?trial[,.\s]+(?:you\s+will\s+be\s+)?(?:automatically\s+)?(?:charged|billed))\b/i;

  const ROACH_MOTEL_RE = /\b((?:call|phone|contact\s+(?:customer\s+)?(?:support|service)|email\s+us|write\s+to\s+us)\s+to\s+cancel|cannot\s+be\s+cancel(?:l)?ed\s+online|cancel(?:l)?ation\s+fee\s+(?:of|applies)|early\s+termination\s+fee)\b/i;

  DL.registerDetector({
    id: 'subscription',
    name: 'Subscription Trap',
    severity: 'medium',
    description: 'Hides automatic paid renewals or forces phone/support hoops to cancel.',
    detect(root) {
      const findings = [];
      const seen = new Set();

      for (const hit of dom.findText(root, ROACH_MOTEL_RE, { maxLength: 260 })) {
        seen.add(hit.element);
        findings.push({
          element: hit.element,
          text: dom.truncate(hit.text),
          matched: hit.match[0],
          reason: 'Makes cancelling harder than signing up ("Roach Motel" pattern).',
          confidence: 0.9,
        });
      }

      for (const hit of dom.findText(root, AUTO_RENEW_RE, { maxLength: 260 })) {
        if (seen.has(hit.element)) continue;
        seen.add(hit.element);
        findings.push({
          element: hit.element,
          text: dom.truncate(hit.text),
          matched: hit.match[0],
          reason: 'Converts into an automatic recurring charge unless you remember to cancel.',
          confidence: 0.83,
        });
      }

      return findings;
    },
  });
})();
