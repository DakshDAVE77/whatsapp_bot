const test = require('node:test');
const assert = require('node:assert/strict');
const C = { ...require('../src/content'), startPath: '' }; // these tests cover the full menu
const { createEngine, validateContent, blankState } = require('../src/engine');

const P = '919876543210';
const T0 = new Date('2026-12-05T10:00:00Z').getTime();

function harness({ requests = [], profile = 'Riya Patel', state = {} } = {}) {
  const counters = {};
  const reqs = [...requests];
  const engine = createEngine(C, {
    nextRef: (p) => `${p}-${String((counters[p] = (counters[p] || 0) + 1)).padStart(4, '0')}`,
    requestsFor: () => reqs.map((r) => ({ ...r })),
  });
  let S = { ...blankState(P), ...state };
  let clock = T0;
  const log = [];
  const send = (input, advanceMs = 1000) => {
    clock += advanceMs;
    const r = engine.handle(S, { profileName: profile, ...input }, new Date(clock));
    S = r.S;
    for (const e of r.effects) if (e.type === 'request') reqs.push({ ref: e.ref, path: e.path, what: e.pathLabel, status: 'New' });
    log.push(r);
    return r;
  };
  // Helpers that behave like a person in WhatsApp.
  const last = () => log[log.length - 1].out.at(-1);
  const tapBtn = (title, advanceMs) => {
    if (!last().buttons) return pick(title); // 3-choice questions with "Others" are lists
    const b = last().buttons.find((x) => x.title === title);
    assert.ok(b, `no button "${title}" in: ${JSON.stringify(last())}`);
    return send({ kind: 'button', id: b.id }, advanceMs);
  };
  const pick = (title) => {
    const row = last().list.sections.flatMap((s) => s.rows).find((r) => r.title === title);
    assert.ok(row, `no list row "${title}" in: ${JSON.stringify(last())}`);
    return send({ kind: 'list', id: row.id });
  };
  const type = (value, advanceMs) => send({ kind: 'text', value }, advanceMs);
  return { engine, get S() { return S; }, set S(v) { S = v; }, send, last, tapBtn, pick, type, log, reqs, effects: () => log.flatMap((r) => r.effects) };
}

function begin(h, firstText = "Hi, I'm at GEN-RE") {
  h.type(firstText);
  h.tapBtn('Start');
}

test('all content fits WhatsApp limits', () => validateContent(C));

test('every step renders within WhatsApp limits', () => {
  const engine = createEngine(C);
  const S = { ...blankState(P), path: 'LD', profile: 'Riya', a: { role: 'Developer', ev: C.EVENTS[0], area: 'x' } };
  for (const step of Object.keys(engine.STEPS)) {
    const m = engine.render(S, step);
    if (!m) continue;
    if (m.buttons) {
      assert.ok(m.buttons.length <= 3, step);
      for (const b of m.buttons) assert.ok([...b.title].length <= 20, `${step}: ${b.title}`);
    }
    if (m.list) {
      assert.ok([...m.list.button].length <= 20, step);
      assert.ok(m.list.sections.flatMap((s) => s.rows).length <= 10, step);
    }
    assert.ok(m.text.length <= 1024, step);
  }
});

test('QR welcome -> internship -> CV document -> name -> summary -> submit', () => {
  const h = harness();
  h.type("Hi, I'm at GEN-RE");
  assert.match(h.last().text, /thank you for attending GEN-RE/);
  assert.equal(h.S.door, 'qr');
  h.tapBtn('Start');
  assert.ok(h.S.consentAt);
  assert.equal(h.last().list.button, 'See options');
  h.pick('Internship');
  h.pick('Technology');
  h.tapBtn('Within 30 days');
  h.tapBtn('3 months');
  h.tapBtn('Full-time');
  assert.match(h.last().text, /CV as a PDF/);
  h.send({ kind: 'doc', value: 'Riya_CV.pdf', link: 'https://drive/cv' });
  assert.match(h.last().text, /save your name as Riya Patel/);
  h.tapBtn('Yes');
  assert.match(h.last().text, /Area: \*Technology\*/);
  assert.match(h.last().text, /CV: \*Received\*/);
  h.tapBtn('Submit');
  assert.match(h.last().text, /Done, Riya\. Your reference is \*IN-0001\*/);
  assert.match(h.last().text, /Technology team/);
  const req = h.effects().find((e) => e.type === 'request');
  assert.equal(req.team, 'Technology');
  assert.equal(req.documentLink, 'https://drive/cv');
  assert.match(req.details, /Duration: 3 months/);
  assert.equal(h.S.step, 'CONFIRM');
});

