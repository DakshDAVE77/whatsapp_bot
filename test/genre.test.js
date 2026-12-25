const test = require('node:test');
const assert = require('node:assert/strict');
const content = require('../src/content');
const { createEngine, blankState } = require('../src/engine');

test('GEN-RE demo: Start -> domain -> who -> want -> R opportunities + R app', () => {
  const C = { ...content, links: { ...content.links, rosOpportunities: 'https://ros.example/opps', rApp: 'https://r.example/app' } };
  const engine = createEngine(C);
  let S = { ...blankState('919876543210'), name: 'Riya' };
  let t = Date.parse('2026-12-08T10:00:00Z');
  const effects = [];
  const send = (input) => { const r = engine.handle(S, { profileName: 'Riya Patel', ...input }, new Date(t += 1000)); S = r.S; effects.push(...r.effects); return r.out.at(-1); };
  const rowId = (m, title) => m.list.sections.flatMap((s) => s.rows).find((r) => r.title === title).id;
  const btnId = (m, title) => (m.buttons ? m.buttons.find((b) => b.title === title).id : rowId(m, title));

  // The welcome comes with the first question straight away: no Start tap, no age question.
  const first = engine.handle(S, { profileName: 'Riya Patel', kind: 'text', value: "Hi, I'm at GEN-RE" }, new Date(t += 1000));
  S = first.S;
  assert.match(first.out[0].text, /thank you for attending GEN-RE/);
  assert.doesNotMatch(first.out[0].text, /18/);
  let m = first.out[1];
  assert.equal(m.text, '20% of the people who attended GEN-RE selected Sales as their domain.\n\nWhat is your domain?');
  assert.equal(m.list.sections[0].rows.length, 10);
  m = send({ kind: 'list', id: rowId(m, 'Land / BD') });
  m = send({ kind: 'button', id: btnId(m, 'Student') });
  m = send({ kind: 'list', id: rowId(m, 'Internship') });
  assert.match(m.text, /Land \/ BD\* opportunities on R/);
  assert.match(m.text, /https:\/\/ros\.example\/opps/);
  assert.deepEqual(m.cta, { label: 'Join the R app', url: 'https://r.example/app' });
  assert.equal(effects.find((e) => e.step === 'GR_DOMAIN').question, 'What is your domain?'); // the sheet logs the question, not the intro
  const req = effects.find((e) => e.type === 'request');
  assert.equal(req.path, 'GR');
  assert.equal(req.team, 'Land / BD');
  assert.match(req.details, /You are: Student\nLooking for: Internship/);

  // Typing GENRE afterwards restarts the demo from the welcome.
  m = send({ kind: 'text', value: 'genre' });
  assert.equal(m.text, '20% of the people who attended GEN-RE selected Sales as their domain.\n\nWhat is your domain?');
});
