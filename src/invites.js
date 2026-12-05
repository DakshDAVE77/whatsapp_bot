// Sends the paid welcome template to people on the Contacts tab who haven't talked to the bot yet.

const { formatTs, normalizePhone, cleanTemplateParam } = require('./util');

const RANK = { sent: 1, delivered: 2, read: 3 };

function createInviter({ store, wa, content: C, log = console }) {
  let job = null;

  const eligible = (S) => !S.inviteStatus && !S.consentAt && !S.stopped && !S.under18;

  function targets({ limit, retryFailed = false, phones } = {}) {
    let list;
    if (phones && phones.length) {
      list = [...new Set(phones.map((p) => normalizePhone(p, C.defaultCountryCode)).filter(Boolean))]
        .map((p) => store.getOrCreate(p))
        .filter((S) => !S.stopped);
    } else {
      list = store.all().filter((S) => eligible(S) || (retryFailed && S.inviteStatus === 'failed' && !S.consentAt && !S.stopped));
    }
    return limit > 0 ? list.slice(0, limit) : list;
  }

  async function preview(opts = {}) {
    await store.load();
    const list = targets(opts);
    const all = store.all();
    return {
      template: C.invite.templateName,
      willSend: list.length,
      contacts: all.length,
      alreadyChatting: all.filter((S) => S.consentAt).length,
      invited: all.filter((S) => S.inviteStatus && S.inviteStatus !== 'failed').length,
      failed: all.filter((S) => S.inviteStatus === 'failed').length,
      sample: list.slice(0, 10).map((S) => ({ name: S.fullName || S.name, phone: S.phone })),
    };
  }

  async function sendOne(target) {
    let messageId;
    let error;
    try {
      messageId = await wa.sendTemplate(target.phone, {
        name: C.invite.templateName,
        languageCode: C.invite.languageCode,
        headerImage: C.invite.headerImage || undefined,
        bodyParams: [cleanTemplateParam(target.name, 'there')],
        buttonPayloads: [C.invite.startPayload, C.invite.under18Payload],
      });
    } catch (e) {
      error = e;
    }
    // Re-read the live state: they may have replied while we waited.
    const S = { ...store.getOrCreate(target.phone) };
    if (messageId) {
      S.invitedAt = formatTs(new Date(), C.timeZone);
      S.inviteMessageId = messageId;
      S.inviteStatus = 'sent';
      S.inviteError = '';
    } else {
      S.inviteStatus = 'failed';
      S.inviteError = `${error.code ?? ''}: ${error.message}`.slice(0, 300);
    }
    store.save(S);
    return { ok: !!messageId, error };
  }

  function start(opts = {}) {
    if (job && !job.done) throw new Error('An invite job is already running');
    const list = targets(opts);
    const current = { startedAt: new Date().toISOString(), total: list.length, sent: 0, failed: 0, errors: [], done: false };
    job = current;
    (async () => {
      let i = 0;
      const worker = async () => {
        while (i < list.length) {
          const t = list[i++];
          const r = await sendOne(t);
          if (r.ok) current.sent++;
          else {
            current.failed++;
            if (current.errors.length < 50) current.errors.push({ phone: t.phone, error: `${r.error.code}: ${r.error.message}` });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(5, list.length) }, worker));
      await store.flush().catch((e) => log.error?.(`flush after invites: ${e.message}`));
      current.done = true;
      current.finishedAt = new Date().toISOString();
      log.info?.(`Invites done: ${current.sent} sent, ${current.failed} failed`);
    })().catch((e) => { current.done = true; current.crashed = e.message; log.error?.(e.stack); });
    return { ...current };
  }

  /** Delivery receipts (sent / delivered / read / failed) for invites. */
  function onStatus(st) {
    const phone = store.phoneForInvite(st.id);
    if (!phone) {
      if (st.status === 'failed') log.warn?.(`Message to ${st.recipient_id} failed: ${JSON.stringify(st.errors)}`);
      return;
    }
    const S = { ...store.get(phone) };
    if (st.status === 'failed') {
      const e = st.errors?.[0] || {};
      S.inviteStatus = 'failed';
      S.inviteError = `${e.code ?? ''}: ${e.title || e.message || ''} ${e.error_data?.details || ''}`.trim().slice(0, 300);
    } else if ((RANK[st.status] || 0) > (RANK[S.inviteStatus] || 0)) {
      S.inviteStatus = st.status;
    } else return;
    store.save(S);
  }

  return { preview, start, status: () => (job ? { ...job } : null), onStatus, targets };
}

module.exports = { createInviter };
