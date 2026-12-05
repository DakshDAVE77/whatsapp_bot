// Thin client for the WhatsApp Cloud API (Graph API).

class WhatsAppError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

const cut = (s, n) => [...String(s ?? '')].slice(0, n).join('');

/** Turn the engine's message spec into a Cloud API request body. */
function buildMessage(to, spec) {
  const base = { messaging_product: 'whatsapp', recipient_type: 'individual', to };

  if (spec.doc) {
    return { ...base, type: 'document', document: { link: spec.doc.url, filename: spec.doc.filename, ...(spec.text ? { caption: spec.text } : {}) } };
  }

  const footer = spec.footer ? { footer: { text: cut(spec.footer, 60) } } : {};
  const textHeader = spec.header ? { header: { type: 'text', text: cut(spec.header, 60) } } : {};
  const body = { body: { text: cut(spec.text, 1024) } };

  if (spec.list) {
    const multi = spec.list.sections.length > 1;
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'list', ...textHeader, ...body, ...footer,
        action: {
          button: cut(spec.list.button, 20),
          sections: spec.list.sections.map((s) => {
            const sec = {
              rows: s.rows.map((r) => {
                const row = { id: r.id, title: cut(r.title, 24) };
                if (r.description) row.description = cut(r.description, 72);
                return row;
              }),
            };
            if (s.title || multi) sec.title = cut(s.title || 'Options', 24);
            return sec;
          }),
        },
      },
    };
  }

  if (spec.buttons) {
    const header = spec.image ? { header: { type: 'image', image: { link: spec.image } } } : textHeader;
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'button', ...header, ...body, ...footer,
        action: { buttons: spec.buttons.map((b) => ({ type: 'reply', reply: { id: b.id, title: cut(b.title, 20) } })) },
      },
    };
  }

  if (spec.cta) {
    return {
      ...base,
      type: 'interactive',
      interactive: {
        type: 'cta_url', ...textHeader, ...body, ...footer,
        action: { name: 'cta_url', parameters: { display_text: cut(spec.cta.label, 20), url: spec.cta.url } },
      },
    };
  }

  if (spec.locreq) {
    return {
      ...base,
      type: 'interactive',
      interactive: { type: 'location_request_message', ...body, action: { name: 'send_location' } },
    };
  }

  if (spec.image) {
    return { ...base, type: 'image', image: { link: spec.image, caption: cut(spec.text, 1024) } };
  }

  return { ...base, type: 'text', text: { body: cut(spec.text, 4096), preview_url: true } };
}

function createWhatsApp({ token, phoneNumberId, apiVersion = 'v23.0', fetchImpl = fetch, log = console }) {
  if (!token || !phoneNumberId) throw new Error('WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are required');
  const graph = `https://graph.facebook.com/${apiVersion}`;
  const url = `${graph}/${phoneNumberId}/messages`;
  const auth = { Authorization: `Bearer ${token}` };

  async function post(body, attempt = 1) {
    let res;
    try {
      res = await fetchImpl(url, { method: 'POST', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    } catch (e) {
      if (attempt < 3) { await sleep(500 * attempt); return post(body, attempt + 1); }
      throw new WhatsAppError(`network error: ${e.message}`, 'network', 0);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = data.error || {};
      if ((res.status === 429 || res.status >= 500 || err.code === 130429) && attempt < 3) {
        await sleep(1000 * attempt);
        return post(body, attempt + 1);
      }
      const detail = err.error_data?.details ? ` (${err.error_data.details})` : '';
      throw new WhatsAppError(`${err.message || 'request failed'}${detail}`, err.code ?? res.status, res.status);
    }
    return data;
  }

  async function send(to, spec) {
    const data = await post(buildMessage(to, spec));
    return data.messages?.[0]?.id;
  }

  async function sendTemplate(to, { name, languageCode, bodyParams = [], buttonPayloads = [], headerImage }) {
    const components = [];
    if (headerImage) components.push({ type: 'header', parameters: [{ type: 'image', image: { link: headerImage } }] });
    if (bodyParams.length) components.push({ type: 'body', parameters: bodyParams.map((t) => ({ type: 'text', text: t })) });
    buttonPayloads.forEach((payload, i) => {
      components.push({ type: 'button', sub_type: 'quick_reply', index: String(i), parameters: [{ type: 'payload', payload }] });
    });
    const data = await post({ messaging_product: 'whatsapp', to, type: 'template', template: { name, language: { code: languageCode }, components } });
    return data.messages?.[0]?.id;
  }

  async function markRead(messageId) {
    try {
      await post({ messaging_product: 'whatsapp', status: 'read', message_id: messageId }, 3);
    } catch (e) {
      log.warn?.(`markRead failed: ${e.message}`);
    }
  }

  /** Download a file someone sent us (CV, profile). Meta keeps it for a limited time only. */
  async function downloadMedia(mediaId) {
    const metaRes = await fetchImpl(`${graph}/${mediaId}`, { headers: auth });
    const meta = await metaRes.json().catch(() => ({}));
    if (!metaRes.ok || !meta.url) throw new WhatsAppError(`media lookup failed: ${meta.error?.message || metaRes.status}`, meta.error?.code, metaRes.status);
    const fileRes = await fetchImpl(meta.url, { headers: auth });
    if (!fileRes.ok) throw new WhatsAppError(`media download failed: ${fileRes.status}`, 'download', fileRes.status);
    const buffer = Buffer.from(await fileRes.arrayBuffer());
    return { buffer, mimeType: meta.mime_type || fileRes.headers.get('content-type') || 'application/octet-stream', size: meta.file_size };
  }

  return { send, sendTemplate, markRead, downloadMedia, build: buildMessage };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { createWhatsApp, buildMessage, WhatsAppError };
