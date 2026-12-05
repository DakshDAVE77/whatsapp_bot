// In-memory stand-ins for the Google Sheets API and the WhatsApp client.

function colIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}
function parseRange(range) {
  const m = /^'(.*?)'(?:!(.*))?$/.exec(range) || /^([^!]*)(?:!(.*))?$/.exec(range);
  return { tab: m[1], ref: m[2] || '' };
}

function fakeSheets(initial = {}) {
  const tabs = new Map();
  const ids = new Map();
  const cols = new Map();
  let nextId = 100;
  const addTab = (title, rows = []) => { tabs.set(title, rows.map((r) => [...r])); ids.set(title, nextId++); cols.set(title, 26); };
  for (const [k, v] of Object.entries(initial)) addTab(k, v);
  const byId = (id) => [...ids.entries()].find(([, v]) => v === id)[0];
  const trimRow = (r) => { const x = r.map((v) => v ?? ''); while (x.length && x[x.length - 1] === '') x.pop(); return x; };
  const setCell = (tab, r, c, v) => {
    if (c >= cols.get(tab)) throw new Error(`column ${c} beyond grid of ${tab}`);
    const g = tabs.get(tab);
    while (g.length <= r) g.push([]);
    while (g[r].length <= c) g[r].push('');
    g[r][c] = v;
  };
  const cellVal = (cd) => (cd && cd.userEnteredValue ? cd.userEnteredValue.stringValue ?? '' : undefined);
  const calls = [];

  return {
    tabs, calls,
    spreadsheets: {
      get: async () => ({ data: { sheets: [...tabs.keys()].map((title) => ({ properties: { title, sheetId: ids.get(title), gridProperties: { columnCount: cols.get(title) } } })) } }),
      batchUpdate: async ({ requestBody }) => {
        calls.push('batchUpdate');
        for (const r of requestBody.requests) {
          if (r.addSheet) addTab(r.addSheet.properties.title);
          else if (r.appendDimension) { const t = byId(r.appendDimension.sheetId); cols.set(t, cols.get(t) + r.appendDimension.length); }
          else if (r.appendCells) {
            const t = byId(r.appendCells.sheetId);
            const g = tabs.get(t);
            let last = g.length; while (last > 0 && !trimRow(g[last - 1]).length) last--;
            r.appendCells.rows.forEach((row, i) => row.values.forEach((cd, c) => { const v = cellVal(cd); if (v !== undefined) setCell(t, last + i, c, v); }));
            // make sure the row exists even if all cells were empty
            while (g.length < last + r.appendCells.rows.length) g.push([]);
          } else if (r.updateCells) {
            const t = byId(r.updateCells.start.sheetId);
            const { rowIndex, columnIndex } = r.updateCells.start;
            r.updateCells.rows.forEach((row, i) => row.values.forEach((cd, j) => setCell(t, rowIndex + i, columnIndex + j, cellVal(cd) ?? '')));
          } else throw new Error(`unsupported request ${Object.keys(r)}`);
        }
        return { data: {} };
      },
      values: {
        batchGet: async ({ ranges }) => {
          calls.push('batchGet');
          return {
            data: {
              valueRanges: ranges.map((range) => {
                const { tab, ref } = parseRange(range);
                const g = (tabs.get(tab) || []).map(trimRow);
                while (g.length && !g[g.length - 1].length) g.pop();
                const vals = ref === '1:1' ? g.slice(0, 1) : g;
                return vals.length ? { values: vals } : {};
              }),
            },
          };
        },
        update: async ({ range, requestBody }) => {
          calls.push('update');
          const { tab, ref } = parseRange(range);
          const m = /^([A-Z]+)(\d+)$/.exec(ref);
          requestBody.values.forEach((row, i) => row.forEach((v, j) => setCell(tab, Number(m[2]) - 1 + i, colIndex(m[1]) + j, v)));
          return { data: {} };
        },
      },
    },
  };
}

function fakeWhatsApp({ failFor = [] } = {}) {
  const sent = [];
  let n = 0;
  return {
    sent,
    send: async (to, spec) => { sent.push({ to, spec }); return `wamid.out${++n}`; },
    sendTemplate: async (to, t) => {
      if (failFor.includes(to)) { const e = new Error('Recipient not on WhatsApp'); e.code = 131026; throw e; }
      sent.push({ to, template: t });
      return `wamid.tpl${++n}`;
    },
    markRead: async () => {},
    downloadMedia: async () => ({ buffer: Buffer.from('%PDF-1.4'), mimeType: 'application/pdf' }),
  };
}

const silent = { info() {}, warn() {}, error() {} };

module.exports = { fakeSheets, fakeWhatsApp, silent };
