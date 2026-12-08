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
  const btnId = (m, title) => m.buttons.find((b) => b.title === title).id;

  let m = send({ kind: 'text', value: "Hi, I'm at GEN-RE" });
  assert.match(m.text, /thank you for attending GEN-RE/);
  m = send({ kind: 'button', id: btnId(m, 'Start') });
  assert.equal(m.text, 'Which domain interests you most?');
  assert.equal(m.list.sections[0].rows.length, 10);
  m = send({ kind: 'list', id: rowId(m, 'Land / BD') });
  m = send({ kind: 'button', id: btnId(m, 'Student') });
  m = send({ kind: 'list', id: rowId(m, 'Internship') });
  assert.match(m.text, /Land \/ BD\* opportunities on R/);
  assert.match(m.text, /https:\/\/ros\.example\/opps/);
  assert.deepEqual(m.cta, { label: 'Join the R app', url: 'https://r.example/app' });
  const req = effects.find((e) => e.type === 'request');
  assert.equal(req.path, 'GR');
  assert.equal(req.team, 'Land / BD');
  assert.match(req.details, /You are: Student\nLooking for: Internship/);

  // An earlier "under 18" tap no longer blocks the demo.
  S.under18 = true;
  // Typing GENRE afterwards restarts the demo from the welcome.
  m = send({ kind: 'text', value: 'genre' });
  assert.match(m.text, /thank you for attending GEN-RE/);
  m = send({ kind: 'button', id: btnId(m, 'Start') });
  assert.equal(m.text, 'Which domain interests you most?');
});
