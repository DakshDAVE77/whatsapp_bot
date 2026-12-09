// HTTP server: WhatsApp webhook, background jobs (reminders, team replies) and admin endpoints.

const crypto = require('node:crypto');
const express = require('express');
const { createEngine, validateContent } = require('./engine');
const { createInviter } = require('./invites');
const { formatTs, cleanTemplateParam } = require('./util');

const IGNORED = new Set(['reaction', 'system', 'ephemeral', 'request_welcome', 'errors', 'unsupported']);
const WINDOW_MS = 24 * 3600e3;

/** Convert a Cloud API webhook message into the engine's input shape (media not yet saved). */
function toInput(m, profileName) {
  const base = { profileName: profileName || '' };
  switch (m.type) {
    case 'text': return { ...base, kind: 'text', value: m.text?.body || '' };
    case 'button': return { ...base, kind: 'button', id: m.button?.payload || '' };
    case 'interactive': {
      const r = m.interactive?.button_reply || m.interactive?.list_reply || {};
      return { ...base, kind: m.interactive?.list_reply ? 'list' : 'button', id: r.id || '' };
    }
    case 'document': return { ...base, kind: 'doc', value: m.document?.filename || 'document', mediaId: m.document?.id, mime: m.document?.mime_type };
    case 'image': return { ...base, kind: 'image', mediaId: m.image?.id, mime: m.image?.mime_type };
    case 'location': {
      const l = m.location || {};
      const label = [l.name, l.address].filter(Boolean).join(', ') || `${l.latitude}, ${l.longitude}`;
      return { ...base, kind: 'location', label, link: `https://maps.google.com/?q=${l.latitude},${l.longitude}` };
    }
    default: return { ...base, kind: m.type || 'other' };
  }
}

