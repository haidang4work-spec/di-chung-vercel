// Logic tiền tệ dùng chung cho trình duyệt và máy chủ.
// Mọi số tiền được lưu là số nguyên theo đơn vị nhỏ nhất (VND: đồng, USD: cent).

export const CURRENCIES = {
  VND: {decimals: 0, label: 'Việt Nam Đồng (₫)'},
  USD: {decimals: 2, label: 'Đô la Mỹ ($)'},
  EUR: {decimals: 2, label: 'Euro (€)'},
  THB: {decimals: 2, label: 'Baht Thái (฿)'},
  JPY: {decimals: 0, label: 'Yên Nhật (¥)'},
  KRW: {decimals: 0, label: 'Won Hàn (₩)'},
  SGD: {decimals: 2, label: 'Đô la Singapore (S$)'},
  CNY: {decimals: 2, label: 'Nhân dân tệ (¥)'},
};

export const MAX_AMOUNT = 1e13; // giới hạn an toàn cho số nguyên trong JS

export function decimalsOf(currency) {
  return CURRENCIES[currency]?.decimals ?? 0;
}

const formatters = new Map();
export function formatMoney(minor, currency = 'VND', {signed = false} = {}) {
  const decimals = decimalsOf(currency);
  let f = formatters.get(currency);
  if (!f) {
    f = new Intl.NumberFormat('vi-VN', {style: 'currency', currency, minimumFractionDigits: decimals, maximumFractionDigits: decimals});
    formatters.set(currency, f);
  }
  const value = minor / 10 ** decimals;
  const text = f.format(Math.abs(value));
  if (minor < 0) return '−' + text;
  if (signed && minor > 0) return '+' + text;
  return text;
}

const UNITS = [
  [/^(k|n|ng|nghin|nghìn|ngan|ngàn)$/, 1e3],
  [/^(tr|trieu|triệu|m|cu|củ|chai)$/, 1e6],
  [/^(ty|tỷ|tỉ|ti|b)$/, 1e9],
];

function unitMultiplier(unit) {
  for (const [re, mult] of UNITS) if (re.test(unit)) return mult;
  return null;
}

/** Đọc một số "thường" (không có đơn vị) với quy ước dấu phân cách kiểu Việt Nam. */
function parsePlain(s, decimals) {
  if (!/^\d+([.,]\d+)*$/.test(s)) return NaN;
  const dots = (s.match(/\./g) || []).length;
  const commas = (s.match(/,/g) || []).length;
  if (dots + commas === 0) return Number(s);
  if (decimals === 0) return Number(s.replace(/[.,]/g, ''));
  // Tiền có phần lẻ: dấu xuất hiện cuối cùng là dấu thập phân nếu sau nó có 1–2 chữ số.
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const tail = s.slice(last + 1);
  const sepCount = s[last] === '.' ? dots : commas;
  if (tail.length <= 2 && (sepCount === 1 || (dots && commas))) {
    return Number(s.slice(0, last).replace(/[.,]/g, '') + '.' + tail);
  }
  return Number(s.replace(/[.,]/g, ''));
}

/** Đọc một số hạng như "150k", "1tr2", "1,5tr", "150.000", "12.50". Trả về số (đơn vị lớn), hoặc NaN. */
function parseTerm(raw, decimals) {
  const s = raw.trim();
  if (!s) return NaN;
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*([a-zà-ỹđ]+)\s*(\d*)$/i);
  if (m) {
    const mult = unitMultiplier(m[2].toLowerCase());
    if (!mult) return NaN;
    const head = Number(m[1].replace(',', '.'));
    if (m[3]) {
      if (/[.,]/.test(m[1])) return NaN; // "1.5tr2" không hợp lệ
      return (head + Number('0.' + m[3])) * mult;
    }
    return head * mult;
  }
  return parsePlain(s, decimals);
}

/**
 * Chuyển chuỗi người dùng gõ thành số nguyên đơn vị nhỏ nhất.
 * Hỗ trợ: "150000", "150.000", "150k", "1tr2", "1,5 triệu", "50k + 30k", "12.50" (USD).
 * Trả về null nếu không hợp lệ.
 */
