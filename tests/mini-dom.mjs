/**
 * Minimal, zero-dependency HTML/DOM parser & tree for running DarkLens
 * detector tests with `node --test` (no npm install required).
 */

const VOID_TAGS = new Set(['INPUT', 'BR', 'HR', 'IMG', 'META', 'LINK']);

class Node {
  constructor(nodeType, ownerDocument) {
    this.nodeType = nodeType;
    this.ownerDocument = ownerDocument;
    this.parentElement = null;
    this.childNodes = [];
  }
  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === this.ownerDocument.documentElement || cur === this.ownerDocument) return true;
      cur = cur.parentElement;
    }
    return false;
  }
}

class TextNode extends Node {
  constructor(value, ownerDocument) {
    super(3, ownerDocument);
    this.nodeValue = value;
  }
  get textContent() {
    return this.nodeValue;
  }
}

class Element extends Node {
  constructor(tagName, attrs, ownerDocument) {
    super(1, ownerDocument);
    this.tagName = tagName.toUpperCase();
    this.attributes = new Map();
    for (const [k, v] of Object.entries(attrs || {})) {
      this.attributes.set(k.toLowerCase(), v);
    }
    this.checked = this.attributes.has('checked');
    this.value = this.attributes.get('value') || '';
    this.id = this.attributes.get('id') || '';
  }

  appendChild(node) {
    node.parentElement = this;
    this.childNodes.push(node);
    return node;
  }

  get textContent() {
    return this.childNodes.map((c) => c.textContent).join('');
  }

  getAttribute(name) {
    const key = name.toLowerCase();
    return this.attributes.has(key) ? this.attributes.get(key) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name.toLowerCase());
  }

  setAttribute(name, val) {
    const key = name.toLowerCase();
    this.attributes.set(key, String(val));
    if (key === 'id') this.id = String(val);
    if (key === 'checked') this.checked = true;
  }

  removeAttribute(name) {
    this.attributes.delete(name.toLowerCase());
  }

  contains(other) {
    for (let cur = other; cur; cur = cur.parentElement) {
      if (cur === this) return true;
    }
    return false;
  }

  matches(selector) {
    return selector.split(',').some((part) => matchesSimple(this, part.trim()));
  }

  closest(selector) {
    for (let cur = this; cur && cur.nodeType === 1; cur = cur.parentElement) {
      if (cur.matches(selector)) return cur;
    }
    return null;
  }

  querySelectorAll(selector) {
    const out = [];
    const walk = (el) => {
      for (const child of el.childNodes) {
        if (child.nodeType === 1) {
          if (child.matches(selector)) out.push(child);
          walk(child);
        }
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  compareDocumentPosition(other) {
    const all = [];
    const walk = (n) => {
      all.push(n);
      for (const c of n.childNodes) walk(c);
    };
    walk(this.ownerDocument.documentElement);
    const a = all.indexOf(this);
    const b = all.indexOf(other);
    return a < b ? 4 : 2;
  }
}

function matchesSimple(el, sel) {
  if (!sel) return false;
  // Support tag, #id, .class, [attr], [attr="val"] combinations
  let rest = sel;
  const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[0].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokens = rest.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || [];
  if (tokens.join('') !== rest) return false;
  for (const tok of tokens) {
    if (tok.startsWith('#')) {
      if (el.id !== tok.slice(1)) return false;
    } else if (tok.startsWith('.')) {
      const classes = (el.getAttribute('class') || '').split(/\s+/);
      if (!classes.includes(tok.slice(1))) return false;
    } else if (tok.startsWith('[')) {
      const inner = tok.slice(1, -1);
      const eq = inner.indexOf('=');
      if (eq === -1) {
        if (!el.hasAttribute(inner.trim())) return false;
      } else {
        const k = inner.slice(0, eq).trim();
        const v = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        if (el.getAttribute(k) !== v) return false;
      }
    }
  }
  return true;
}

function parseAttrs(str) {
  const attrs = {};
  const re = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(str))) {
    attrs[m[1]] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

export function parseHTML(html, pathname = '/product') {
  const doc = {
    nodeType: 9,
    location: { pathname },
    defaultView: {
      navigator: { userAgent: 'MiniDOM' },
      getComputedStyle(el) {
        const style = el.getAttribute('style') || '';
        const get = (prop) => {
          const m = style.match(new RegExp(`${prop}\\s*:\\s*([^;]+)`, 'i'));
          return m ? m[1].trim() : '';
        };
        return {
          display: get('display') || 'block',
          visibility: get('visibility') || 'visible',
          opacity: get('opacity') || '1',
        };
      },
    },
    createTreeWalker(root, whatToShow) {
      const nodes = [];
      const walk = (n) => {
        for (const c of n.childNodes) {
          if (whatToShow === 4 && c.nodeType === 3) nodes.push(c);
          if (c.nodeType === 1) walk(c);
        }
      };
      walk(root);
      let idx = -1;
      return {
        nextNode() {
          idx += 1;
          return nodes[idx] || null;
        },
      };
    },
    querySelector(sel) {
      return this.documentElement.querySelector(sel);
    },
    querySelectorAll(sel) {
      return this.documentElement.querySelectorAll(sel);
    },
    getElementById(id) {
      return this.documentElement.querySelector(`#${id}`);
    },
  };

  const root = new Element('html', {}, doc);
  const body = new Element('body', {}, doc);
  root.appendChild(body);
  doc.documentElement = root;
  doc.body = body;

  // Strip comments and scripts/styles body content safely for tests
  const cleaned = html.replace(/<!--[\s\S]*?-->/g, '');
  const stack = [body];
  const tokenRe = /<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(cleaned))) {
    const [, closeTag, openTag, rawAttrs, selfClose, text] = m;
    const parent = stack[stack.length - 1];
    if (text !== undefined) {
      parent.appendChild(new TextNode(decodeEntities(text), doc));
    } else if (openTag) {
      const upper = openTag.toUpperCase();
      if (upper === 'HTML' || upper === 'BODY' || upper === 'HEAD') continue;
      const el = new Element(upper, parseAttrs(rawAttrs), doc);
      parent.appendChild(el);
      if (!selfClose && !VOID_TAGS.has(upper)) {
        stack.push(el);
      }
    } else if (closeTag) {
      const upper = closeTag.toUpperCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === upper) {
          stack.length = i;
          break;
        }
      }
    }
  }

  return doc;
}
