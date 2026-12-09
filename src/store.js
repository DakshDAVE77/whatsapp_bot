// Google Sheets storage.
//
//   Contacts   one row per person: your columns (name, phone, ...) + the bot's columns
//   Requests   one row per submitted request (IN-0001 ...). Your team edits status / assigned_to / notes;
//              the bot reads status back for STATUS and "Welcome back".
//   Responses  append-only log of every answer
//   Inbox      messages for a person (HELP / Talk to a person). Type in "reply" and the bot sends it.
//
// All writes go out in ONE Sheets request per flush, and rows are matched by phone / id at flush
// time, so sorting and filtering the sheet is safe. The bot never overwrites your own columns
// (except filling an empty name cell).

const { normalizePhone, colLetter } = require('./util');
const { blankState } = require('./engine');

const TABS = { contacts: 'Contacts', requests: 'Requests', responses: 'Responses', inbox: 'Inbox' };

const CONTACT_COLS = [
  'wa_name', 'door', 'consent_at', 'under18', 'updates_off', 'events_optin', 'handover',
  'current_path', 'current_step', 'request_refs', 'first_seen', 'last_seen',
  'invited_at', 'invite_status', 'invite_error', 'invite_message_id', 'state_json',
];
const HEADERS = {
  Requests: ['ref', 'created_at', 'phone', 'name', 'type', 'team', 'summary', 'details', 'document', 'location', 'status', 'assigned_to', 'notes', 'path', 'answers_json'],
  Responses: ['timestamp', 'phone', 'name', 'path', 'step', 'question', 'answer', 'input_type', 'link'],
  Inbox: ['id', 'timestamp', 'phone', 'name', 'message', 'link', 'reply', 'reply_status'],
};
const PHONE_HEADERS = ['phone', 'phone number', 'phone no', 'mobile', 'mobile number', 'whatsapp', 'whatsapp number', 'contact', 'contact number'];
const NAME_HEADERS = ['name', 'full name', 'attendee name', 'first name'];

const lc = (s) => String(s ?? '').trim().toLowerCase();
const findCol = (headers, names) => {
  const h = headers.map(lc);
  for (const n of names) { const i = h.indexOf(n); if (i >= 0) return i; }
  return -1;
};
const q = (tab, range = '') => (range ? `'${tab}'!${range}` : `'${tab}'`);
const cell = (v) => ({ userEnteredValue: { stringValue: String(v ?? '') } });
const yes = (b) => (b ? 'yes' : '');

class Store {
  constructor({ sheets, spreadsheetId, content, log = console, flushIntervalMs = 3000 }) {
    this.sheets = sheets;
    this.id = spreadsheetId;
    this.C = content;
    this.log = log;
    this.flushIntervalMs = flushIntervalMs;
    this.sheetIds = {};
    this.colCounts = {};
    this.sessions = new Map();
    this.inviteIndex = new Map();
    this.requestsByPhone = new Map();
    this.counters = new Map();
    this.dirty = new Set();
    this.pending = { Requests: [], Responses: [], Inbox: [] };
    this.inboxStatus = new Map(); // inbox id -> reply_status text
    this.inboxInFlight = new Set();
    this._lock = Promise.resolve();
    this._timer = null;
  }

  _exclusive(fn) {
    const run = this._lock.then(fn, fn);
    this._lock = run.catch(() => {});
    return run;
  }

  async _meta() {
    const r = await this.sheets.spreadsheets.get({ spreadsheetId: this.id, fields: 'sheets.properties' });
    for (const s of r.data.sheets || []) {
      this.sheetIds[s.properties.title] = s.properties.sheetId;
      this.colCounts[s.properties.title] = s.properties.gridProperties?.columnCount ?? 26;
    }
  }

  async _batch(requests) {
    if (!requests.length) return;
    await this.sheets.spreadsheets.batchUpdate({ spreadsheetId: this.id, requestBody: { requests } });
  }

