// End-to-end: Cloud API webhook payloads in -> WhatsApp messages out -> Google Sheet rows.

const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const C = { ...require('../src/content'), startPath: '' }; // these tests cover the full menu
const { Store } = require('../src/store');
const { createApp } = require('../src/server');
const { buildMessage } = require('../src/whatsapp');
const { fakeSheets, fakeWhatsApp, silent } = require('./fakes');

const ENV = { VERIFY_TOKEN: 'verify-me', ADMIN_TOKEN: 'admin-secret', APP_SECRET: 'app-secret' };
const PHONE = '919876543210';

async function setup(contacts = [['Name', 'Phone Number', 'College']], waOpts) {
  const sheets = fakeSheets({ Contacts: contacts });
  const store = new Store({ sheets, spreadsheetId: 'x', content: C, log: silent, flushIntervalMs: 60000 });
  await store.init();
  const wa = fakeWhatsApp(waOpts);
  const saved = [];
  const files = { save: async (buf, name) => { saved.push(name); return `https://drive.google.com/file/d/${saved.length}/view`; } };
  const bot = createApp({ store, wa, content: C, env: ENV, files, log: silent });
  let n = 0;
  const hook = (from, message, name = 'Riya Patel') => bot.processWebhook({
    entry: [{ changes: [{ value: { contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, id: `wamid.in${++n}`, ...message }] } }] }],
  });
  const lastTo = (to) => wa.sent.filter((s) => s.to === to && s.spec).at(-1).spec;
  const user = (to = PHONE) => ({
    text: (body) => hook(to, { type: 'text', text: { body } }),
    tap: (title) => {
      if (!lastTo(to).buttons) return user(to).pick(title); // 3-choice questions with "Others" are lists
      const b = lastTo(to).buttons.find((x) => x.title === title);
      assert.ok(b, `no button ${title}: ${JSON.stringify(lastTo(to))}`);
      return hook(to, { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: b.id, title } } });
    },
    pick: (title) => {
      const r = lastTo(to).list.sections.flatMap((s) => s.rows).find((x) => x.title === title);
      assert.ok(r, `no row ${title}`);
      return hook(to, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: r.id, title } } });
    },
    doc: (filename) => hook(to, { type: 'document', document: { id: 'media123', filename, mime_type: 'application/pdf' } }),
    last: () => lastTo(to),
  });
  return { sheets, store, wa, bot, hook, user, saved };
}

function table(sheets, tab) {
  const [h, ...rows] = sheets.tabs.get(tab);
  return rows.filter((r) => r.some((v) => v !== '')).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i] ?? ''])));
}

test('QR visitor: internship with CV -> Contacts, Requests, Responses filled; restart keeps state', async () => {
  const t = await setup([['Name', 'Phone Number', 'College'], ['Aman Gupta', '91234 56789', 'NIT']]);
  const u = t.user();
  await u.text("Hi, I'm at GEN-RE");
  assert.match(u.last().text, /thank you for attending GEN-RE/);
  await u.tap('Start');
  await u.pick('Internship');
  await u.pick('Marketing & Writing');
  await u.tap('Within 30 days');
  await u.tap('3 months');
  await u.tap('Part-time');
  await u.doc('Riya_CV.pdf');
  assert.equal(t.saved.length, 1);
  await u.tap('Yes'); // save name as Riya Patel
  assert.match(u.last().text, /CV: \*Received\*/);
  await u.tap('Submit');
  assert.match(u.last().text, /IN-0001/);
  await t.store.flush();

  const contacts = table(t.sheets, 'Contacts');
  const riya = contacts.find((c) => c['Phone Number'] === PHONE);
  assert.equal(riya.Name, 'Riya Patel');
  assert.equal(riya.door, 'qr');
  assert.ok(riya.consent_at);
  assert.equal(riya.request_refs, 'IN-0001');
  const aman = contacts.find((c) => c.Name === 'Aman Gupta');
  assert.equal(aman.College, 'NIT');

  const [req] = table(t.sheets, 'Requests');
  assert.equal(req.ref, 'IN-0001');
  assert.equal(req.team, 'Marketing & Writing');
  assert.equal(req.status, 'New');
  assert.match(req.document, /drive\.google\.com/);
  assert.match(req.details, /Mode: Part-time/);

  const resp = table(t.sheets, 'Responses');
  assert.deepEqual(resp.map((r) => r.step), ['MENU', 'IN_AREA', 'IN_START', 'IN_LEN', 'IN_MODE', 'IN_CV', 'NAME', 'SUMMARY']);
  assert.equal(resp.find((r) => r.step === 'IN_CV').input_type, 'doc');

  // Team marks it under review; the person checks STATUS.
  const g = t.sheets.tabs.get('Requests');
  g[1][g[0].indexOf('status')] = 'Under review';
  await t.store.poll();
  await u.text('STATUS');
  assert.match(u.last().text, /IN-0001\* · Internship, Marketing & Writing\nStatus: Under review/);

  // Restart: a new process continues reference numbers and remembers the person.
  await t.store.flush();
  const store2 = new Store({ sheets: t.sheets, spreadsheetId: 'x', content: C, log: silent });
  await store2.init();
  assert.equal(store2.get(PHONE).name, 'Riya');
  assert.ok(store2.get(PHONE).consentAt);
  assert.equal(store2.nextRef('IN'), 'IN-0002');
});