export function parseAmount(input, currency = 'VND') {
  if (input == null) return null;
  const decimals = decimalsOf(currency);
  const s = String(input).toLowerCase()
    .replace(/đồng|dong|s\$|vnd|usd|eur|thb|jpy|krw|sgd|cny|[₫đ$€฿¥₩]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  let total = 0;
  for (const part of s.split('+')) {
    const v = parseTerm(part.replace(/\s/g, ''), decimals);
    if (!Number.isFinite(v) || v < 0) return null;
    total += v;
  }
  const minor = Math.round(total * 10 ** decimals);
  if (!(minor > 0) || minor > MAX_AMOUNT) return null;
  return minor;
}

/** Hiển thị số tiền (đơn vị nhỏ nhất) dưới dạng chuỗi để điền vào ô nhập. */
export function amountToInput(minor, currency = 'VND') {
  const decimals = decimalsOf(currency);
  if (decimals === 0) return new Intl.NumberFormat('vi-VN').format(minor);
  return (minor / 10 ** decimals).toFixed(decimals).replace('.', ',');
}

/**
 * Chia `amount` theo trọng số nguyên, dùng phương pháp phần dư lớn nhất để tổng luôn khớp.
 * weights: [{m, w}] → Map(memberId → số tiền)
 */
export function allocate(amount, weights) {
  const valid = weights.filter((x) => x.w > 0);
  const total = valid.reduce((s, x) => s + x.w, 0);
  const out = new Map();
  if (!total) return out;
  let used = 0;
  const rema = valid.map((x, i) => {
    const exact = (amount * x.w) / total;
    const base = Math.floor(exact);
    used += base;
    out.set(x.m, (out.get(x.m) || 0) + base);
    return {m: x.m, r: exact - base, i};
  });
  let left = amount - used;
  rema.sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % rema.length, left--) {
    out.set(rema[k].m, out.get(rema[k].m) + 1);
  }
  return out;
}

/**
 * Phần mỗi người phải chịu trong một khoản chi.
 * expense: {amount, split_mode: 'equal'|'shares'|'exact', splits: [{m, v}]}
 */
export function shareOf(expense) {
  const {amount, split_mode: mode, splits} = expense;
  if (mode === 'exact') {
    const out = new Map();
    for (const {m, v} of splits) if (v > 0) out.set(m, (out.get(m) || 0) + v);
    return out;
  }
  const weights = splits.map(({m, v}) => ({m, w: mode === 'shares' ? Number(v) : (v ? 1 : 0)}));
  return allocate(amount, weights);
}

/** Số dư từng người: dương = được nhận lại, âm = cần trả. */
export function computeBalances(members, expenses) {
  const paid = new Map(members.map((m) => [m.id, 0]));
  const owed = new Map(members.map((m) => [m.id, 0]));
  for (const e of expenses) {
    paid.set(e.payer_id, (paid.get(e.payer_id) || 0) + e.amount);
    for (const [m, v] of shareOf(e)) owed.set(m, (owed.get(m) || 0) + v);
  }
  return members.map((m) => ({
    id: m.id,
    name: m.name,
    paid: paid.get(m.id) || 0,
    owed: owed.get(m.id) || 0,
    balance: (paid.get(m.id) || 0) - (owed.get(m.id) || 0),
  }));
}

/** Gợi ý ít lượt chuyển khoản nhất (tham lam): [{from, to, amount}] */
export function suggestSettlements(balances) {
  const debtors = balances.filter((b) => b.balance < 0).map((b) => ({id: b.id, left: -b.balance}));
  const creditors = balances.filter((b) => b.balance > 0).map((b) => ({id: b.id, left: b.balance}));
  debtors.sort((a, b) => b.left - a.left);
  creditors.sort((a, b) => b.left - a.left);
  const out = [];
  let i = 0;
  let j = 0;
  while (i < debtors.length && j < creditors.length) {
    const pay = Math.min(debtors[i].left, creditors[j].left);
    if (pay > 0) out.push({from: debtors[i].id, to: creditors[j].id, amount: pay});
    debtors[i].left -= pay;
    creditors[j].left -= pay;
    if (debtors[i].left === 0) i++;
    if (creditors[j].left === 0) j++;
  }
  return out;
}

export const CATEGORIES = {
  food: {icon: '🍜', label: 'Ăn uống'},
  transport: {icon: '🚕', label: 'Di chuyển'},
  stay: {icon: '🏨', label: 'Chỗ ở'},
  ticket: {icon: '🎟️', label: 'Vé & tham quan'},
  shopping: {icon: '🛍️', label: 'Mua sắm'},
  other: {icon: '🧾', label: 'Khác'},
  transfer: {icon: '💸', label: 'Chuyển tiền'},
};

const GUESS = [
  ['food', /ăn|uống|cafe|cà phê|cf|trà|bia|nhậu|lẩu|nướng|bún|phở|cơm|bánh|hải sản|quán|nhà hàng|sáng|trưa|tối|chè|kem|snack|nước/i],
  ['transport', /xe|taxi|grab|xăng|vé tàu|tàu|máy bay|bay|bus|buýt|thuyền|phà|gửi xe|cầu đường|be |gojek|uber|train|flight/i],
  ['stay', /khách sạn|ks|homestay|resort|phòng|villa|hotel|airbnb|nhà nghỉ|motel|lều|cắm trại/i],
  ['ticket', /vé|tour|tham quan|cáp treo|vào cổng|bảo tàng|công viên|vinwonders|show/i],
  ['shopping', /mua|quà|chợ|siêu thị|đặc sản|shop|mart/i],
];

/** Đoán nhóm chi tiêu từ nội dung. */
export function guessCategory(text) {
  for (const [cat, re] of GUESS) if (re.test(text || '')) return cat;
  return null;
}
