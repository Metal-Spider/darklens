/**
 * DarkLens global namespace.
 *
 * Every file in the content-script bundle shares one global scope (the
 * extension's isolated world), so modules attach themselves to
 * `globalThis.DarkLens` instead of using import/export. That keeps the
 * extension build-free: load it unpacked and it runs.
 */
(() => {
  if (globalThis.DarkLens) return;

  const SEVERITIES = ['high', 'medium', 'low'];
  const detectors = [];

  function registerDetector(def) {
    const required = ['id', 'name', 'severity', 'description', 'detect'];
    for (const key of required) {
      if (!(key in def)) throw new Error(`DarkLens detector is missing "${key}"`);
    }
    if (!SEVERITIES.includes(def.severity)) {
      throw new Error(`DarkLens detector "${def.id}" has invalid severity "${def.severity}"`);
    }
    if (detectors.some((d) => d.id === def.id)) return;
    detectors.push(Object.freeze({ ...def }));
  }

  globalThis.DarkLens = {
    version: '0.2.0',
    SEVERITIES,
    SEVERITY_WEIGHT: { high: 3, medium: 2, low: 1 },
    detectors,
    registerDetector,
  };
})();
