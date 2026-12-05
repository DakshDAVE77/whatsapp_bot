#!/usr/bin/env node
// Try the whole bot in your terminal: no WhatsApp, Google or internet needed.
// Messages go through the real server code; WhatsApp and the Google Sheet are in-memory stand-ins.
//
//   npm run demo
//
// Type a message as the visitor (e.g. "Hi, I'm at GEN-RE"). Type a number to tap that button / list row.
// Commands: /cv (send a PDF), /pin (share a location), /sheet (show the sheet tabs), /quit

const readline = require('node:readline');
const C = require('../src/content');
const { Store } = require('../src/store');
const { createApp } = require('../src/server');
const { fakeSheets, fakeWhatsApp, silent } = require('../test/fakes');

const PHONE = '919800000001';
let options = [];
let n = 0;

function show(spec) {
  options = [];
  const lines = [];
  if (spec.image) lines.push('[image]');
  if (spec.header) lines.push(`*${spec.header}*`);
  if (spec.doc) lines.push(`[document: ${spec.doc.filename}]`);
  if (spec.text) lines.push(...spec.text.split('\n'));
  if (spec.footer) lines.push(`_${spec.footer}_`);
  if (spec.buttons) for (const b of spec.buttons) { options.push({ kind: 'button', ...b }); lines.push(`  ${options.length}) [${b.title}]`); }
  if (spec.list) {
    lines.push(`  (list: ${spec.list.button})`);
    for (const s of spec.list.sections) {
      if (s.title) lines.push(`  -- ${s.title}`);
      for (const r of s.rows) { options.push({ kind: 'list', ...r }); lines.push(`  ${options.length}) ${r.title}${r.description ? ` - ${r.description}` : ''}`); }
    }
  }
  if (spec.cta) lines.push(`  [link: ${spec.cta.label} -> ${spec.cta.url}]`);
  if (spec.locreq) lines.push('  [Send location button]  (type /pin)');
  console.log(`\nBOT  ${lines.join('\n     ')}`);
}

function printTab(sheets, tab) {
  const rows = (sheets.tabs.get(tab) || []).filter((r) => r.some((v) => v !== ''));
  console.log(`\n== ${tab} (${Math.max(rows.length - 1, 0)} rows) ==`);
  const [h, ...body] = rows;
  for (const r of body) {
    const o = {};
    h.forEach((k, i) => { if (r[i] && k !== 'state_json' && k !== 'answers_json') o[k] = r[i]; });
    console.log(o);
  }
}

(async () => {
  const sheets = fakeSheets({ Contacts: [['name', 'phone']] });
  const store = new Store({ sheets, spreadsheetId: 'demo', content: C, log: silent, flushIntervalMs: 60000 });
  await store.init();
  const wa = fakeWhatsApp();
  const files = { save: async (buf, name) => `https://drive.google.com/demo/${encodeURIComponent(name)}` };
  const bot = createApp({ store, wa, content: C, env: { VERIFY_TOKEN: 'x', ADMIN_TOKEN: 'x' }, files, log: silent });

  const send = async (message) => {
    const before = wa.sent.length;
    await bot.processWebhook({ entry: [{ changes: [{ value: { contacts: [{ wa_id: PHONE, profile: { name: 'Demo User' } }], messages: [{ from: PHONE, id: `wamid.demo${++n}`, timestamp: String(Math.floor(Date.now() / 1000)), ...message }] } }] }] });
    for (const s of wa.sent.slice(before)) if (s.spec) show(s.spec);
  };

  console.log('GEN-RE bot demo. Type as the visitor; a number taps that option. /cv /pin /sheet /quit');
  console.log('Try: Hi, I\'m at GEN-RE');
  const rl = readline.createInterface({ input: process.stdin, terminal: Boolean(process.stdin.isTTY) });
  const prompt = () => process.stdout.write('\nYOU  ');
  prompt();
  for await (const raw of rl) {
    const line = raw.trim();
    if (!process.stdin.isTTY) console.log(line);
    if (!line) { prompt(); continue; }
    if (line === '/quit') break;
    if (line === '/sheet') { await store.flush(); for (const t of ['Contacts', 'Requests', 'Responses', 'Inbox']) printTab(sheets, t); prompt(); continue; }
    if (line === '/cv') { await send({ type: 'document', document: { id: `media${n}`, filename: 'My_CV.pdf', mime_type: 'application/pdf' } }); prompt(); continue; }
    if (line === '/pin') { await send({ type: 'location', location: { latitude: 23.0225, longitude: 72.5714, name: 'Ahmedabad' } }); prompt(); continue; }
    const k = /^\d+$/.test(line) ? options[Number(line) - 1] : null;
    if (k && k.kind === 'button') await send({ type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: k.id, title: k.title } } });
    else if (k) await send({ type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: k.id, title: k.title } } });
    else await send({ type: 'text', text: { body: line } });
    prompt();
  }
  rl.close();
  await store.close?.();
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
