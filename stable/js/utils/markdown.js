// @ts-check
(() => {
  'use strict';

  const ns = /** @type {any} */ (window).TapeBeta = /** @type {any} */ (window).TapeBeta || {};
  const { escapeHtml } = ns.utils;

  /** @param {string} h */
  function sanitizeHref(h) {
    const url = String(h || '').trim();
    if (/^(https?:\/\/|mailto:|obsidian:\/\/)/i.test(url)) return url;
    if (/^(\.\/|\.\.\/|\/|#|[a-zA-Z0-9._-]+(\/|$))/.test(url) && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(url)) return url;
    return null;
  }

  /** @param {string} tok */
  function parseTimestampSec(tok) {
    const p = tok.split(':').map(Number);
    if (p.some((n) => !Number.isFinite(n) || n < 0)) return null;
    if (p.length === 2 && p[1] < 60) return p[0] * 60 + p[1];
    if (p.length === 3 && p[1] < 60 && p[2] < 60) return p[0] * 3600 + p[1] * 60 + p[2];
    return null;
  }

  /** @param {string} escaped */
  function linkifyPlainText(escaped) {
    return escaped.replace(/((?:https?|obsidian):\/\/[^\s<]+|(?<![0-9A-Za-z:_])(?:\d{1,2}:)?\d{1,2}:\d{2}(?![0-9A-Za-z:]))/g, (tok) => {
      if (/^(?:https?|obsidian):\/\//i.test(tok)) {
        const trail = tok.match(/([.,;:!?)\]]+)$/)?.[1] || '';
        const url = trail ? tok.slice(0, -trail.length) : tok;
        const safe = sanitizeHref(url);
        const targetAttr = /^https?:\/\//i.test(url) ? ' target="_blank" rel="noopener noreferrer"' : '';
        return safe ? `<a href="${safe}"${targetAttr}>${url}</a>${trail}` : tok;
      }
      const sec = parseTimestampSec(tok);
      return sec !== null ? `<button type="button" class="md-ts-btn" data-sec="${sec}">${tok}</button>` : tok;
    });
  }

  /** @param {string} text */
  function formatInlineMarkdown(text) {
    /** @param {string} chunk */
    const fmtText = (chunk) => linkifyPlainText(escapeHtml(chunk).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>'));
    const out = [];
    const re = /(`[^`]+`|\[([^\]]+)\]\(([^)\s]+)\))/g;
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push(fmtText(text.slice(last, m.index)));
      if (m[0].startsWith('`')) {
        out.push(`<code>${escapeHtml(m[0].slice(1, -1))}</code>`);
      } else {
        const safe = sanitizeHref(m[3]);
        const lbl = fmtText(m[2]);
        const targetAttr = safe && /^https?:\/\//i.test(safe) ? ' target="_blank" rel="noopener noreferrer"' : '';
        out.push(safe ? `<a href="${escapeHtml(safe)}"${targetAttr}>${lbl}</a>` : lbl);
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(fmtText(text.slice(last)));
    return out.join('');
  }

  /** @param {string} md */
  function renderMarkdown(md) {
    /** @type {string[]} */
    const root = [];
    /** @type {{ level: number, id: string, content: string[] }[]} */
    const stack = [];
    let inList = false, inCode = false;
    /** @type {string[]} */
    let code = [];
    let secId = 0;
    const target = () => stack[stack.length - 1]?.content ?? root;
    const closeList = () => { if (inList) { target().push('</ul>'); inList = false; } };
    /** @param {number} lvl */
    const closeTo = (lvl) => {
      while (stack.length && stack[stack.length - 1].level >= lvl) {
        closeList();
        const s = stack.pop();
        if (s) target().push(`<div class="about-sec collapsed" data-sec="${s.id}">${s.content.join('')}</div>`);
      }
    };

    for (const line of String(md || '').replace(/\r\n/g, '\n').split('\n')) {
      const tr = line.trim();
      if (tr.startsWith('```')) {
        if (!inCode) { closeList(); inCode = true; code = []; }
        else { target().push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`); inCode = false; }
        continue;
      }
      if (inCode) { code.push(line); continue; }
      if (!tr) { closeList(); continue; }

      const hm = tr.match(/^(#{1,3})\s+(.+)$/);
      if (hm) {
        closeList();
        const lvl = hm[1].length;
        closeTo(lvl);
        const id = 's' + (++secId);
        const rawH = hm[2].replace(/[`*]/g, '').trim();
        target().push(
          `<div class="about-heading collapsed" data-level="${lvl}" data-sec="${id}" data-raw="${escapeHtml(rawH)}" role="button" tabindex="0" aria-expanded="false">` +
          `<span class="about-caret">▾</span><span>${formatInlineMarkdown(hm[2])}</span></div>`
        );
        stack.push({ level: lvl, id, content: [] });
        continue;
      }

      const lm = tr.match(/^[-*+]\s+(.+)$/);
      if (lm) {
        if (!inList) { target().push('<ul>'); inList = true; }
        target().push(`<li>${formatInlineMarkdown(lm[1])}</li>`);
        continue;
      }

      closeList();
      target().push(`<p>${formatInlineMarkdown(tr)}</p>`);
    }

    if (inCode) target().push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
    closeTo(1);
    closeList();
    return root.join('');
  }

  /**
   * Find the timestamp button whose `data-sec` is the largest value <= `curSec + 0.5`.
   * @param {ParentNode | null | undefined} container
   * @param {number} curSec
   * @returns {HTMLElement | null}
   */
  function findActiveTimestampEl(container, curSec) {
    if (!container || typeof container.querySelectorAll !== 'function' || !Number.isFinite(curSec) || curSec < 0) return null;
    const limit = curSec + 0.5;
    let bestEl = /** @type {HTMLElement | null} */ (null);
    let bestSec = -1;
    for (const node of container.querySelectorAll('.md-ts-btn')) {
      const raw = node.getAttribute?.('data-sec');
      const sec = raw !== null && raw !== undefined && raw !== '' ? Number(raw) : NaN;
      if (!Number.isFinite(sec) || sec < 0 || sec > limit) continue;
      if (sec > bestSec) {
        bestSec = sec;
        bestEl = /** @type {HTMLElement} */ (node);
      }
    }
    return bestEl;
  }

  /**
   * In Clean Mode, replace timestamp button labels with their 1-based index per `.about-sec`.
   * Preserves original timestamp text in `data-ts` so toggling Clean Mode off restores labels.
   * @param {ParentNode | null | undefined} root
   * @param {boolean} isClean
   */
  function applyAboutCleanTimestamps(root, isClean) {
    if (!root || typeof root.querySelectorAll !== 'function') return;
    /** @type {Map<any, HTMLElement[]>} */
    const groups = new Map();
    for (const node of root.querySelectorAll('.md-ts-btn')) {
      const btn = /** @type {HTMLElement} */ (node);
      let groupKey = /** @type {any} */ (root);
      for (let p = btn.parentElement; p && p !== root; p = p.parentElement) {
        if (p.classList?.contains('about-sec')) { groupKey = p; break; }
      }
      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey)?.push(btn);
    }
    for (const list of groups.values()) {
      const pad = list.length >= 10 ? 2 : 1;
      for (let i = 0; i < list.length; i++) {
        const btn = list[i];
        const orig = btn.getAttribute?.('data-ts') || btn.textContent || '';
        if (!btn.getAttribute?.('data-ts')) btn.setAttribute?.('data-ts', orig);
        if (isClean) {
          btn.textContent = String(i + 1).padStart(pad, '0');
          btn.classList?.add('clean-idx');
          btn.setAttribute?.('aria-label', orig);
        } else {
          btn.textContent = orig;
          btn.classList?.remove('clean-idx');
          btn.removeAttribute?.('aria-label');
        }
      }
    }
  }

  ns.markdown = {
    sanitizeHref,
    parseTimestampSec,
    linkifyPlainText,
    formatInlineMarkdown,
    renderMarkdown,
    findActiveTimestampEl,
    applyAboutCleanTimestamps
  };
})();
