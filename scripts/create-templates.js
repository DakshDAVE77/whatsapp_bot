#!/usr/bin/env node
// Submit the bot's WhatsApp message templates to Meta for approval (same text as SETUP.md step 2).
//
//   npm run templates                show what exists in Meta and what would be submitted (dry run)
//   npm run templates -- --confirm   submit the missing templates
//
// Needs WHATSAPP_TOKEN (with whatsapp_business_management) and WHATSAPP_BUSINESS_ACCOUNT_ID in .env.

try { process.loadEnvFile(); } catch { /* use real env vars */ }
const C = require('../src/content');

const { WHATSAPP_TOKEN: token, WHATSAPP_BUSINESS_ACCOUNT_ID: waba } = process.env;
const graph = `https://graph.facebook.com/${process.env.GRAPH_API_VERSION || 'v23.0'}`;

const TEMPLATES = [
  {
    name: C.invite.templateName,
    language: C.invite.languageCode,
    category: 'UTILITY', // Meta may reclassify it as MARKETING (see SETUP.md)
    components: [
      {
        type: 'BODY',
        text: "Hi {{1}}, thanks for coming to GEN-RE.\n\nTell us what you're looking for and we'll connect you with the right team. It takes about a minute.\n\n"
          + `We save your name, number and answers only to respond to you, and delete them on request. Privacy: ${C.links.privacy}\n\nYou must be 18 or older to continue.`,
        example: { body_text: [['Riya']] },
      },
      { type: 'FOOTER', text: 'Reply STOP to opt out' },
      { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Start' }, { type: 'QUICK_REPLY', text: "I'm under 18" }] },
    ],
  },
  {
    name: C.eventReminder.templateName,
    language: C.eventReminder.languageCode,
    category: 'UTILITY',
    components: [
      {
        type: 'BODY',
        text: "Hi {{1}}, a reminder that you're registered for:\n\n*{{2}}*\n{{3}}\n{{4}}\n\nSee you there!",
        example: { body_text: [['Riya', 'R Writers & Content Creators Meet', 'Tue 8 Dec, 11 AM', 'SIRE, Ambli']] },
      },
      { type: 'FOOTER', text: 'Reply STOP to opt out' },
    ],
  },
].filter((t) => t.name);

async function api(method, path, body) {
  const res = await fetch(graph + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    throw new Error(`${e.message || res.status}${e.error_user_msg ? ` (${e.error_user_msg})` : ''}`);
  }
  return data;
}

(async () => {
  if (!token || !waba) {
    console.error('Set WHATSAPP_TOKEN and WHATSAPP_BUSINESS_ACCOUNT_ID in .env first (see SETUP.md step 1).');
    process.exit(1);
  }
  const confirm = process.argv.includes('--confirm');
  const existing = (await api('GET', `/${waba}/message_templates?fields=name,language,status,category&limit=200`)).data || [];
  for (const t of TEMPLATES) {
    const found = existing.find((x) => x.name === t.name && x.language === t.language);
    if (found) { console.log(`${t.name}: already in Meta, status ${found.status} (${found.category})`); continue; }
    if (!confirm) { console.log(`${t.name}: missing, would submit as ${t.category}`); continue; }
    const r = await api('POST', `/${waba}/message_templates`, t);
    console.log(`${t.name}: submitted, status ${r.status} (${r.category || t.category})`);
  }
  if (!confirm) console.log('\nDry run only. Add --confirm to submit the missing templates.');
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
