/**
 * DarkLens Scanner
 *
 * Runs every enabled detector against a document/subtree, deduplicates
 * overlapping findings, assigns stable finding IDs, and computes a
 * 0–100 manipulation score plus a Clean / Watch Out / Manipulative grade.
 */
(() => {
  const DL = globalThis.DarkLens;

  function computeSummary(findings) {
    const counts = { total: findings.length, high: 0, medium: 0, low: 0 };
    const byCategory = {};
    let weighted = 0;

    for (const f of findings) {
      counts[f.severity] = (counts[f.severity] || 0) + 1;
      byCategory[f.detectorId] = (byCategory[f.detectorId] || 0) + 1;
      weighted += DL.SEVERITY_WEIGHT[f.severity] || 1;
    }

    // Saturating curve: 0 -> 0, 1 medium -> ~18, 2 highs -> ~48, 5+ highs -> ~90+
    const score = findings.length === 0 ? 0 : Math.min(100, Math.round(100 * (1 - Math.exp(-weighted / 9))));

    let rating = 'Clean';
    let tone = 'clean';
    if (score >= 55 || counts.high >= 3) {
      rating = 'Manipulative';
      tone = 'danger';
    } else if (score >= 20 || counts.high >= 1 || counts.total >= 2) {
      rating = 'Caution';
      tone = 'warn';
    } else if (counts.total > 0) {
      rating = 'Mild';
      tone = 'warn';
    }

    return { score, rating, tone, counts, byCategory };
  }

  /**
   * Scan `root` using registered detectors.
   *
   * @param {Document|Element} root
   * @param {{disabledDetectors?: string[]}} [options]
   */
  function scan(root = document, options = {}) {
    const disabled = new Set(options.disabledDetectors || []);
    const raw = [];

    for (const detector of DL.detectors) {
      if (disabled.has(detector.id)) continue;
      let hits = [];
      try {
        hits = detector.detect(root) || [];
      } catch (err) {
        // One misbehaving page shouldn't break the other detectors.
        console.warn(`[DarkLens] detector "${detector.id}" failed:`, err);
      }

      for (const hit of hits) {
        if (!hit || !hit.element) continue;
        raw.push({
          detectorId: detector.id,
          detectorName: detector.name,
          severity: hit.severity || detector.severity,
          element: hit.element,
          text: hit.text || '',
          matched: hit.matched || '',
          reason: hit.reason || detector.description,
          confidence: hit.confidence ?? 0.8,
        });
      }
    }

    // Deduplicate same detector hitting nested elements; keep higher confidence / deeper node.
    const findings = [];
    for (const item of raw) {
      const dupIdx = findings.findIndex(
        (existing) =>
          existing.detectorId === item.detectorId &&
          (existing.element === item.element ||
            existing.element.contains(item.element) ||
            item.element.contains(existing.element)),
      );
      if (dupIdx === -1) {
        findings.push(item);
      } else {
        const prev = findings[dupIdx];
        const preferNew =
          item.confidence > prev.confidence ||
          (item.confidence === prev.confidence && prev.element.contains(item.element));
        if (preferNew) findings[dupIdx] = item;
      }
    }

    // Sort high -> medium -> low, then DOM order
    const rank = { high: 0, medium: 1, low: 2 };
    findings.sort((a, b) => {
      const diff = (rank[a.severity] ?? 3) - (rank[b.severity] ?? 3);
      if (diff !== 0) return diff;
      if (a.element === b.element) return 0;
      const pos = a.element.compareDocumentPosition(b.element);
      return pos & 4 ? -1 : 1;
    });

    findings.forEach((f, i) => {
      f.id = `dl-${i + 1}`;
    });

    return {
      findings,
      summary: computeSummary(findings),
      scannedAt: Date.now(),
    };
  }

  /** Strip DOM references so results can be sent over chrome.runtime messaging. */
  function serialize(result, url = '') {
    return {
      url,
      scannedAt: result.scannedAt,
      summary: result.summary,
      findings: result.findings.map(({ element, ...rest }) => rest),
    };
  }

  DL.scanner = { scan, serialize, computeSummary };
})();