function createApp({ store, wa, content: C, env, files = null, log = console }) {
  validateContent(C);
  const engine = createEngine(C, { nextRef: (p) => store.nextRef(p), requestsFor: (ph) => store.requestsFor(ph) });
  const inviter = createInviter({ store, wa, content: C, log });
  const seen = new Set();
  const seenOrder = [];
  const queues = new Map();

  const firstTime = (id) => {
    if (!id || seen.has(id)) return !id;
    seen.add(id); seenOrder.push(id);
    if (seenOrder.length > 20000) seen.delete(seenOrder.shift());
    return true;
  };
  const enqueue = (phone, fn) => {
    const next = (queues.get(phone) || Promise.resolve()).then(fn).catch((e) => log.error?.(`[${phone}] ${e.stack || e.message}`));
    queues.set(phone, next);
    next.then(() => { if (queues.get(phone) === next) queues.delete(phone); });
    return next;
  };

  async function sendAll(phone, out) {
    for (const spec of out) {
      try { await wa.send(phone, spec); } catch (e) { log.error?.(`[${phone}] send failed (${e.code}): ${e.message}`); }
    }
  }

  /** Save a CV / profile / image somewhere the team can open it. */
  async function saveMedia(phone, input) {
    if (!input.mediaId) return '';
    if (!files) return `whatsapp-media:${input.mediaId}`;
    try {
      const { buffer, mimeType } = await wa.downloadMedia(input.mediaId);
      const ext = input.kind === 'image' ? '.jpg' : '';
      const name = `${formatTs(new Date(), C.timeZone).slice(0, 10)} ${phone} ${input.value || 'image'}${ext}`;
      return await files.save(buffer, name, mimeType || input.mime);
    } catch (e) {
      log.error?.(`[${phone}] saving media failed: ${e.message}`);
      return `whatsapp-media:${input.mediaId} (save failed)`;
    }
  }

  async function handleMessage(m, profileName) {
    if (IGNORED.has(m.type)) return;
    const phone = m.from;
    const input = toInput(m, profileName);
    if (input.kind === 'doc' || input.kind === 'image') input.link = await saveMedia(phone, input);
    const S = store.getOrCreate(phone);
    const r = engine.handle(S, input, new Date());
    store.save(r.S);
    store.record(r.effects);
    wa.markRead(m.id);
    await sendAll(phone, r.out);
  }

  function processWebhook(body) {
    const jobs = [];
    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const v = change.value || {};
        const names = new Map((v.contacts || []).map((c) => [c.wa_id, c.profile?.name || '']));
        for (const m of v.messages || []) {
          if (!firstTime(m.id)) continue;
          jobs.push(enqueue(m.from, () => handleMessage(m, names.get(m.from))));
        }
        for (const st of v.statuses || []) inviter.onStatus(st);
      }
    }
    return Promise.all(jobs);
  }

  // ---------- background jobs ----------

  /** "You're 2 steps from done" reminders. */
  async function runNudges(now = new Date()) {
    let sent = 0;
    for (const S of store.all()) {
      const n = engine.nudge(S, now);
      if (!n) continue;
      await enqueue(S.phone, async () => {
        const fresh = engine.nudge(store.get(S.phone), now); // re-check inside the queue
        if (!fresh) return;
        store.save(fresh.S);
        await sendAll(S.phone, fresh.out);
        sent++;
      });
    }
    return sent;
  }

  /** "We'll remind you a day before": reminders for registered events. */
  async function runEventReminders(now = new Date()) {
    let sent = 0;
    for (const S of store.all()) {
      if (!engine.eventReminders(S, now)) continue;
      await enqueue(S.phone, async () => {
        const r = engine.eventReminders(store.get(S.phone), now); // re-check inside the queue
        if (!r) return;
        const tpl = C.eventReminder?.templateName;
        if (!r.inWindow && !tpl) {
          log.warn?.(`[${S.phone}] event reminder skipped: outside 24h window and no eventReminder.templateName`);
        } else {
          for (let k = 0; k < r.due.length; k++) {
            const ev = r.due[k];
            try {
              if (r.inWindow) await wa.send(S.phone, r.out[k]);
              else {
                await wa.sendTemplate(S.phone, {
                  name: tpl, languageCode: C.eventReminder.languageCode || 'en',
                  bodyParams: [r.name, ev.full, `${ev.date}, ${ev.time}`, ev.venue].map((v) => cleanTemplateParam(v, '-')),
                });
              }
              sent++;
            } catch (e) { log.error?.(`[${S.phone}] event reminder failed (${e.code}): ${e.message}`); }
          }
        }
        store.save(r.S); // mark reminded either way, so a failure doesn't resend every minute
      });
    }
    return sent;
  }

  /** Send replies your team typed in the Inbox tab. "/done" hands the chat back to the bot. */
  async function runInboxReplies(now = new Date()) {
    const replies = await store.poll();
    for (const { id, phone, reply } of replies) {
      await enqueue(phone, async () => {
        const S = store.get(phone);
        const ts = formatTs(now, C.timeZone);
        if (!S) return store.markInbox(id, `not sent ${ts}: unknown number`);
        if (/^\/done$/i.test(reply)) {
          store.save({ ...S, handover: false });
          if (now - S.lastInboundMs < WINDOW_MS) await sendAll(phone, [{ text: 'Thanks for chatting with us! Type MENU anytime to see options.' }]);
          return store.markInbox(id, `closed ${ts}`);
        }
        if (now - S.lastInboundMs > WINDOW_MS - 60e3) {
          return store.markInbox(id, `NOT SENT ${ts}: more than 24h since their last message. Call them, or wait for them to message again.`);
        }
        try {
          await wa.send(phone, { text: reply });
          store.markInbox(id, `sent ${ts}`);
        } catch (e) {
          store.markInbox(id, `FAILED ${ts}: ${e.message}`.slice(0, 200));
        }
      });
    }
    return replies.length;
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      await runInboxReplies();
      await runNudges();
      await runEventReminders();
    } catch (e) {
      log.error?.(`background tick: ${e.message}`);
    } finally {
      ticking = false;
    }
  }

  // ---------- HTTP ----------
  const app = express();
  app.disable('x-powered-by');
  app.get('/', (req, res) => res.send('WhatsApp bot is running'));
  app.get('/health', (req, res) => res.json({ ok: true, contacts: store.all().length }));

  app.get('/webhook', (req, res) => {
    const q = req.query;
    if (q['hub.mode'] === 'subscribe' && q['hub.verify_token'] === env.VERIFY_TOKEN) return res.type('text/plain').send(String(q['hub.challenge']));
    res.sendStatus(403);
  });

  app.post('/webhook', express.raw({ type: '*/*', limit: '5mb' }), (req, res) => {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    if (env.APP_SECRET) {
      const sig = req.get('x-hub-signature-256') || '';
      const expected = 'sha256=' + crypto.createHmac('sha256', env.APP_SECRET).update(raw).digest('hex');
      if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
        log.warn?.('Rejected webhook with a bad signature');
        return res.sendStatus(401);
      }
    }
    let body;
    try { body = JSON.parse(raw.toString('utf8') || '{}'); } catch { return res.sendStatus(400); }
    res.sendStatus(200);
    processWebhook(body).catch((e) => log.error?.(`webhook: ${e.stack}`));
  });

  const admin = express.Router();
  admin.use(express.json());
  admin.use((req, res, next) => {
    const token = req.get('x-admin-token') || '';
    if (!env.ADMIN_TOKEN || token.length !== env.ADMIN_TOKEN.length || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(env.ADMIN_TOKEN))) return res.sendStatus(401);
    next();
  });
  const opts = (s) => ({
    limit: Number(s.limit) || 0,
    retryFailed: s.retryFailed === true || s.retryFailed === 'true',
    phones: Array.isArray(s.phones) ? s.phones : s.phones ? String(s.phones).split(',') : undefined,
  });
  const wrap = (fn) => async (req, res, next) => { try { await fn(req, res); } catch (e) { next(e); } };
  admin.get('/invites/preview', wrap(async (req, res) => res.json(await inviter.preview(opts(req.query)))));
  admin.post('/invites/send', wrap(async (req, res) => { await store.load(); res.json(inviter.start(opts(req.body || {}))); }));
  admin.get('/invites/status', (req, res) => res.json(inviter.status() || { message: 'no invite job yet' }));
  admin.get('/stats', (req, res) => {
    const all = store.all();
    const count = (f) => all.reduce((a, S) => { const k = f(S) || '(none)'; a[k] = (a[k] || 0) + 1; return a; }, {});
    res.json({
      contacts: all.length,
      chatting: all.filter((S) => S.consentAt).length,
      under18: all.filter((S) => S.under18).length,
      updatesOff: all.filter((S) => S.stopped).length,
      waitingForAPerson: all.filter((S) => S.handover).map((S) => ({ name: S.fullName || S.name || S.profile, phone: S.phone })),
      currentPath: count((S) => (S.path && S.step !== 'CONFIRM' ? C.PATH_LABELS[S.path] : '')),
      invites: count((S) => S.inviteStatus),
    });
  });
  admin.get('/responses', wrap(async (req, res) => {
    let rows = await store.submissions();
    if (req.query.path) rows = rows.filter((r) => r.path === req.query.path);
    res.json({ count: rows.length, responses: rows });
  }));
  admin.post('/reload', wrap(async (req, res) => { await store.flush(); res.json({ contacts: await store.load() }); }));
  admin.post('/tick', wrap(async (req, res) => { await tick(); res.json({ ok: true }); }));
  // Download a file someone sent, when no Drive folder is configured (works while Meta still has it).
  admin.get('/media/:id', wrap(async (req, res) => {
    const { buffer, mimeType } = await wa.downloadMedia(req.params.id);
    res.type(mimeType).send(buffer);
  }));
  app.use('/admin', admin);
  app.use((err, req, res, next) => { log.error?.(err.stack || err.message); res.status(500).json({ error: err.message }); });

  return { app, processWebhook, inviter, engine, tick, runNudges, runInboxReplies, runEventReminders };
}

