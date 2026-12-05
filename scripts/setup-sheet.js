#!/usr/bin/env node
// One-time sheet setup: creates Contacts / Requests / Responses / Inbox (with headers),
// a Summary tab with live counts, and one filtered tab per request type
// (Internship, Job, Supply ...). Safe to re-run.
//
// Needs SHEET_ID and GOOGLE_SERVICE_ACCOUNT_JSON (or GOOGLE_APPLICATION_CREDENTIALS) in .env.

try { process.loadEnvFile(); } catch { /* ignore */ }

const C = require('../src/content');
const { Store, HEADERS } = require('../src/store');
const { getSheetsClient } = require('../src/google');
const { colLetter } = require('../src/util');
const { validateContent } = require('../src/engine');

(async () => {
  validateContent(C);
  const id = process.env.SHEET_ID;
  if (!id) throw new Error('Set SHEET_ID in .env');
  const sheets = getSheetsClient();
  const store = new Store({ sheets, spreadsheetId: id, content: C });
  const n = await store.init();
  console.log(`Contacts, Requests, Responses and Inbox are ready (${n} contacts with a valid phone number).`);

  const R = "'Requests'";
  const col = (name) => colLetter(HEADERS.Requests.indexOf(name));
  const last = colLetter(HEADERS.Requests.length - 1);
  const typeTab = (p) => `Requests - ${C.PATH_LABELS[p]}`;
  const paths = Object.keys(C.PATH_LABELS);

  const meta = await sheets.spreadsheets.get({ spreadsheetId: id, fields: 'sheets.properties' });
  const existing = new Set(meta.data.sheets.map((s) => s.properties.title));
  const add = ['Summary', ...paths.map(typeTab)].filter((t) => !existing.has(t)).map((title) => ({ addSheet: { properties: { title } } }));
  if (add.length) await sheets.spreadsheets.batchUpdate({ spreadsheetId: id, requestBody: { requests: add } });

  const statuses = ['New', 'Under review', 'Shortlisted', 'Contacted', 'Closed'];
  const summary = [
    ['Requests by type', 'Total', ...statuses],
    ...paths.map((p) => [
      C.PATH_LABELS[p],
      `=COUNTIF(${R}!${col('path')}2:${col('path')},"${p}")`,
      ...statuses.map((s) => `=COUNTIFS(${R}!${col('path')}2:${col('path')},"${p}",${R}!${col('status')}2:${col('status')},"${s}")`),
    ]),
    [],
    ['Requests by team', 'Total'],
    [`=IFERROR(QUERY(${R}!${col('team')}2:${col('team')},"select ${col('team')}, count(${col('team')}) where ${col('team')} <> '' group by ${col('team')} order by count(${col('team')}) desc label count(${col('team')}) ''",0),"No requests yet")`],
  ];
  const data = [{ range: "'Summary'!A1", values: summary }];
  for (const p of paths) {
    const tab = `'${typeTab(p)}'`;
    data.push({ range: `${tab}!A1`, values: [[`=${R}!A1:${last}1`]] });
    data.push({ range: `${tab}!A2`, values: [[`=IFERROR(SORT(FILTER(${R}!A2:${last}, ${R}!${col('path')}2:${col('path')}="${p}"), 2, FALSE), "No requests yet")`]] });
  }
  await sheets.spreadsheets.values.batchUpdate({ spreadsheetId: id, requestBody: { valueInputOption: 'USER_ENTERED', data } });
  console.log(`Summary and ${paths.length} "Requests - <type>" tabs created/updated.`);
  console.log('Your team edits status / assigned_to / notes on the Requests tab (not the filtered tabs).');
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