test('website door: different greeting, no image', () => {
  const h = harness();
  h.type('Hi, I want to work at Shivalik');
  assert.equal(h.S.door, 'web');
  assert.match(h.last().text, /thanks for reaching out to Shivalik Group/);
  assert.ok(!h.last().image);
});

test('edit from summary returns to summary', () => {
  const h = harness();
  begin(h);
  h.pick('Job');
  h.pick('Capital');
  h.tapBtn('2 to 5 years');
  h.tapBtn('Right away');
  h.tapBtn('Send later');
  h.tapBtn('Yes');
  h.tapBtn('Edit');
  h.pick('Experience');
  h.tapBtn('5+ years');
  assert.match(h.last().text, /Experience: \*5\+ years\*/);
  h.tapBtn('Submit');
  assert.match(h.last().text, /JB-0001/);
});

test('typed numbers and labels work like taps', () => {
  const h = harness();
  begin(h);
  h.type('5'); // 5th menu row = Supply or service
  assert.equal(h.S.path, 'SP');
  h.type('technology');
  assert.equal(h.S.a.cat, 'Technology');
  h.type('Acme Tech, Ahmedabad');
  h.type('2');
  assert.equal(h.S.a.years, '3 to 10 years');
});

test('menu keywords pick a path', () => {
  const h = harness();
  begin(h);
  h.type('I have land in Gota');
  assert.equal(h.S.path, 'LD');
});

test('land path with location pin and developer list', () => {
  const h = harness();
  begin(h);
  h.pick('Land or project');
  h.tapBtn('Developer');
  assert.ok(h.last().list);
  h.pick('Equity venture');
  assert.ok(h.last().locreq);
  h.send({ kind: 'location', label: 'Gota, Ahmedabad', link: 'https://maps.google.com/?q=23,72' });
  h.type('3 acres');
  h.tapBtn('Agricultural');
  h.tapBtn('Yes');
  assert.match(h.last().text, /Location: \*Gota, Ahmedabad\*/);
  h.tapBtn('Submit');
  const req = h.effects().find((e) => e.type === 'request');
  assert.match(req.location, /maps\.google/);
  assert.equal(req.team, 'Land Acquisition');
});

test('wrong input: re-ask once, then offer a person', () => {
  const h = harness();
  begin(h);
  h.pick('Invest with us');
  h.type('blah blah');
  assert.match(h.log.at(-1).out[0].text, /tap one of the options/);
  assert.ok(h.last().list);
  h.send({ kind: 'audio' });
  assert.match(h.last().text, /Would you like a person/);
  h.tapBtn('Talk to a person');
  assert.equal(h.S.path, 'TK');
});

test('old button from an earlier question re-asks the current one', () => {
  const h = harness();
  begin(h);
  h.pick('Internship');
  const areaMsg = h.last();
  h.pick('Marketing & Writing');
  h.send({ kind: 'list', id: areaMsg.list.sections[0].rows[0].id });
  assert.match(h.log.at(-1).out[0].text, /earlier question/);
  assert.equal(h.S.step, 'IN_START');
});