async function main() {
  try { process.loadEnvFile(); } catch { /* use real env vars */ }
  const env = process.env;
  const missing = ['WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'VERIFY_TOKEN', 'SHEET_ID', 'ADMIN_TOKEN'].filter((k) => !env[k]);
  if (missing.length) { console.error(`Missing environment variables: ${missing.join(', ')}`); process.exit(1); }
  if (!env.APP_SECRET) console.warn('APP_SECRET not set: webhook signatures will NOT be checked');

  const C = require('./content');
  const { createWhatsApp } = require('./whatsapp');
  const { Store } = require('./store');
  const { getAuth, getSheetsClient, createDriveFiles } = require('./google');

  const auth = getAuth();
  const store = new Store({ sheets: getSheetsClient(auth), spreadsheetId: env.SHEET_ID, content: C });
  console.log(`Loaded ${await store.init()} contacts from the sheet`);
  const files = env.DRIVE_FOLDER_ID ? createDriveFiles(env.DRIVE_FOLDER_ID, auth) : null;
  if (!files) console.warn('DRIVE_FOLDER_ID not set: CVs are kept as WhatsApp media ids only (download via /admin/media/<id>)');

  const wa = createWhatsApp({ token: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, apiVersion: env.GRAPH_API_VERSION || 'v23.0' });
  const { app, tick } = createApp({ store, wa, content: C, env, files });
  const server = app.listen(Number(env.PORT) || 3000, () => console.log(`Listening on port ${Number(env.PORT) || 3000}`));
  const timer = setInterval(tick, 60e3);

  const shutdown = async (sig) => {
    console.log(`${sig}: saving pending changes...`);
    clearInterval(timer);
    server.close();
    try { await store.close(); } catch (e) { console.error(`final save failed: ${e.message}`); }
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

if (require.main === module) main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });

module.exports = { createApp, toInput };