  async _ensureColumns(tab, needed) {
    const have = this.colCounts[tab] ?? 26;
    if (needed > have) {
      await this._batch([{ appendDimension: { sheetId: this.sheetIds[tab], dimension: 'COLUMNS', length: needed - have } }]);
      this.colCounts[tab] = needed;
    }
  }

  async _get(ranges) {
    const r = await this.sheets.spreadsheets.values.batchGet({ spreadsheetId: this.id, ranges });
    return (r.data.valueRanges || []).map((v) => v.values || []);
  }

  // ---------------- setup ----------------

  async init() {
    await this._meta();
    const missing = Object.values(TABS).filter((t) => this.sheetIds[t] === undefined);
    if (missing.length) {
      await this._batch(missing.map((title) => ({ addSheet: { properties: { title } } })));
      await this._meta();
    }
    for (const [tab, headers] of Object.entries(HEADERS)) {
      const [vals] = await this._get([q(tab, '1:1')]);
      if (!vals.length || !vals[0].length) {
        await this._ensureColumns(tab, headers.length);
        await this.sheets.spreadsheets.values.update({
          spreadsheetId: this.id, range: `'${tab}'!A1`, valueInputOption: 'RAW', requestBody: { values: [headers] },
        });
      }
    }
    return this.load();
  }

  /** Contacts header -> column indexes; adds missing bot columns. */
  async _contactsLayout(values) {
    let headers = [...(values[0] || [])];
    let phoneIdx = findCol(headers, [lc(process.env.PHONE_HEADER || 'phone'), ...PHONE_HEADERS]);
    let nameIdx = findCol(headers, NAME_HEADERS);
    let changed = false;
    if (phoneIdx < 0) {
      if (values.length > 1) throw new Error(`Contacts tab has no phone column. Headers: ${headers.join(', ')}`);
      if (nameIdx < 0) { nameIdx = headers.length; headers.push('name'); }
      phoneIdx = headers.length; headers.push('phone');
      changed = true;
    }
    const col = {};
    for (const c of CONTACT_COLS) {
      let i = headers.map(lc).indexOf(c);
      if (i < 0) { i = headers.length; headers.push(c); changed = true; }
      col[c] = i;
    }
    if (changed) {
      await this._ensureColumns(TABS.contacts, headers.length);
      await this.sheets.spreadsheets.values.update({
        spreadsheetId: this.id, range: `'${TABS.contacts}'!A1`, valueInputOption: 'RAW', requestBody: { values: [headers] },
      });
    }
    return { headers, phoneIdx, nameIdx, col };
  }

  _rowToSession(row, L, phone) {
    const get = (c) => String(row[L.col[c]] ?? '');
    const sheetName = L.nameIdx >= 0 ? String(row[L.nameIdx] ?? '').trim() : '';
    let S = blankState(phone);
    const json = get('state_json');
    if (json) { try { S = { ...S, ...JSON.parse(json) }; } catch { /* keep blank */ } }
    S.phone = phone;
    if (!S.name && sheetName) { S.name = sheetName.split(/\s+/)[0]; S.fullName = sheetName; }
    S.inviteStatus = get('invite_status');
    S.inviteError = get('invite_error');
    S.inviteMessageId = get('invite_message_id');
    S.invitedAt = get('invited_at');
    // Your team can change these in the sheet.
    if (get('handover') === '' && S.handover) S.handover = false;
    if (lc(get('under18')) === '' && S.under18) S.under18 = false;
    return S;
  }

  _sessionCells(S) {
    const refs = (this.requestsByPhone.get(S.phone) || []).map((r) => r.ref).join(', ');
    const { inviteStatus, inviteError, inviteMessageId, invitedAt, ...state } = S;
    return {
      wa_name: S.profile || '', door: S.door || '', consent_at: S.consentAt || '', under18: yes(S.under18),
      updates_off: yes(S.stopped), events_optin: yes(S.eventsOptin), handover: yes(S.handover),
      current_path: S.path ? this.C.PATH_LABELS[S.path] || S.path : '', current_step: S.step || '',
      request_refs: refs, first_seen: S.firstSeen || '', last_seen: S.lastSeen || '',
      invited_at: invitedAt || '', invite_status: inviteStatus || '', invite_error: inviteError || '',
      invite_message_id: inviteMessageId || '', state_json: JSON.stringify(state),
    };
  }

