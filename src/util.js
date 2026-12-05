// Small shared helpers.

/** Normalise a phone number to WhatsApp's wa_id format: digits only, with country code. */
function normalizePhone(raw, defaultCountryCode = '91') {
  if (raw === null || raw === undefined) return '';
  let d = String(raw).replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = defaultCountryCode + d;
  if (d.length < 11 || d.length > 15) return '';
  return d;
}

/** "2026-12-05 14:03:22" in the given time zone (sortable as text). */
function formatTs(date, timeZone = 'Asia/Kolkata') {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}

/** 0 -> A, 25 -> Z, 26 -> AA */
function colLetter(index0) {
  let n = index0 + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Lowercase alphanumerics only, for forgiving text matching. */
function normText(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '');
}

/** Template parameters can't contain newlines/tabs or 4+ consecutive spaces. */
function cleanTemplateParam(s, fallback) {
  const v = String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
  return v || fallback;
}

module.exports = { normalizePhone, formatTs, colLetter, normText, cleanTemplateParam };