test('BACK goes to the previous question; MENU mid-path asks to leave', () => {
  const h = harness();
  begin(h);
  h.pick('Buy or lease property');
  h.pick('Home');
  h.type('BACK');
  assert.equal(h.S.step, 'BY_NEED');
  h.type('MENU');
  assert.match(h.last().text, /Leave this/);
  h.tapBtn('No, continue');
  assert.equal(h.S.step, 'BY_NEED');
  h.type('menu');
  h.tapBtn('Yes');
  assert.equal(h.S.step, 'MENU');
});

test('HELP hands over: bot goes quiet and logs to the inbox until MENU', () => {
  const h = harness();
  begin(h);
  h.type('HELP');
  assert.equal(h.S.handover, true);
  const r = h.type('I want to talk about a plot');
  assert.equal(r.out.length, 0);
  assert.ok(r.effects.some((e) => e.type === 'inbox' && /plot/.test(e.text)));
  h.type('MENU');
  assert.equal(h.S.handover, false);
  assert.ok(h.last().list);
});

test('STATUS lists requests with their status from the sheet', () => {
  const h = harness({ requests: [{ ref: 'CP-0007', path: 'CP', what: 'Channel partner', status: 'Under review' }] });
  begin(h);
  h.type('status');
  assert.match(h.last().text, /\*CP-0007\* · Channel partner\nStatus: Under review/);
});

