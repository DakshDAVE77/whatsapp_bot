#!/usr/bin/env node
// Talk to the running bot's admin endpoints.
//
//   npm run admin -- preview                     who would get an invite
//   npm run admin -- send --phones 919876543210 --confirm   test on your own number
//   npm run admin -- send --limit 20 --confirm   send to the first 20 not yet invited
//   npm run admin -- send --confirm              send to everyone not yet invited
//   npm run admin -- send --retry-failed --confirm
//   npm run admin -- status                      progress of the current send
//   npm run admin -- stats                       counts by status and bucket
//   npm run admin -- reload                      re-read the sheet (after adding contacts)
//   npm run admin -- tick                        send team replies from the Inbox tab now
//
// Needs BOT_URL (e.g. https://your-bot.onrender.com) and ADMIN_TOKEN in .env or the environment.

try { process.loadEnvFile(); } catch { /* ignore */ }

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (name) => args.includes(`--${name}`);
const value = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

const base = (process.env.BOT_URL || '').replace(/\/+$/, '');
const token = process.env.ADMIN_TOKEN;
if (!base || !token) {
  console.error('Set BOT_URL and ADMIN_TOKEN in .env first.');
  process.exit(1);
}

async function call(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'x-admin-token': token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw new Error(`${res.status}: ${typeof data === 'string' ? data : JSON.stringify(data)}`);
  return data;
}

(async () => {
  const opts = {
    limit: value('limit') ? Number(value('limit')) : undefined,
    retryFailed: flag('retry-failed'),
    phones: value('phones') ? value('phones').split(',') : undefined,
  };
  const qs = new URLSearchParams();
  if (opts.limit) qs.set('limit', String(opts.limit));
  if (opts.retryFailed) qs.set('retryFailed', 'true');
  if (opts.phones) qs.set('phones', opts.phones.join(','));

  switch (cmd) {
    case 'preview':
      console.log(JSON.stringify(await call('GET', `/admin/invites/preview?${qs}`), null, 2));
      break;
    case 'send': {
      const p = await call('GET', `/admin/invites/preview?${qs}`);
      console.log(`Template "${p.template}" will go to ${p.willSend} people (${p.contacts} contacts, ${p.alreadyChatting} already chatting, ${p.invited} already invited).`);
      console.table(p.sample);
      if (!flag('confirm')) {
        console.log('\nDry run only. Add --confirm to actually send.');
        break;
      }
      console.log(JSON.stringify(await call('POST', '/admin/invites/send', opts), null, 2));
      console.log('Started. Check progress with: npm run admin -- status');
      break;
    }
    case 'status':
      console.log(JSON.stringify(await call('GET', '/admin/invites/status'), null, 2));
      break;
    case 'stats':
      console.log(JSON.stringify(await call('GET', '/admin/stats'), null, 2));
      break;
    case 'tick':
      console.log(JSON.stringify(await call('POST', '/admin/tick'), null, 2));
      break;
    case 'reload':
      console.log(JSON.stringify(await call('POST', '/admin/reload'), null, 2));
      break;
    default:
      console.log('Commands: preview | send [--limit N] [--phones a,b] [--retry-failed] [--confirm] | status | stats | reload | tick');
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
