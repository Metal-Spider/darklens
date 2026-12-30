/**
 * DOM helpers shared by every detector.
 *
 * Detectors work on *text elements*: the smallest elements whose text
 * matches a phrase. Many sites split a sentence across tags
 * ("Only <b>3</b> left!"), so we start from text nodes, walk up a few
 * ancestors, and test each ancestor's whole text.
 */
(() => {
  const DL = globalThis.DarkLens;

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'TEXTAREA', 'SELECT',
    'OPTION', 'CODE', 'PRE', 'HEAD', 'TITLE', 'META', 'IFRAME', 'CANVAS',
  ]);
  const UI_SELECTOR = '[data-darklens-ui]';

  /** Collapse whitespace so regexes don't have to care about layout. */
  function normalize(text) {
    return (text || '').replace(/[\s\u00a0\u200b]+/g, ' ').trim();
  }

  function isSkippable(el) {
    if (!el || el.nodeType !== 1) return true;
    if (SKIP_TAGS.has(el.tagName.toUpperCase())) return true;
    if (el.closest(UI_SELECTOR)) return true;
    return false;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden], [aria-hidden="true"]')) return false;
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    }
    // Fallback (older browsers / jsdom): walk computed styles.
    const win = el.ownerDocument.defaultView;
    for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
      const style = win.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
    }
    return true;
  }

  /**
   * Candidate text elements under `root`: elements with short text that
   * contain at least one text node in their subtree.
   *
   * @param {Element|Document} root
   * @param {{maxLength?: number, climb?: number}} opts
   * @returns {Element[]}
   */
  function textElements(root, { maxLength = 220, climb = 3 } = {}) {
    const doc = root.ownerDocument || root;
    const start = root.nodeType === 9 ? root.body || root.documentElement : root;
    if (!start) return [];

    const seen = new Set();
    const out = [];
    const walker = doc.createTreeWalker(start, 4 /* NodeFilter.SHOW_TEXT */);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.nodeValue || !node.nodeValue.trim()) continue;
      let el = node.parentElement;
      for (let i = 0; el && i <= climb; i++, el = el.parentElement) {
        if (seen.has(el)) continue;
        seen.add(el);
        if (isSkippable(el)) break;
        const len = normalize(el.textContent).length;
        if (len > maxLength) break;
        out.push(el);
      }
    }
    return out;
  }

  /** Keep only the deepest elements: drop any element that contains another one in the list. */
  function deepest(elements) {
    return elements.filter((el) => !elements.some((other) => other !== el && el.contains(other)));
  }

  /**
   * Find the smallest visible elements whose text matches `regex`.
   * @returns {{element: Element, text: string, match: RegExpMatchArray}[]}
   */
  function findText(root, regex, opts = {}) {
    const matches = new Map();
    for (const el of textElements(root, opts)) {
      const text = normalize(el.textContent);
      const m = text.match(regex);
      if (m) matches.set(el, { element: el, text, match: m });
    }
    const keep = deepest([...matches.keys()]).filter(isVisible);
    return keep.map((el) => matches.get(el));
  }

  /**
   * The neighbourhood of an element: itself or its nearest ancestor with
   * at most `maxLength` characters of text. Used to check context words
   * that live next to a match ("Deal ends in" + <span>04:59</span>).
   * @returns {{element: Element, text: string}}
   */
  function context(el, maxLength = 320) {
    let best = { element: el, text: normalize(el.textContent) };
    for (let node = el.parentElement, i = 0; node && i < 3; node = node.parentElement, i++) {
      if (isSkippable(node) || node === node.ownerDocument.body) break;
      const t = normalize(node.textContent);
      if (t.length > maxLength) break;
      best = { element: node, text: t };
    }
    return best;
  }

  /** Human-readable label for a form control. */
  function labelFor(input) {
    const doc = input.ownerDocument;
    const parts = [];
    if (input.id) {
      const lbl = doc.querySelector(`label[for="${CSS_escape(input.id)}"]`);
      if (lbl) parts.push(lbl.textContent);
    }
    const wrap = input.closest('label');
    if (wrap) parts.push(wrap.textContent);
    if (input.getAttribute('aria-label')) parts.push(input.getAttribute('aria-label'));
    const labelledBy = input.getAttribute('aria-labelledby');
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = doc.getElementById(id);
        if (ref) parts.push(ref.textContent);
      }
    }
    if (!parts.length && input.parentElement) parts.push(input.parentElement.textContent);
    return normalize(parts.join(' ')).slice(0, 300);
  }

  /** The element worth outlining for a control: its label/wrapper rather than a 13px box. */
  function highlightTargetFor(input) {
    return input.closest('label') || (input.id && input.ownerDocument.querySelector(`label[for="${CSS_escape(input.id)}"]`)) || input.parentElement || input;
  }

  function CSS_escape(value) {
    const css = globalThis.CSS;
    if (css && typeof css.escape === 'function') return css.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  function truncate(text, n = 140) {
    return text.length > n ? `${text.slice(0, n - 1)}…` : text;
  }

  DL.dom = {
    normalize, isVisible, isSkippable, textElements, deepest, findText,
    context, labelFor, highlightTargetFor, truncate, UI_SELECTOR,
  };
})();