  _loadRequests(values) {
    const [h = [], ...rows] = values;
    const ix = (n) => h.map(lc).indexOf(n);
    const [iRef, iPhone, iPath, iType, iStatus, iTeam] = ['ref', 'phone', 'path', 'type', 'status', 'team'].map(ix);
    const byPhone = new Map();
    for (const r of rows) {
      const ref = String(r[iRef] ?? '').trim();
      if (!ref) continue;
      const m = /^([A-Z]+)-(\d+)$/.exec(ref);
      if (m) this.counters.set(m[1], Math.max(this.counters.get(m[1]) || 0, Number(m[2])));
      const phone = normalizePhone(r[iPhone], this.C.defaultCountryCode);
      if (!phone) continue;
      const path = String(r[iPath] ?? '') || (m ? m[1] : '');
      const what = [r[iType], path === 'IN' || path === 'JB' ? r[iTeam] : ''].filter(Boolean).join(', ');
      if (!byPhone.has(phone)) byPhone.set(phone, []);
      byPhone.get(phone).push({ ref, path, what, status: String(r[iStatus] ?? '').trim() || 'New' });
    }
    // Keep requests made since the last write but not yet in the sheet.
    for (const p of this.pending.Requests) {
      if (!byPhone.has(p.phone)) byPhone.set(p.phone, []);
      if (!byPhone.get(p.phone).some((x) => x.ref === p.ref)) byPhone.get(p.phone).push({ ref: p.ref, path: p.path, what: p.what, status: 'New' });
    }
    this.requestsByPhone = byPhone;
  }

  /** (Re)load contacts and requests. People with unsaved changes keep their in-memory state. */
  async load() {
    return this._exclusive(async () => {
      const [contacts, requests] = await this._get([q(TABS.contacts), q(TABS.requests)]);
      const L = await this._contactsLayout(contacts);
      const seen = new Set();
      for (let r = 1; r < contacts.length; r++) {
        const phone = normalizePhone(contacts[r][L.phoneIdx], this.C.defaultCountryCode);
        if (!phone || seen.has(phone)) continue;
        seen.add(phone);
        if (this.dirty.has(phone)) continue;
        const S = this._rowToSession(contacts[r], L, phone);
        this.sessions.set(phone, S);
        if (S.inviteMessageId) this.inviteIndex.set(S.inviteMessageId, phone);
      }
      this._loadRequests(requests);
      return this.sessions.size;
    });
  }

  // ---------------- in-memory API ----------------

  get(phone) { return this.sessions.get(phone); }
  all() { return [...this.sessions.values()]; }
  getOrCreate(phone) {
    if (!this.sessions.has(phone)) this.sessions.set(phone, blankState(phone));
    return this.sessions.get(phone);
  }
  save(S) {
    this.sessions.set(S.phone, S);
    if (S.inviteMessageId) this.inviteIndex.set(S.inviteMessageId, S.phone);
    this.dirty.add(S.phone);
    this._schedule();
  }
  phoneForInvite(id) { return this.inviteIndex.get(id); }

  /** Every submitted form (Requests tab), answers parsed, newest first. */
  async submissions() {
    await this.flush();
    const [[h = [], ...rows]] = await this._get([q(TABS.requests)]);
    return rows.map((r) => {
      const o = Object.fromEntries(h.map((k, i) => [k, r[i] ?? '']));
      try { o.answers = JSON.parse(o.answers_json || '{}'); } catch { o.answers = {}; }
      delete o.answers_json;
      return o;
    }).reverse();
  }
  requestsFor(phone) { return this.requestsByPhone.get(phone) || []; }

  nextRef(prefix) {
    const n = Math.max((this.counters.get(prefix) || 0) + 1, this.C.refStart || 1);
    this.counters.set(prefix, n);
    return `${prefix}-${String(n).padStart(4, '0')}`;
  }