test('rows are found by phone even after the team sorts the Contacts tab', async () => {
  const t = await setup([['Name', 'Phone'], ['Zed', '9000000001'], ['Riya', '98765 43210']]);
  const u = t.user();
  await u.text('hi');
  await t.store.flush();
  const g = t.sheets.tabs.get('Contacts');
  [g[1], g[2]] = [g[2], g[1]]; // sort
  await u.tap('Start');
  await t.store.flush();
  const rows = table(t.sheets, 'Contacts');
  assert.ok(rows.find((r) => r.Name === 'Riya').consent_at);
  assert.equal(rows.find((r) => r.Name === 'Zed').consent_at, '');
});

test('HELP -> Inbox; team reply is sent; /done hands back to the bot', async () => {
  const t = await setup();
  const u = t.user();
  await u.text('hi');
  await u.tap('Start');
  await u.text('HELP');
  await u.text('Can I visit on Sunday?');
  await t.store.flush();
  let inbox = table(t.sheets, 'Inbox');
  assert.deepEqual(inbox.map((r) => r.message), ['[Asked to talk to a person]', 'Can I visit on Sunday?']);

  const g = t.sheets.tabs.get('Inbox');
  const iReply = g[0].indexOf('reply');
  g[2][iReply] = 'Yes, Sunday 11 AM works. See you!';
  await t.bot.runInboxReplies();
  assert.equal(u.last().text, 'Yes, Sunday 11 AM works. See you!');
  await t.store.flush();
  inbox = table(t.sheets, 'Inbox');
  assert.match(inbox[1].reply_status, /^sent /);
  await t.bot.runInboxReplies(); // not sent twice
  assert.equal(t.wa.sent.filter((s) => s.spec && s.spec.text === 'Yes, Sunday 11 AM works. See you!').length, 1);

  g[1][iReply] = '/done';
  await t.bot.runInboxReplies();
  assert.equal(t.store.get(PHONE).handover, false);
});

test('team reply after 24h is not sent and says why', async () => {
  const t = await setup();
  const u = t.user();
  await u.text('hi');
  await u.tap('Start');
  await u.text('HELP');
  await t.store.flush();
  const g = t.sheets.tabs.get('Inbox');
  g[1][g[0].indexOf('reply')] = 'Hello?';
  await t.bot.runInboxReplies(new Date(Date.now() + 25 * 3600e3));
  await t.store.flush();
  assert.match(table(t.sheets, 'Inbox')[0].reply_status, /NOT SENT.*24h/);
});

