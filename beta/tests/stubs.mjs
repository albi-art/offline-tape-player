/**
 * Minimal DOM classList stub for Node unit tests.
 */
export function makeCls() {
  const s = new Set();
  return {
    add(...ks) { for (const k of ks) if (k) s.add(k); },
    remove(...ks) { for (const k of ks) s.delete(k); },
    toggle(k, force) {
      if (force !== undefined) {
        if (force) s.add(k);
        else s.delete(k);
        return Boolean(force);
      }
      if (s.has(k)) { s.delete(k); return false; }
      s.add(k); return true;
    },
    contains(k) { return s.has(k); },
    get size() { return s.size; },
    values() { return s.values(); }
  };
}

/**
 * Minimal icon/button element stub with attribute, style, and classList support.
 */
export function makeIconStub(extra = {}) {
  const attrs = new Map();
  const listeners = new Map();
  return {
    innerHTML: '',
    textContent: '',
    style: { setProperty() {}, removeProperty() {} },
    classList: makeCls(),
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    removeAttribute(k) { attrs.delete(k); },
    hasAttribute(k) { return attrs.has(k); },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (!list) return;
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent(evt) {
      const list = listeners.get(evt?.type) || [];
      for (const fn of list.slice()) fn(evt);
      return true;
    },
    ...extra
  };
}

/**
 * Minimal generic element stub.
 */
export function makeBasicStub(extra = {}) {
  return {
    classList: makeCls(),
    style: { setProperty() {}, removeProperty() {} },
    textContent: '',
    innerHTML: '',
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    addEventListener() {},
    removeEventListener() {},
    ...extra
  };
}
