/**
 * Detector: Fake Urgency & Countdown Timers
 *
 * Flags countdown clocks next to deal/checkout language and high-pressure
 * time-limit banners. Ignores plain timestamps and media durations.
 * Also remembers countdown values per URL in sessionStorage to detect
 * timers that mysteriously reset on reload.
 */
(() => {
  const DL = globalThis.DarkLens;
  const { dom } = DL;

  const CLOCK_RE = /\b(?:\d{1,2}\s*:\s*\d{2}(?:\s*:\s*\d{2})?|\d{1,2}\s*(?:d|days?)\s+\d{1,2}\s*(?:h|hrs?|hours?)|\d{1,2}\s*(?:h|hrs?|hours?)\s*(?:[:,]?\s*)?\d{1,2}\s*(?:m|mins?|minutes?)(?:\s*\d{1,2}\s*(?:s|secs?|seconds?))?|\d{1,2}\s*(?:m|mins?|minutes?)\s*(?:[:,]?\s*)?\d{1,2}\s*(?:s|secs?|seconds?))\b/i;

  const URGENCY_CONTEXT_RE = /\b(offer|deal|sale|discount|flash|hurry|ends?\s+in|expir(?:es?|ing)|left|remaining|limited|only|checkout|cart|reserv(?:ed|ation)|price|order\s+within|grab|claim|act\s+now|today\s+only|fast)\b/i;

  const MEDIA_EXCLUDE_RE = /\b(duration|runtime|episode|podcast|track|audio|video|watch\s+time|ago|am|pm|ist|utc|gmt|est|pst)\b/i;

  const PHRASE_RE = /\b(hurry[,!.\s]+(?:offer|deal|sale|ends?|expir|before|limited|today)|offer\s+ends?\s+(?:soon|today|tonight|in)|deal\s+(?:ends?|expires?)\s+(?:soon|today|in)|flash\s+sale\s+(?:ending|ends?)|limited[- ]time\s+(?:offer|deal|only)|reserved?\s+(?:for\s+you\s+)?for\s+\d+\s*(?:min|minute|sec|second)s?|order\s+within\s+\d+\s*(?:hr|hour|min|minute)s?|price\s+(?:goes?\s+up|increases?)\s+(?:in|soon)|act\s+now\s+before|don'?t\s+miss\s+out[,!.\s]+(?:ends?|expires?)|today\s+only!?)\b/i;

  function parseSeconds(str) {
    const colon = str.match(/(\d{1,2})\s*:\s*(\d{2})(?:\s*:\s*(\d{2}))?/);
    if (colon) {
      const a = Number(colon[1]);
      const b = Number(colon[2]);
      const c = colon[3] !== undefined ? Number(colon[3]) : null;
      return c !== null ? a * 3600 + b * 60 + c : a * 60 + b;
    }
    const h = Number((str.match(/(\d{1,2})\s*(?:h|hrs?|hours?)/i) || [])[1] || 0);
    const m = Number((str.match(/(\d{1,2})\s*(?:m|mins?|minutes?)/i) || [])[1] || 0);
    const s = Number((str.match(/(\d{1,2})\s*(?:s|secs?|seconds?)/i) || [])[1] || 0);
    return h * 3600 + m * 60 + s;
  }

  function checkTimerReset(doc, key, seconds) {
    if (!seconds || seconds <= 0) return false;
    try {
      const storage = doc.defaultView && doc.defaultView.sessionStorage;
      if (!storage) return false;
      const storeKey = `darklens:timer:${key}`;
      const raw = storage.getItem(storeKey);
      const now = Date.now();
      if (raw) {
        const prev = JSON.parse(raw);
        const elapsedSec = (now - prev.ts) / 1000;
        // If at least 4s passed since last visit and the timer jumped back up, it likely resets.
        if (elapsedSec >= 4 && seconds > prev.seconds - elapsedSec + 10 && seconds >= prev.seconds - 2) {
          storage.setItem(storeKey, JSON.stringify({ seconds, ts: now }));
          return true;
        }
      }
      storage.setItem(storeKey, JSON.stringify({ seconds, ts: now }));
    } catch {
      // sessionStorage may be blocked in sandboxed frames or tests
    }
    return false;
  }

  DL.registerDetector({
    id: 'urgency',
    name: 'Fake Urgency',
    severity: 'high',
    description: 'Pressures you to buy fast with countdown timers or artificial deadlines.',
    detect(root) {
      const findings = [];
      const claimed = new Set();
      const doc = root.ownerDocument || root;

      // 1. Countdown clocks paired with urgency/deal context
      const clockHits = dom.findText(root, CLOCK_RE, { maxLength: 140 });
      clockHits.forEach((hit, idx) => {
        const ctx = dom.context(hit.element, 260);
        if (!URGENCY_CONTEXT_RE.test(ctx.text)) return;
        if (MEDIA_EXCLUDE_RE.test(ctx.text)) return;
        if (claimed.has(ctx.element)) return;

        claimed.add(ctx.element);
        claimed.add(hit.element);
        const secs = parseSeconds(hit.match[0]);
        const didReset = checkTimerReset(doc, `${doc.location ? doc.location.pathname : ''}:${idx}`, secs);

        findings.push({
          element: ctx.element,
          text: dom.truncate(ctx.text),
          matched: hit.match[0],
          reason: didReset
            ? 'Countdown timer appears to reset between visits — likely artificial urgency.'
            : 'Countdown timer paired with sales/checkout pressure to rush your decision.',
          confidence: didReset ? 0.96 : 0.85,
        });
      });

      // 2. Explicit urgency phrases (skip elements already covered by a clock finding)
      const phraseHits = dom.findText(root, PHRASE_RE, { maxLength: 180 });
      for (const hit of phraseHits) {
        const overlaps = [...claimed].some((el) => el.contains(hit.element) || hit.element.contains(el));
        if (overlaps) continue;
        claimed.add(hit.element);
        findings.push({
          element: hit.element,
          text: dom.truncate(hit.text),
          matched: hit.match[0],
          reason: 'Uses time-pressure wording to trigger fear of missing out (FOMO).',
          confidence: 0.78,
        });
      }

      return findings;
    },
  });
})();