  /** Apply the engine's effects (requests, answer log, inbox). */
  record(effects) {
    for (const e of effects) {
      if (e.type === 'request') {
        this.pending.Requests.push({
          ref: e.ref, created_at: e.timestamp, phone: e.phone, name: e.name, type: e.pathLabel, team: e.team,
          summary: e.primary, details: e.details, document: e.documentLink, location: e.location,
          status: 'New', path: e.path, answers_json: JSON.stringify(e.answers), what: e.pathLabel,
        });
        if (!this.requestsByPhone.has(e.phone)) this.requestsByPhone.set(e.phone, []);
        this.requestsByPhone.get(e.phone).push({
          ref: e.ref, path: e.path, status: 'New',
          what: e.pathLabel + (e.path === 'IN' || e.path === 'JB' ? `, ${e.team}` : ''),
        });
        this.dirty.add(e.phone); // refresh request_refs column
      } else if (e.type === 'response') {
        this.pending.Responses.push({
          timestamp: e.timestamp, phone: e.phone, name: e.name, path: e.path, step: e.step,
          question: e.question, answer: e.answer, input_type: e.inputType, link: e.link,
        });
      } else if (e.type === 'inbox') {
        this.pending.Inbox.push({
          id: `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
          timestamp: e.timestamp, phone: e.phone, name: e.name, message: e.text, link: e.link || '',
          reply: '', reply_status: '',
        });
      }
    }
    if (effects.length) this._schedule();
  }

  // ---------------- polling (team edits) ----------------

  /** Re-read Requests (status changes) and Inbox (team replies). Returns replies to send. */
  async poll() {
    return this._exclusive(async () => {
      const [requests, inbox] = await this._get([q(TABS.requests), q(TABS.inbox)]);
      this._loadRequests(requests);
      const [h = [], ...rows] = inbox;
      const ix = (n) => h.map(lc).indexOf(n);
      const [iId, iPhone, iReply, iStatus] = ['id', 'phone', 'reply', 'reply_status'].map(ix);
      const out = [];
      for (const r of rows) {
        const id = String(r[iId] ?? '');
        const reply = String(r[iReply] ?? '').trim();
        if (!id || !reply || String(r[iStatus] ?? '').trim() || this.inboxInFlight.has(id) || this.inboxStatus.has(id)) continue;
        const phone = normalizePhone(r[iPhone], this.C.defaultCountryCode);
        if (!phone) continue;
        this.inboxInFlight.add(id);
        out.push({ id, phone, reply });
      }
      return out;
    });
  }

  markInbox(id, status) {
    this.inboxInFlight.delete(id);
    this.inboxStatus.set(id, status);
    this._schedule();
  }

  // ---------------- writing ----------------

  _schedule() {
    if (this._timer) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.flush().catch((e) => this.log.error?.(`flush failed: ${e.message}`));
    }, this.flushIntervalMs);
    this._timer.unref?.();
  }

  async flush() {
    return this._exclusive(async () => {
      const hasAppends = Object.values(this.pending).some((a) => a.length);
      if (!this.dirty.size && !hasAppends && !this.inboxStatus.size) return;

      const phones = [...this.dirty];
      const pending = this.pending;
      const inboxStatus = this.inboxStatus;
      this.dirty = new Set();
      this.pending = { Requests: [], Responses: [], Inbox: [] };
      this.inboxStatus = new Map();

      try {
        // Full Contacts (to find rows by phone); only header rows of the log tabs.
        const ranges = [q(TABS.contacts), q(TABS.requests, '1:1'), q(TABS.responses, '1:1'), q(TABS.inbox, inboxStatus.size ? '' : '1:1')];
        const [contacts, reqVals, respVals, inboxVals] = await this._get(ranges);
        const L = await this._contactsLayout(contacts);
        const requests = [];
        const sid = this.sheetIds;

        // Contacts: update existing rows (bot columns only), append new people.
        const rowOf = new Map();
        for (let r = 1; r < contacts.length; r++) {
          const p = normalizePhone(contacts[r][L.phoneIdx], this.C.defaultCountryCode);
          if (p && !rowOf.has(p)) rowOf.set(p, r);
        }
        const botIdx = CONTACT_COLS.map((c) => L.col[c]).sort((a, b) => a - b);
        const newRows = [];
        for (const phone of phones) {
          const S = this.sessions.get(phone);
          if (!S) continue;
          const cells = this._sessionCells(S);
          const byIdx = new Map(CONTACT_COLS.map((c) => [L.col[c], cells[c]]));
          const r = rowOf.get(phone);
          if (r === undefined) {
            const width = Math.max(...botIdx, L.phoneIdx, L.nameIdx) + 1;
            const vals = Array.from({ length: width }, () => ({}));
            vals[L.phoneIdx] = cell(phone);
            if (L.nameIdx >= 0) vals[L.nameIdx] = cell(S.fullName || S.name || S.profile || '');
            for (const [i, v] of byIdx) vals[i] = cell(v);
            newRows.push({ values: vals });
            continue;
          }
          // contiguous runs of bot columns
          let start = null; let run = [];
          const flushRun = () => {
            if (run.length) requests.push({ updateCells: { start: { sheetId: sid.Contacts, rowIndex: r, columnIndex: start }, rows: [{ values: run }], fields: 'userEnteredValue' } });
            start = null; run = [];
          };
          for (const i of botIdx) {
            if (start !== null && i !== start + run.length) flushRun();
            if (start === null) start = i;
            run.push(cell(byIdx.get(i)));
          }
          flushRun();
          const nameCell = L.nameIdx >= 0 ? String(contacts[r][L.nameIdx] ?? '').trim() : 'x';
          if (!nameCell && (S.fullName || S.name)) {
            requests.push({ updateCells: { start: { sheetId: sid.Contacts, rowIndex: r, columnIndex: L.nameIdx }, rows: [{ values: [cell(S.fullName || S.name)] }], fields: 'userEnteredValue' } });
          }
        }
        if (newRows.length) requests.push({ appendCells: { sheetId: sid.Contacts, rows: newRows, fields: 'userEnteredValue' } });

        // Appends to the log tabs, matching their current header order.
        const appendTo = (tab, vals, items) => {
          if (!items.length) return;
          const header = (vals[0] && vals[0].length ? vals[0] : HEADERS[tab]).map(lc);
          requests.push({
            appendCells: {
              sheetId: sid[tab],
              rows: items.map((it) => ({ values: header.map((hname) => cell(it[hname] ?? '')) })),
              fields: 'userEnteredValue',
            },
          });
        };
        appendTo('Requests', reqVals, pending.Requests);
        appendTo('Responses', respVals, pending.Responses);
        appendTo('Inbox', inboxVals, pending.Inbox);

        // Inbox reply statuses.
        if (inboxStatus.size) {
          const h = (inboxVals[0] || []).map(lc);
          const iId = h.indexOf('id'); const iSt = h.indexOf('reply_status');
          for (let r = 1; r < inboxVals.length; r++) {
            const id = String(inboxVals[r][iId] ?? '');
            if (inboxStatus.has(id)) {
              requests.push({ updateCells: { start: { sheetId: sid.Inbox, rowIndex: r, columnIndex: iSt }, rows: [{ values: [cell(inboxStatus.get(id))] }], fields: 'userEnteredValue' } });
            }
          }
        }

        await this._batch(requests);
      } catch (e) {
        for (const p of phones) this.dirty.add(p);
        for (const k of Object.keys(pending)) this.pending[k] = pending[k].concat(this.pending[k]);
        for (const [k, v] of inboxStatus) if (!this.inboxStatus.has(k)) this.inboxStatus.set(k, v);
        this._schedule();
        throw e;
      }
    });
  }

  async close() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    await this.flush();
  }
}

module.exports = { Store, TABS, CONTACT_COLS, HEADERS, colLetter };
