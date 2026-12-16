// Tiện ích dựng giao diện an toàn (không dùng innerHTML, tương thích CSP chặt).

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) applyAttrs(el, attrs);
  append(el, children);
  return el;
}

function applyAttrs(el, attrs) {
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = Boolean(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
}

export function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const ICONS = {
  back: 'M15 18l-6-6 6-6',
  plus: 'M12 5v14M5 12h14',
  share: 'M4 12v7a2 2 0 002 2h12a2 2 0 002-2v-7M16 6l-4-4-4 4M12 2v13',
  more: 'M12 5h.01M12 12h.01M12 19h.01',
  receipt: 'M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6M9 16h3',
  scale: 'M12 3v18M5 21h14M6 7l-3 7a3 3 0 006 0L6 7zm12 0l-3 7a3 3 0 006 0l-3-7zM6 7h12M12 3l-1 2h2z',
  users: 'M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2M9 11a4 4 0 100-8 4 4 0 000 8zM23 21v-2a4 4 0 00-3-3.9M16 3.1a4 4 0 010 7.8',
  pencil: 'M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z',
  trash: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  search: 'M11 19a8 8 0 100-16 8 8 0 000 16zM21 21l-4.3-4.3',
  check: 'M20 6L9 17l-5-5',
  download: 'M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3',
  x: 'M18 6L6 18M6 6l12 12',
  swap: 'M7 16V4M3 8l4-4 4 4M17 8v12M21 16l-4 4-4-4',
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  user: 'M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2M12 11a4 4 0 100-8 4 4 0 000 8z',
};

export function icon(name, cls = 'icon') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.append(path);
  return svg;
}

export function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/);
  const last = parts[parts.length - 1] || '?';
  return last.slice(0, 2).toUpperCase();
}

function hash(s) {
  let x = 0;
  for (const ch of String(s)) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x;
}

export function avatar(member, small = false) {
  return h('span', {class: `avatar c${hash(member.id) % 8}${small ? ' sm' : ''}`, 'aria-hidden': 'true', text: initials(member.name)});
}

// ---------- Thông báo nhỏ ----------
export function toast(message, {error = false, action, duration = 3000} = {}) {
  const host = document.getElementById('toasts');
  const el = h('div', {class: 'toast' + (error ? ' error' : ''), role: error ? 'alert' : 'status'}, h('span', {text: message}));
  let timer;
  const close = () => { clearTimeout(timer); el.remove(); };
  if (action) el.append(h('button', {type: 'button', text: action.label, onclick: () => { close(); action.run(); }}));
  host.append(el);
  while (host.children.length > 1) host.firstElementChild.remove();
  timer = setTimeout(close, action ? Math.max(duration, 6000) : duration);
  return close;
}

// ---------- Hộp thoại dạng tấm trượt ----------
export function sheet({title, body, foot, onClose, labelledBy}) {
  const titleId = 'sheet-title-' + Math.random().toString(36).slice(2, 8);
  const dialog = h('dialog', {class: 'sheet', 'aria-labelledby': labelledBy || titleId});
  const close = () => dialog.close();
  dialog.append(
    h('div', {class: 'sheet-head'},
      h('h2', {id: titleId, text: title}),
      h('button', {type: 'button', class: 'btn ghost icon-btn', 'aria-label': 'Đóng', onclick: close}, icon('x'))),
    h('div', {class: 'sheet-body'}, body),
    foot ? h('div', {class: 'sheet-foot'}, foot) : null,
  );
  // Bấm ra ngoài để đóng
  dialog.addEventListener('click', (e) => { if (e.target === dialog) close(); });
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  return {dialog, close};
}

export function confirmSheet({title, message, ok = 'Đồng ý', danger = false}) {
  return new Promise((resolve) => {
    let result = false;
    const okBtn = h('button', {type: 'button', class: 'btn primary' + (danger ? ' danger-fill' : ''), text: ok, onclick: () => { result = true; s.close(); }});
    const s = sheet({
      title,
      body: h('p', {text: message}),
      foot: [h('button', {type: 'button', class: 'btn', text: 'Huỷ', onclick: () => s.close()}), okBtn],
      onClose: () => resolve(result),
    });
    okBtn.focus();
  });
}

export function promptSheet({title, label, value = '', ok = 'Lưu', maxlength = 60, placeholder = ''}) {
  return new Promise((resolve) => {
    let result = null;
    const input = h('input', {class: 'input', value, maxlength, placeholder, autocomplete: 'off', enterkeyhint: 'done'});
    const form = h('form', {class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (!v) { input.classList.add('invalid'); input.focus(); return; }
      result = v;
      s.close();
    }}, h('label', {class: 'field'}, label, input), h('button', {type: 'submit', class: 'hidden'}));
    const s = sheet({
      title,
      body: form,
      foot: [h('button', {type: 'button', class: 'btn', text: 'Huỷ', onclick: () => s.close()}),
        h('button', {type: 'button', class: 'btn primary', text: ok, onclick: () => form.requestSubmit()})],
      onClose: () => resolve(result),
    });
    input.focus();
    input.select();
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', {class: 'sr-only', 'aria-hidden': 'true'});
    ta.value = text;
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}