test('events: register, and "tell me about new events"', () => {
  const h = harness();
  begin(h);
  h.pick('Upcoming events');
  h.pick('GEN-RE');
  assert.match(h.last().text, /Sat 9 Jan, 4 to 6 PM/);
  h.tapBtn('Register me');
  h.tapBtn('Yes');
  assert.match(h.last().text, /You're registered, Riya/);
  h.tapBtn('Back to menu');
  h.pick('Upcoming events');
  h.pick('Tell me about new events');
  assert.equal(h.S.eventsOptin, true);
});

test('learn: send details shares the brochure when configured, then asks about a call', () => {
  const engine = createEngine({ ...C, links: { ...C.links, brochurePdf: 'https://x/b.pdf' } });
  let S = { ...blankState(P), consentAt: 'x', name: 'Riya', step: 'LR_HOW', path: 'LR', a: { interest: 'Masterclasses' } };
  const b = engine.render(S, 'LR_HOW').list.sections[0].rows[0];
  const r = engine.handle(S, { kind: 'list', id: b.id });
  assert.equal(r.out[0].doc.url, 'https://x/b.pdf');
  assert.match(r.out[1].text, /Want a call too/);
});

test('channel partner path with firm name', () => {
  const h = harness();
  begin(h);
  h.pick('Become channel partner');
  h.tapBtn('Firm');
  h.type('Patel Realty');
  h.tapBtn('2+ years');
  h.pick('Surat');
  h.tapBtn('Yes');
  assert.match(h.last().text, /Welcome aboard, Riya\. Your reference is \*CP-0001\*/);
});

test('reminder after 2 hours of silence, once per step; Continue resumes', () => {
  const h = harness();
  begin(h);
  h.pick('Internship');
  h.pick('Capital');
  const now = new Date(h.S.lastInboundMs + 121 * 60e3);
  const n = h.engine.nudge(h.S, now);
  assert.match(n.out[0].text, /You're 4 steps from done/);
  assert.equal(h.engine.nudge(n.S, now), null); // not twice
  h.S = n.S;
  h.log.push({ out: n.out, effects: [] });
  h.tapBtn('Continue');
  assert.equal(h.S.step, 'IN_START');
  assert.match(h.last().text, /When can you start/);
  // no reminder inside 2h or after the 24h window
  assert.equal(h.engine.nudge(h.S, new Date(h.S.lastInboundMs + 30 * 60e3)), null);
  assert.equal(h.engine.nudge(h.S, new Date(h.S.lastInboundMs + 25 * 3600e3)), null);
});

test('coming back the next day: welcome back with latest reference status', () => {
  const h = harness();
  begin(h);
  h.pick('Invest with us');
  h.pick('Family office');
  h.tapBtn('₹5 crore+');
  h.tapBtn('Yes');
  h.reqs.at(-1).status = 'Under review';
  h.type('Hi', 26 * 3600e3);
  assert.match(h.last().text, /Welcome back, Riya\. \*IV-0001\* is under review/);
  h.tapBtn('Check status');
  assert.match(h.last().text, /IV-0001/);
});

test('coming back with no requests goes straight to the menu', () => {
  const h = harness();
  begin(h);
  h.type('hi', 26 * 3600e3);
  assert.ok(h.last().list);
});

test('known contact (name from the sheet) skips the name question', () => {
  const h = harness({ state: { name: 'Aman' } });
  h.type('hi');
  assert.match(h.last().text, /^Hi Aman, thank you/);
  h.tapBtn('Start');
  h.pick('Buy or lease property');
  h.pick('Home');
  h.tapBtn('Just exploring');
  assert.match(h.last().text, /Thanks, Aman\. Our sales team/);
});

test('invite template Start button gives consent and opens the menu', () => {
  const h = harness();
  h.send({ kind: 'button', id: 'a:start' });
  assert.ok(h.S.consentAt);
  assert.equal(h.S.door, 'invite');
  assert.ok(h.last().list);
});

test('STOP and START toggle updates without breaking requests', () => {
  const h = harness();
  begin(h);
  h.type('STOP');
  assert.equal(h.S.stopped, true);
  h.type('START');
  assert.equal(h.S.stopped, false);
  assert.match(h.last().text, /Updates are back on/);
});

test('answers are logged with question and input type', () => {
  const h = harness();
  begin(h);
  h.pick('Talk to a person');
  h.type('Do you have internships in Surat?');
  h.tapBtn('Reply here');
  h.type('Change name');
  h.type('Riya Shah');
  const rs = h.effects().filter((e) => e.type === 'response');
  assert.deepEqual(rs.map((r) => [r.step, r.answer, r.inputType]), [
    ['MENU', 'Talk to a person', 'list'],
    ['TK_Q', 'Do you have internships in Surat?', 'typed'],
    ['TK_HOW', 'Reply here', 'button'],
    ['NAME', 'Change name', 'typed'],
    ['NAME_T', 'Riya Shah', 'typed'],
  ]);
  assert.equal(h.S.fullName, 'Riya Shah');
  assert.ok(h.effects().some((e) => e.type === 'inbox' && /TK-0001/.test(e.text)));
});

test('"Others" on list and button questions takes a typed answer', () => {
  const h = harness({ state: { consentAt: 'x', name: 'Riya', step: 'GR_DOMAIN', path: 'GR' } });
  const engine = h.engine;
  // list question: Others row is last; button question with 3 choices becomes a list with Others
  const rows = (m) => m.list.sections.flatMap((s) => s.rows).map((r) => r.title);
  assert.equal(rows(engine.render(h.S, 'GR_DOMAIN')).at(-1), 'Others');
  assert.deepEqual(rows(engine.render(h.S, 'GR_WHO')), ['Student', 'Professional', 'Business owner', 'Others']);
  assert.deepEqual(engine.render(h.S, 'CP_AS').buttons.map((b) => b.title), ['Individual', 'Firm', 'Others']);

  h.send({ kind: 'list', id: engine.render(h.S, 'GR_DOMAIN').list.sections[0].rows.at(-1).id });
  assert.equal(h.S.step, 'OTHER');
  assert.equal(h.last().text, C.otherPrompt);
  h.type('Hospitality');
  assert.equal(h.S.a.area, 'Hospitality');
  assert.equal(h.S.step, 'GR_WHO');
  h.type('others'); // typing the option name works too
  h.type('Architect');
  assert.equal(h.S.a.who, 'Architect');
  h.pick('Internship');
  const resp = h.effects().filter((e) => e.type === 'response');
  assert.deepEqual(resp.filter((e) => e.step === 'GR_DOMAIN').map((e) => e.answer), ['Hospitality']);
  const req = h.effects().find((e) => e.type === 'request');
  assert.match(req.details, /Domain: Hospitality\nYou are: Architect\nLooking for: Internship/);
});