test('reminder after 2 hours of silence is sent once', async () => {
  const t = await setup();
  const u = t.user();
  await u.text('hi');
  await u.tap('Start');
  await u.pick('Job');
  const later = new Date(Date.now() + 125 * 60e3);
  assert.equal(await t.bot.runNudges(later), 1);
  assert.match(u.last().text, /You're 4 steps from done/);
  assert.equal(await t.bot.runNudges(later), 0);
});

test('invites: preview, send, failure, delivery receipt, tap Start', async () => {
  const t = await setup([['Name', 'Phone'], ['Priya Sharma', '98765 43210'], ['Aman', '91234 56789'], ['No phone', '']], { failFor: ['919123456789'] });
  const p = await t.bot.inviter.preview();
  assert.equal(p.willSend, 2);
  t.bot.inviter.start();
  while (!t.bot.inviter.status().done) await new Promise((r) => setTimeout(r, 5));
  assert.equal(t.bot.inviter.status().sent, 1);
  const tpl = t.wa.sent.find((s) => s.template).template;
  assert.deepEqual(tpl.bodyParams, ['Priya']);
  assert.deepEqual(tpl.buttonPayloads, ['a:start']);

  await t.bot.processWebhook({ entry: [{ changes: [{ value: { statuses: [{ id: 'wamid.tpl1', status: 'read', recipient_id: PHONE }] } }] }] });
  await t.hook(PHONE, { type: 'button', button: { payload: 'a:start', text: 'Start' } });
  assert.ok(t.user().last().list); // menu
  await t.store.flush();
  const rows = table(t.sheets, 'Contacts');
  const priya = rows.find((r) => r.Name === 'Priya Sharma');
  assert.equal(priya.invite_status, 'read');
  assert.equal(priya.door, 'invite');
  assert.ok(priya.consent_at);
  assert.match(rows.find((r) => r.Name === 'Aman').invite_error, /131026/);
  assert.equal(t.bot.inviter.targets({}).length, 0); // nobody left to invite
  assert.equal(t.bot.inviter.targets({ retryFailed: true }).length, 1);
});

test('Contacts with many columns gets extra columns added for the bot', async () => {
  const header = ['Name', 'Phone', ...Array.from({ length: 15 }, (_, i) => `Extra ${i + 1}`)];
  const t = await setup([header, ['A', '9000000001']]);
  await t.user('919000000001').text('hi');
  await t.store.flush();
  const rows = table(t.sheets, 'Contacts');
  assert.equal(rows[0].door, 'qr');
});

test('HTTP: webhook verification, signature check, admin auth', async () => {
  const { bot } = await setup();
  const server = bot.app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=42`);
    assert.equal(await r.text(), '42');
    r = await fetch(`${base}/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1`);
    assert.equal(r.status, 403);
    const body = JSON.stringify({ entry: [] });
    r = await fetch(`${base}/webhook`, { method: 'POST', body, headers: { 'x-hub-signature-256': 'sha256=bad' } });
    assert.equal(r.status, 401);
    const sig = 'sha256=' + crypto.createHmac('sha256', 'app-secret').update(body).digest('hex');
    r = await fetch(`${base}/webhook`, { method: 'POST', body, headers: { 'x-hub-signature-256': sig } });
    assert.equal(r.status, 200);
    r = await fetch(`${base}/admin/stats`);
    assert.equal(r.status, 401);
    r = await fetch(`${base}/admin/stats`, { headers: { 'x-admin-token': 'admin-secret' } });
    assert.equal(r.status, 200);
  } finally {
    server.close();
  }
});

test('Cloud API payloads for every message kind', () => {
  const list = buildMessage(PHONE, { text: 'Pick', header: 'Find your path', footer: 'Type MENU anytime', list: { button: 'See options', sections: [{ title: 'A', rows: [{ id: 'l:MENU:IN', title: 'Internship', description: 'x' }] }, { title: 'B', rows: [{ id: 'l:MENU:JB', title: 'Job' }] }] } });
  assert.equal(list.interactive.type, 'list');
  assert.equal(list.interactive.header.text, 'Find your path');
  assert.equal(list.interactive.footer.text, 'Type MENU anytime');
  assert.equal(list.interactive.action.sections[1].title, 'B');
  const single = buildMessage(PHONE, { text: 'x', list: { button: 'Choose', sections: [{ title: '', rows: [{ id: 'a', title: 'A' }] }] } });
  assert.equal(single.interactive.action.sections[0].title, undefined);
  const btn = buildMessage(PHONE, { text: 'Hi', image: 'https://x/img.jpg', buttons: [{ id: 'a:start', title: 'Start' }] });
  assert.equal(btn.interactive.header.type, 'image');
  const cta = buildMessage(PHONE, { text: 'Events', cta: { label: 'See events', url: 'https://x' } });
  assert.equal(cta.interactive.type, 'cta_url');
  assert.equal(cta.interactive.action.parameters.display_text, 'See events');
  const loc = buildMessage(PHONE, { text: 'Share location', locreq: true });
  assert.equal(loc.interactive.type, 'location_request_message');
  const doc = buildMessage(PHONE, { doc: { url: 'https://x/b.pdf', filename: 'B.pdf' } });
  assert.equal(doc.type, 'document');
  assert.equal(buildMessage(PHONE, { text: 'plain' }).type, 'text');
});

test('event reminder: free text inside 24h window, template outside, never twice', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-07T12:00:00+05:30') }); // before "rwc", after "rev"
  try {
  const t = await setup();
  const register = async (phone) => {
    const u = t.user(phone);
    await u.text('hi');
    await u.tap('Start');
    await u.pick('Upcoming events');
    await u.pick('Writers & Creators Meet');
    await u.tap('Register me');
    if (t.store.get(phone).step !== 'CONFIRM') await u.tap('Yes'); // name confirmation
    return u;
  };
  const OTHER = '919123456789';
  const u = await register(PHONE);
  await register(OTHER);
  assert.deepEqual(t.store.get(PHONE).evRegs.map((r) => r.id), ['rwc']);

  const start = Date.parse('2026-12-08T11:00:00+05:30');
  t.store.save({ ...t.store.get(PHONE), lastInboundMs: start - 10 * 3600e3 }); // chatted recently
  t.store.save({ ...t.store.get(OTHER), lastInboundMs: start - 40 * 3600e3 }); // window closed
  const at = (h) => new Date(start - h * 3600e3);

  assert.equal(await t.bot.runEventReminders(at(25)), 0); // too early
  C.eventReminder.templateName = ''; // first: no template configured
  assert.equal(await t.bot.runEventReminders(at(2)), 1); // PHONE gets the free message; OTHER skipped
  assert.equal(u.last().text, "Hi Riya, a reminder that you're registered for:\n\n*R Writers & Content Creators Meet*\nTue 8 Dec, 11 AM\nSIRE, Ambli\n\nSee you there!");
  assert.deepEqual(u.last().buttons.map((b) => b.title), ['Back to menu', 'All done']);
  assert.equal(await t.bot.runEventReminders(at(1)), 0); // never twice
  assert.equal(t.wa.sent.some((s) => s.template), false);

  C.eventReminder.templateName = 'event_reminder';
  try {
    t.store.save({ ...t.store.get(OTHER), evRegs: [{ id: 'rwc', reminded: false }] });
    assert.equal(await t.bot.runEventReminders(at(1)), 1);
    const tpl = t.wa.sent.find((s) => s.template && s.to === OTHER).template;
    assert.equal(tpl.name, 'event_reminder');
    assert.deepEqual(tpl.bodyParams, ['Riya', 'R Writers & Content Creators Meet', 'Tue 8 Dec, 11 AM', 'SIRE, Ambli']);
  } finally { C.eventReminder.templateName = 'genre_event_reminder'; }
  } finally { mock.timers.reset(); }
});

test('event list hides events that have started', async () => {
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-08T11:00:00+05:30') });
  try {
    const t = await setup();
    const u = t.user();
    await u.text('hi');
    await u.tap('Start');
    await u.pick('Upcoming events');
    const titles = u.last().list.sections.flatMap((s) => s.rows).map((r) => r.title);
    assert.deepEqual(titles, ['Land Markets Masterclass', 'GEN-RE', 'Tell me about new events']);
  } finally { mock.timers.reset(); }
});
