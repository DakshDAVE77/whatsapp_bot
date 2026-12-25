// The GEN-RE Pathways conversation engine, ported from the prototype.
// Pure logic: no network and no Sheets. Given a person's saved state and one
// incoming message, it returns the new state, the messages to send and the
// records to save (requests, answer log, inbox entries).
//
//   const engine = createEngine(content, { nextRef, requestsFor });
//   const { S, out, effects } = engine.handle(state, input, new Date());

const { formatTs, normText } = require('./util');

const NON_PATH_STEPS = new Set(['WELCOME', 'MENU', 'CONFIRM']);

function blankState(phone) {
  return {
    phone, name: '', fullName: '', profile: '', door: '', consentAt: '',
    under18: false, stopped: false, eventsOptin: false, handover: false,
    step: null, path: null, a: {}, hist: [], resume: null, editing: false,
    misses: 0, nudgedFor: '', lastInboundMs: 0, lastSeen: '', firstSeen: '',
    lastChoices: [], evRegs: [], otherFor: '',
  };
}

function createEngine(C, deps = {}) {
  const nextRef = deps.nextRef || ((p) => `${p}-0001`);
  const requestsFor = deps.requestsFor || (() => []);

  const act = (id, title) => ({ id: `a:${id}`, title });
  const A = {
    menu: act('menu', 'Back to menu'), done: act('done', 'All done'), sire: act('sire', 'Explore SIRE'),
    status: act('status', 'Check status'), talk: act('talk', 'Talk to a person'),
    cont: act('continue', 'Continue'), over: act('startover', 'Start over'),
    yes: act('leave_yes', 'Yes'), no: act('leave_no', 'No, continue'),
    start: act('start', 'Start'), u18: act('under18', "I'm under 18"),
  };
  const listMsg = (text, button, sections, header, footer) => ({ text, header, footer, list: { button, sections } });

  // ------------------------------------------------------------------
  // Steps (same ids, texts and branching as the prototype)
  // ------------------------------------------------------------------
  const STEPS = {
    WELCOME: { msg: (S) => {
      const g = S.door === 'web' ? `thanks for reaching out to ${C.business}.` : 'thank you for attending GEN-RE!';
      const hi = S.name ? `Hi ${S.name}, ${g}` : `Hi, ${g}`;
      return {
        image: S.door !== 'web' ? C.links.welcomeImage : '',
        text: `${hi}\n\n${C.startPath && S.door !== 'web' ? "Let's find the right opportunity for you in real estate." : "Tell us what you're looking for and we'll connect you with the right team."} It takes about a minute.\n\nWe save your name, number and answers only to respond to you, and delete them on request. Privacy: ${C.links.privacy}`,
        buttons: [A.start],
      };
    } },
    MENU: { msg: () => listMsg('What are you looking for?', 'See options', C.MENU, 'Find your path', 'Type MENU anytime'),
      on: (S, i, x) => x.startPath(i.value) },

    // GEN-RE demo: domain, who, what -> R opportunities + R app
    GR_DOMAIN: { other: true, q: C.domainQuestion, msg: () => listMsg(`${C.domainIntro}\n\n${C.domainQuestion}`, 'Choose domain', [{ title: 'Opportunities', rows: C.DOMAINS }]), on: (S, i, x) => { S.a.area = i.row.t; x.next('GR_WHO'); } },
    GR_WHO: { other: true, msg: { text: 'What describes you best?', buttons: ['Student', 'Professional', 'Business owner'] }, on: (S, i, x) => { S.a.who = i.value; x.next('GR_WANT'); } },
    GR_WANT: { other: true, msg: () => listMsg('What are you looking for?', 'Choose one', [{ title: '', rows: C.GR_WANT }]), on: (S, i, x) => { S.a.want = i.row.t; x.finish(); } },

    // Internship
    IN_AREA: { other: true, msg: () => listMsg('Which area do you want to intern in?', 'Choose area', [{ title: '', rows: C.DOMAINS }]), on: (S, i, x) => { S.a.area = i.row.t; x.next('IN_START'); } },
    IN_START: { other: true, msg: { text: 'When can you start?', buttons: ['Within 30 days', 'In 1 to 3 months', 'Later'] }, on: (S, i, x) => { S.a.start = i.value; x.next('IN_LEN'); } },
    IN_LEN: { other: true, msg: { text: 'For how long?', buttons: ['1 to 2 months', '3 months', '6 months or more'] }, on: (S, i, x) => { S.a.len = i.value; x.next('IN_MODE'); } },
    IN_MODE: { other: true, msg: { text: 'Internships are at our Ahmedabad office. What works for you?', buttons: ['Full-time', 'Part-time', 'Remote only'] }, on: (S, i, x) => { S.a.mode = i.value; x.next('IN_CV'); } },
    IN_CV: { doc: true, msg: { text: 'Send your CV as a PDF. It tells the team about your studies and skills.', buttons: ['Send later', 'No CV yet'] },
      on: (S, i, x) => { S.a.cv = i.kind === 'doc' ? 'Received' : i.value; if (i.link) S.a.cvLink = i.link; x.finish(); } },

    // Job
    JB_AREA: { other: true, msg: () => listMsg('Which area are you looking at?', 'Choose area', [{ title: '', rows: C.DOMAINS.map((d) => (d.id === 'unsure' ? { id: 'unsure', t: 'Not sure yet', d: 'Open to any role' } : d)) }]), on: (S, i, x) => { S.a.area = i.row.t; x.next('JB_EXP'); } },
    JB_EXP: { other: true, msg: { text: 'Work experience?', buttons: ['0 to 2 years', '2 to 5 years', '5+ years'] }, on: (S, i, x) => { S.a.exp = i.value; x.next('JB_JOIN'); } },
    JB_JOIN: { other: true, msg: { text: 'When can you join?', buttons: ['Right away', 'Within 30 days', 'After 30 days'] }, on: (S, i, x) => { S.a.join = i.value; x.next('JB_CV'); } },
    JB_CV: { doc: true, msg: { text: 'Send your CV as a PDF.', buttons: ['Send later'] },
      on: (S, i, x) => { S.a.cv = i.kind === 'doc' ? 'Received' : i.value; if (i.link) S.a.cvLink = i.link; x.finish(); } },

    // Learn
    LR_WHAT: { other: true, msg: () => listMsg('What would you like to learn?', 'Choose', [{ title: '', rows: C.LEARN }]), on: (S, i, x) => {
      S.a.interest = i.row.t;
      if (i.value === 'visit') return x.next('LR_SLOT');
      x.next('LR_HOW');
    } },
    LR_HOW: { other: true, msg: { text: 'How can we help?', buttons: ['Send details', 'Call me', 'Book a visit'] }, on: (S, i, x) => {
      S.a.action = i.value;
      if (i.value === 'Send details') {
        if (C.links.brochurePdf) x.bot({ doc: { url: C.links.brochurePdf, filename: C.links.brochureName } });
        return x.next('LR_CALL');
      }
      if (i.value === 'Book a visit') return x.next('LR_SLOT');
      x.finish();
    } },
    LR_CALL: { msg: { text: 'Want a call too?', buttons: ['Yes, call me', 'Not now'] }, on: (S, i, x) => { S.a.call = i.value; x.finish(); } },
    LR_SLOT: { msg: () => listMsg('Pick a campus visit slot.', 'See slots', [{ title: 'Next slots', rows: C.SLOTS }]), on: (S, i, x) => { S.a.slot = i.row.t; x.finish(); } },

    // Channel partner
    CP_AS: { other: true, msg: { text: "You'd join as:", buttons: ['Individual', 'Firm'] }, on: (S, i, x) => { S.a.as = i.value; x.next(i.value === 'Firm' ? 'CP_FIRM' : 'CP_EXP'); } },
    CP_FIRM: { text: true, msg: { text: 'Firm name?' }, on: (S, i, x) => { S.a.firm = i.value; x.next('CP_EXP'); } },
    CP_EXP: { other: true, msg: { text: 'Real estate sales experience?', buttons: ['New to this', 'Under 2 years', '2+ years'] }, on: (S, i, x) => { S.a.exp = i.value; x.next('CP_ZONE'); } },
    CP_ZONE: { msg: () => listMsg('Where are most of your buyer contacts?', 'Choose', [{ title: '', rows: C.ZONES }]), on: (S, i, x) => { S.a.zone = i.row.t; x.finish(); } },

    // Supply
    SP_CAT: { msg: () => listMsg('What do you offer?', 'Choose', [{ title: '', rows: C.SUPPLY }]), on: (S, i, x) => { S.a.cat = i.row.t; S.a.team = i.row.team; x.next(i.value === 'other' ? 'SP_OTHER' : 'SP_FIRM'); } },
    SP_OTHER: { text: true, msg: { text: 'Tell us what you offer, in one line.' }, on: (S, i, x) => { S.a.cat = i.value; x.next('SP_FIRM'); } },
    SP_FIRM: { text: true, msg: { text: 'Your firm name and city? Creators: your profile link.' }, on: (S, i, x) => { S.a.firm = i.value; x.next('SP_YEARS'); } },
    SP_YEARS: { msg: { text: 'Years in business?', buttons: ['Under 3 years', '3 to 10 years', '10+ years'] }, on: (S, i, x) => { S.a.years = i.value; x.next('SP_PROFILE'); } },
    SP_PROFILE: { doc: true, msg: { text: 'Send your company profile or catalogue as a PDF.', buttons: ['Send later'] },
      on: (S, i, x) => { S.a.profile = i.kind === 'doc' ? 'Received' : i.value; if (i.link) S.a.profileLink = i.link; x.finish(); } },

    // Land
    LD_ROLE: { other: true, msg: { text: 'You are:', buttons: ['Landowner', 'Broker', 'Developer'] }, on: (S, i, x) => { S.a.role = i.value; x.next('LD_DEAL'); } },
    LD_DEAL: { other: true, msg: (S) => (S.a.role === 'Developer'
      ? listMsg('What are you open to?', 'Choose', [{ title: '', rows: C.DEV_DEALS }])
      : { text: 'What are you open to?', buttons: ['Joint development', 'Outright sale', 'Not sure yet'] }),
    on: (S, i, x) => { S.a.deal = i.row ? i.row.t : i.value; x.next('LD_LOC'); } },
    LD_LOC: { text: true, loc: true, msg: { text: 'Share the land location, or type the area and city.', locreq: true },
      on: (S, i, x) => {
        if (i.kind === 'location') { S.a.loc = i.label || 'Pin shared'; S.a.locLink = i.link; } else S.a.loc = i.value;
        x.next('LD_AREA');
      } },
    LD_AREA: { text: true, msg: { text: 'Approximate land area? For example: 4,500 sq yd or 3 acres' }, on: (S, i, x) => { S.a.size = i.value; x.next('LD_STATUS'); } },
    LD_STATUS: { other: true, msg: { text: 'Land status?', buttons: ['Agricultural', 'Non-agricultural', 'Not sure'] }, on: (S, i, x) => { S.a.status = i.value; x.finish(); } },

    // Invest
    IV_TYPE: { other: true, msg: () => listMsg('You are:', 'Choose', [{ title: '', rows: C.INV }]), on: (S, i, x) => { S.a.type = i.row.t; x.next('IV_AMT'); } },
    IV_AMT: { other: true, msg: { text: 'Indicative amount?', buttons: ['Under ₹1 crore', '₹1 to 5 crore', '₹5 crore+'] }, on: (S, i, x) => { S.a.amt = i.value; x.finish(); } },

    // Buy
    BY_NEED: { other: true, msg: () => listMsg('What are you looking for?', 'Choose', [{ title: '', rows: C.BUY }]), on: (S, i, x) => { S.a.need = i.row.t; x.next('BY_WHEN'); } },
    BY_WHEN: { other: true, msg: { text: 'When?', buttons: ['Within 3 months', '3 to 12 months', 'Just exploring'] }, on: (S, i, x) => { S.a.when = i.value; x.finish(); } },

    // Events
    EV_PICK: { msg: (S) => {
      // Hide events that have started (lastInboundMs = time of the current message).
      const upcoming = C.EVENTS.filter((e) => eventStartMs(e.at) > (S.lastInboundMs || Date.now()));
      return listMsg(upcoming.length ? 'Upcoming events. Tap one to see details.' : 'No events scheduled right now.', 'See events',
        [...(upcoming.length ? [{ title: 'Upcoming', rows: upcoming }] : []), { title: 'Stay in the loop', rows: [C.EVENTS_NOTIFY] }]);
    },
    on: (S, i, x) => {
      if (i.value === C.EVENTS_NOTIFY.id) {
        S.eventsOptin = true;
        x.effect({ type: 'events_optin' });
        x.bot({ text: "Done. We'll message you here about new events. Reply STOP anytime.", buttons: [A.menu, A.done] });
        S.step = 'CONFIRM';
        return;
      }
      S.a.ev = C.EVENTS.find((e) => e.id === i.value);
      x.next('EV_REG');
    } },
    EV_REG: { msg: (S) => ({ text: `*${S.a.ev.full}*\n${S.a.ev.date}, ${S.a.ev.time}\n${S.a.ev.venue}\n\nRegister?`, buttons: ['Register me', 'Not now'] }),
      on: (S, i, x) => {
        if (i.value === 'Not now') {
          x.bot({ text: 'No problem. Type MENU anytime.', buttons: [A.menu, A.done] });
          S.step = 'CONFIRM';
          return;
        }
        x.finish();
      } },

    // Talk
    TK_Q: { text: true, msg: { text: 'How can we help? Type your question.' }, on: (S, i, x) => { S.a.q = i.value; x.next('TK_HOW'); } },
    TK_HOW: { msg: { text: 'How should we reach you?', buttons: ['Call me', 'Reply here'] }, on: (S, i, x) => { S.a.how = i.value; x.finish(); } },

    // Shared
    NAME: { msg: (S) => ({ text: `Shall we save your name as ${S.profile}?`, buttons: ['Yes', 'Change name'] }),
      on: (S, i, x) => { if (i.value === 'Yes') { S.name = S.profile.split(' ')[0]; S.fullName = S.profile; return x.afterName(); } x.ask('NAME_T'); } },
    NAME_T: { text: true, msg: { text: 'Please type your full name.' }, on: (S, i, x) => { S.name = i.value.split(' ')[0]; S.fullName = i.value; x.afterName(); } },
    SUMMARY: { msg: (S) => ({ text: "Here's your request:\n\n" + summaryLines(S).map(([k, v]) => `${k}: *${v}*`).join('\n') + '\n\nSubmit?', buttons: ['Submit', 'Edit'] }),
      on: (S, i, x) => { if (i.value === 'Submit') return x.confirm(); x.ask('EDIT'); } },
    EDIT: { msg: (S) => listMsg('Which answer do you want to change?', 'Choose', [{ title: '', rows: editRows(S) }]),
      on: (S, i, x) => { S.editing = true; x.ask(i.value); } },
    // "Others" on any `other: true` step: the typed text goes to that step's own handler as its answer.
    OTHER: { text: true, msg: { text: C.otherPrompt }, on: (S, i, x) => {
      const st = S.otherFor; S.otherFor = '';
      if (!STEPS[st]?.on) return x.ask('MENU');
      if (S.hist[S.hist.length - 1] === st) S.hist.pop();
      S.step = st;
      STEPS[st].on(S, { kind: 'text', value: i.value, row: { id: C.OTHER.id, t: i.value }, via: i.via }, x);
    } },
    CONFIRM: {},
  };

  const PATH_FIRST = { IN: 'IN_AREA', JB: 'JB_AREA', LR: 'LR_WHAT', CP: 'CP_AS', SP: 'SP_CAT', LD: 'LD_ROLE', IV: 'IV_TYPE', BY: 'BY_NEED', EV: 'EV_PICK', TK: 'TK_Q', GR: 'GR_DOMAIN' };
  const SUMMARY_PATHS = ['IN', 'JB', 'SP', 'LD'];
  const KEYWORDS = [[/intern/i, 'IN'], [/\b(job|career|hiring|work at)\b/i, 'JB'], [/(course|learn|sire|study)/i, 'LR'], [/(broker|channel|\bcp\b|refer)/i, 'CP'], [/(vendor|supplier|contractor|agency|supply)/i, 'SP'], [/(land|\bjv\b|joint)/i, 'LD'], [/(invest|fund|aif)/i, 'IV'], [/(buy|flat|apartment|office|lease)/i, 'BY'], [/event/i, 'EV']];

  function summaryLines(S) {
    const a = S.a; const L = [];
    if (S.path === 'IN') L.push(['Area', a.area], ['Start', a.start], ['Duration', a.len], ['Mode', a.mode], ['CV', a.cv]);
    if (S.path === 'JB') L.push(['Area', a.area], ['Experience', a.exp], ['Joining', a.join], ['CV', a.cv]);
    if (S.path === 'SP') L.push(['Offer', a.cat], ['Firm', a.firm], ['Years', a.years], ['Profile', a.profile]);
    if (S.path === 'LD') L.push(['You are', a.role], ['Open to', a.deal], ['Location', a.loc], ['Area', a.size], ['Status', a.status]);
    return L;
  }
  // Every answer, for the Requests sheet (all paths).
  function detailLines(S) {
    const a = S.a; const L = summaryLines(S);
    if (S.path === 'CP') L.push(['Join as', a.as], ['Firm', a.firm], ['Experience', a.exp], ['Buyer contacts', a.zone]);
    if (S.path === 'LR') L.push(['Interest', a.interest], ['Help', a.action], ['Call', a.call], ['Slot', a.slot]);
    if (S.path === 'IV') L.push(['You are', a.type], ['Amount', a.amt]);
    if (S.path === 'BY') L.push(['Looking for', a.need], ['When', a.when]);
    if (S.path === 'EV' && a.ev) L.push(['Event', a.ev.full], ['When', `${a.ev.date}, ${a.ev.time}`], ['Venue', a.ev.venue]);
    if (S.path === 'TK') L.push(['Question', a.q], ['Reach via', a.how]);
    if (S.path === 'GR') L.push(['Domain', a.area], ['You are', a.who], ['Looking for', a.want]);
    return L.filter(([, v]) => v !== undefined && v !== '');
  }
  function editRows(S) {
    const map = {
      IN: [['IN_AREA', 'Area', S.a.area], ['IN_START', 'Start', S.a.start], ['IN_LEN', 'Duration', S.a.len], ['IN_MODE', 'Mode', S.a.mode], ['IN_CV', 'CV', S.a.cv]],
      JB: [['JB_AREA', 'Area', S.a.area], ['JB_EXP', 'Experience', S.a.exp], ['JB_JOIN', 'Joining', S.a.join], ['JB_CV', 'CV', S.a.cv]],
      SP: [['SP_CAT', 'Offer', S.a.cat], ['SP_FIRM', 'Firm', S.a.firm], ['SP_YEARS', 'Years', S.a.years], ['SP_PROFILE', 'Profile', S.a.profile]],
      LD: [['LD_ROLE', 'You are', S.a.role], ['LD_DEAL', 'Open to', S.a.deal], ['LD_LOC', 'Location', S.a.loc], ['LD_AREA', 'Area', S.a.size], ['LD_STATUS', 'Status', S.a.status]],
    };
    return (map[S.path] || []).map(([id, t, d]) => ({ id, t, d: String(d || '').slice(0, 72) }));
  }
  const answeredCount = (S) => Object.keys(S.a).filter((k) => !/Link$/.test(k) && k !== 'team').length;
  const remainingSteps = (S) => Math.max(1, (C.PATH_STEPS[S.path] || 2) - answeredCount(S));
  const isPathStep = (S) => !!(S.path && S.step && !NON_PATH_STEPS.has(S.step));

  // Turn the prototype-style message into the wire-neutral spec whatsapp.js sends.
  function finalize(msg, step) {
    const m = { ...msg };
    if (m.buttons) {
      m.buttons = m.buttons.map((b, i) => (typeof b === 'string' ? { id: `b:${step}:${i}`, title: b } : b));
    }
    if (m.list) {
      m.list = {
        button: m.list.button,
        sections: m.list.sections.map((sec) => ({
          title: sec.title || '',
          rows: sec.rows.map((r) => ({ id: `l:${step}:${r.id}`, title: r.t, description: r.d || '', _row: r })),
        })),
      };
    }
    return m;
  }
  function render(S, step) {
    const M = STEPS[step];
    if (!M || !M.msg) return null;
    const msg = typeof M.msg === 'function' ? M.msg(S) : M.msg;
    return finalize(M.other ? withOther(msg) : msg, step);
  }
  function withOther(msg) {
    const o = C.OTHER;
    if (msg.list) {
      const secs = msg.list.sections;
      return { ...msg, list: { ...msg.list, sections: secs.map((s, i) => (i === secs.length - 1 ? { ...s, rows: [...s.rows, o] } : s)) } };
    }
    if (msg.buttons.length < 3) return { ...msg, buttons: [...msg.buttons, o.t] };
    // WhatsApp allows only 3 buttons, so a 4th choice turns the question into a list.
    return listMsg(msg.text, 'Choose', [{ title: '', rows: [...msg.buttons.map((t, i) => ({ id: `b${i}`, t, d: '', btn: true })), o] }]);
  }
  const isOther = (step, title) => !!STEPS[step]?.other && title === C.OTHER.t;

  // ------------------------------------------------------------------
  // One incoming message
  // ------------------------------------------------------------------
  function handle(S0, input, now = new Date()) {
    const S = { ...blankState(S0.phone), ...structuredClone(S0) };
    const out = [];
    const effects = [];
    const ts = formatTs(now, C.timeZone);
    const nowMs = now.getTime();
    const returning = S.lastInboundMs > 0 && nowMs - S.lastInboundMs > C.returnAfterHours * 3600e3;
    S.lastInboundMs = nowMs;
    S.lastSeen = ts;
    if (!S.firstSeen) S.firstSeen = ts;
    if (input.profileName) S.profile = input.profileName;

    const firstName = () => S.name || (S.profile || '').split(' ')[0] || 'there';

    const bot = (m) => {
      out.push(m);
      if (m.buttons) S.lastChoices = m.buttons.map((b) => ({ id: b.id, title: b.title }));
      else if (m.list) S.lastChoices = m.list.sections.flatMap((s) => s.rows.map((r) => ({ id: r.id, title: r.title })));
    };
    const botRaw = (msg) => bot(finalize(msg, S.step || 'NONE'));
    const effect = (e) => effects.push({ timestamp: ts, phone: S.phone, name: S.fullName || S.name || S.profile || '', ...e });

    function ask(step, push = true) {
      // Remember where we were so BACK works (the menu counts; the welcome and confirmation don't).
      if (push && S.step && S.step !== step && S.step !== 'WELCOME' && S.step !== 'CONFIRM' && STEPS[S.step]?.msg) {
        S.hist.push(S.step);
      }
      S.step = step;
      S.misses = 0;
      const m = render(S, step);
      if (m) bot(m);
    }
    function startPath(p) {
      if (!PATH_FIRST[p]) return ask('MENU');
      S.path = p; S.a = {}; S.hist = []; S.editing = false; S.resume = null;
      S.step = 'MENU';
      ask(PATH_FIRST[p]);
    }
    function next(step) {
      if (S.editing) { S.editing = false; return ask('SUMMARY'); }
      ask(step);
    }
    function finish() {
      if (S.editing) { S.editing = false; return ask('SUMMARY'); }
      if (!S.name) return S.profile ? ask('NAME') : ask('NAME_T');
      afterName();
    }
    function afterName() {
      if (SUMMARY_PATHS.includes(S.path)) return ask('SUMMARY');
      confirm();
    }
    function confirm() {
      const n = firstName(); const a = S.a;
      const r = nextRef(S.path);
      let msg;
      switch (S.path) {
        case 'IN': msg = { text: `Done, ${n}. Your reference is *${r}*.\n\nWhat happens next:\n1. The ${a.area} team reviews applications every week.\n2. If shortlisted, you meet the team at Shivalik House with a small group.\n3. We'll message you the date here. Seats are limited.\n\nType STATUS anytime to check.`, buttons: [A.sire, A.menu, A.done] }; break;
        case 'JB': msg = { text: `Thanks, ${n}. Your reference is *${r}*. HR shares your CV with the ${a.area} head this week. If there's a fit, we'll call you within 7 days.`, buttons: [A.menu, A.done] }; break;
        case 'LR': msg = { text: a.slot && a.slot !== 'None of these work' ? `You're booked, ${n}: campus visit ${a.slot}, SIRE, Ambli. A counsellor will also call you within 2 working days. Your reference is *${r}*.` : `Thanks, ${n}. A SIRE counsellor will call you within 2 working days. Your reference is *${r}*.`, buttons: [A.menu, A.done] }; break;
        case 'CP': msg = { text: `Welcome aboard, ${n}. Your reference is *${r}*. A Relationship Manager will call you within 2 working days and share brochures and creatives for your network. You earn a payout on every successful booking.`, buttons: [A.menu, A.done] }; break;
        case 'SP': msg = { text: `Thanks, ${n}. Your reference is *${r}*. The ${a.team || 'partnerships'} team reviews new partners every week and will message you after review. For vendors, empanelment then runs a site audit and issues a vendor code.`, buttons: [A.menu, A.done] }; break;
        case 'LD': msg = { text: `Thanks, ${n}. Your reference is *${r}*. Our Land Acquisition team reviews every proposal and will call you within 3 working days.`, buttons: [A.menu, A.done] }; break;
        case 'IV': msg = { text: `Thanks, ${n}. Your reference is *${r}*. Our Fund team will call you within 2 working days.`, buttons: [A.menu, A.done] }; break;
        case 'BY': msg = { text: `Thanks, ${n}. Our sales team will call you within 1 working day. Your reference is *${r}*.`, buttons: [A.menu, A.done] }; break;
        case 'EV': msg = { text: `You're registered, ${n}. See you on ${a.ev.date} at ${a.ev.venue}. We'll remind you a day before.`, buttons: [A.menu, A.done] }; break;
        case 'TK': msg = { text: `Thanks, ${n}. A team member will reply within 1 working day.`, buttons: [A.menu, A.done] }; break;
        case 'GR': {
          const L = C.links;
          const text = [`Thanks, ${n}! Your reference is *${r}*.`,
            L.rosOpportunities ? `See the *${a.area}* opportunities on R, the Real Estate OS:\n${L.rosOpportunities}` : `Our ${a.area} team will share the right opportunities with you here.`,
            L.rApp ? 'Join the R app to apply, get updates and track your application.' : ''].filter(Boolean).join('\n\n');
          msg = L.rApp ? { text, cta: { label: 'Join the R app', url: L.rApp } } : { text, buttons: [A.menu, A.done] };
          break;
        }
        default: msg = { text: 'Thanks!', buttons: [A.menu, A.done] };
      }
      const team = S.path === 'IN' || S.path === 'JB' || S.path === 'GR' ? a.area : S.path === 'SP' ? a.team : C.TEAMS[S.path];
      const primary = { IN: a.area, JB: a.area, LR: a.interest, CP: a.zone, SP: a.cat, LD: [a.role, a.deal].filter(Boolean).join(', '), IV: a.type, BY: a.need, EV: a.ev && a.ev.full, TK: a.q, GR: a.area }[S.path] || '';
      effect({
        type: 'request', ref: r, path: S.path, pathLabel: C.PATH_LABELS[S.path] || S.path,
        team: team || '', primary,
        details: detailLines(S).map(([k, v]) => `${k}: ${v}`).join('\n'),
        documentLink: a.cvLink || a.profileLink || '',
        location: a.locLink ? `${a.loc} (${a.locLink})` : a.loc || '',
        answers: a,
      });
      if (S.path === 'EV') S.evRegs = [...(S.evRegs || []).filter((x) => x.id !== a.ev.id), { id: a.ev.id, at: a.ev.at, reminded: false }];
      if (S.path === 'TK') effect({ type: 'inbox', text: `[${r}] ${a.q} (reach via: ${a.how})` });
      S.step = 'CONFIRM'; S.hist = []; S.resume = null;
      bot(finalize(msg, 'CONFIRM'));
    }
    function status() {
      const reqs = requestsFor(S.phone).filter((x) => x.path !== 'EV');
      if (!reqs.length) return botRaw({ text: 'You have no requests yet. Type MENU to start.' });
      botRaw({ text: 'Your requests:\n\n' + reqs.map((x) => `*${x.ref}* · ${x.what}\nStatus: ${x.status || 'New'}`).join('\n\n'), buttons: [A.menu, A.done] });
      if (!isPathStep(S)) S.step = 'CONFIRM';
    }
    function handover() {
      S.handover = true;
      effect({ type: 'inbox', text: '[Asked to talk to a person]' });
      botRaw({ text: 'Connecting you with our team. A team member will reply here within 1 working day.' });
    }
    function miss() {
      S.misses++;
      if (S.misses >= 2) {
        S.resume = S.step; S.misses = 0;
        return botRaw({ text: "Sorry, I didn't get that. Would you like a person to help?", buttons: [A.talk, A.menu] });
      }
      botRaw({ text: 'Please tap one of the options above.' });
      const m = render(S, S.step);
      if (m) bot(m);
    }
    // GEN-RE: the welcome goes straight into the first question (no Start tap), so people land in the form.
    function welcome() {
      if (!C.startPath || S.door === 'web') return ask('WELCOME');
      const w = STEPS.WELCOME.msg(S);
      S.consentAt = S.consentAt || ts; S.step = null;
      botRaw({ text: w.text, image: w.image });
      startPath(C.startPath);
    }
    function under18Reply(first) {
      const text = first
        ? 'Thanks for your interest! Our internships and programmes are for people 18 and older. Our open events are a great place to start.'
        : 'Our open events are a great place to start.';
      botRaw(C.links.eventsPage ? { text, cta: { label: 'See events', url: C.links.eventsPage } } : { text });
    }
    function welcomeBack() {
      S.handover = false;
      const reqs = requestsFor(S.phone).filter((x) => x.path !== 'EV');
      if (isPathStep(S)) {
        S.resume = S.step;
        const n = remainingSteps(S);
        return botRaw({ text: `Welcome back, ${firstName()}. You're ${n} step${n > 1 ? 's' : ''} from done.`, buttons: [A.cont, A.over] });
      }
      if (reqs.length) {
        const x = reqs[reqs.length - 1];
        S.step = null;
        return botRaw({ text: `Welcome back, ${firstName()}. *${x.ref}* is ${(x.status || 'New').toLowerCase()}.`, buttons: [A.status, A.menu, A.talk] });
      }
      ask('MENU');
    }

    const x = { ask, next, finish, afterName, confirm, startPath, bot: botRaw, effect };

    function answer(step, i) {
      const M = STEPS[step];
      const qStep = step === 'OTHER' && S.otherFor ? S.otherFor : step; // log a typed "Others" answer under its question
      const shown = render(S, qStep);
      effect({
        type: 'response', path: S.path || '', step: qStep, question: STEPS[qStep].q || (shown ? shown.text.split('\n')[0] : qStep),
        answer: i.row ? i.row.t : i.value, inputType: i.via || i.kind, link: i.link || '',
      });
      M.on(S, i, x);
    }

    function doAction(id) {
      switch (id) {
        case 'start': S.consentAt = S.consentAt || ts; S.step = null; return C.startPath && S.door !== 'web' ? startPath(C.startPath) : ask('MENU');
        case 'under18': S.under18 = true; S.step = null; S.path = null; return under18Reply(true);
        case 'menu': S.handover = false; return ask('MENU');
        case 'done': S.step = null; S.path = null; return botRaw({ text: 'Thanks! Type MENU anytime to start again.' });
        case 'sire': return startPath('LR');
        case 'status': return status();
        case 'talk': return startPath('TK');
        case 'continue': {
          const r = S.resume || (isPathStep(S) ? S.step : null);
          S.resume = null;
          return r ? ask(r, false) : ask('MENU');
        }
        case 'startover': S.a = {}; S.path = null; S.resume = null; return ask('MENU');
        case 'leave_yes': S.handover = false; S.path = null; S.resume = null; return ask('MENU');
        case 'leave_no': { const r = S.resume || S.step; S.resume = null; return r ? ask(r, false) : ask('MENU'); }
        default: return ask('MENU');
      }
    }

    // A tapped (or typed-and-matched) choice id: a:action, b:STEP:index, l:STEP:rowId
    function choose(id, via) {
      if (id.startsWith('a:')) return doAction(id.slice(2));
      const m = /^([bl]):([A-Z_]+):(.+)$/.exec(id);
      if (!m) return miss();
      const [, kind, step, key] = m;
      if (step !== S.step || !STEPS[step]?.on) {
        // An old button from an earlier question.
        const cur = render(S, S.step);
        if (cur) {
          botRaw({ text: 'That was for an earlier question. Please answer this one:' });
          return bot(cur);
        }
        return S.consentAt ? ask('MENU') : welcome();
      }
      const shown = render(S, step);
      const title = kind === 'b' ? shown.buttons?.[Number(key)]?.title
        : shown.list?.sections.flatMap((s) => s.rows).find((r) => r.id === id)?.title;
      if (title !== undefined && isOther(step, title)) { S.otherFor = step; return ask('OTHER'); }
      if (kind === 'b') {
        const b = shown.buttons?.[Number(key)];
        if (!b) return miss();
        return answer(step, { kind: 'button', value: b.title, via });
      }
      const row = shown.list?.sections.flatMap((s) => s.rows).find((r) => r.id === id);
      if (!row) return miss();
      if (row._row.btn) return answer(step, { kind: 'list', value: row._row.t, via }); // a button question shown as a list
      return answer(step, { kind: 'list', value: row._row.id, row: row._row, via });
    }

    function matchTyped(text) {
      const choices = S.lastChoices || [];
      if (!choices.length) return null;
      const num = /^\s*(\d{1,2})\s*[.)]?\s*$/.exec(text);
      if (num) return choices[Number(num[1]) - 1] || null;
      const n = normText(text);
      if (!n) return null;
      const exact = choices.find((c) => normText(c.title) === n);
      if (exact) return exact;
      if (n.length >= 3) {
        const partial = choices.filter((c) => normText(c.title).includes(n));
        if (partial.length === 1) return partial[0];
      }
      return null;
    }

    // ---------------- routing (same order as the prototype) ----------------
    const t = input.kind === 'text' ? String(input.value || '').trim() : '';
    const u = t.toUpperCase();

    // Demo / re-entry: GENRE (or GEN-RE) shows the GEN-RE welcome again, even for people who already used the bot
    if (/^\/?GEN-?RE$/.test(u)) { S.door = 'qr'; S.under18 = false; S.path = null; S.a = {}; S.handover = false; S.step = null; welcome(); return { S, out, effects }; }

    if (input.kind === 'text') {
      if (!S.consentAt && !S.step && !S.door) S.door = detectDoor(C, t);
      if (u === 'STOP') {
        S.stopped = true;
        effect({ type: 'opt_out' });
        botRaw({ text: "You won't get invites or updates from us. Requests you've already sent continue. Type START to turn updates back on." });
        return { S, out, effects };
      }
      if (u === 'START' && S.stopped) {
        S.stopped = false;
        botRaw({ text: 'Updates are back on. Type MENU to see options.' });
        return { S, out, effects };
      }
      if (u === 'STATUS' || u === '/STATUS') { status(); return { S, out, effects }; }
      if (u === 'HELP' || u === '/HELP') { handover(); return { S, out, effects }; }
      if (u === '/EVENTS') { startPath('EV'); return { S, out, effects }; }
      if (u === 'BACK') {
        const prev = S.hist.pop();
        if (prev) ask(prev, false);
        else botRaw({ text: "There's nothing to go back to. Type MENU to see options." });
        return { S, out, effects };
      }
      const greeting = /^(hi+|hello|hey|hii+)\b/i.test(t);
      if (u === 'MENU' || u === '/MENU' || (greeting && S.step && S.step !== 'WELCOME' && !returning)) {
        if (isPathStep(S)) {
          S.resume = S.step;
          botRaw({ text: 'Leave this and go to the menu?', buttons: [A.yes, A.no] });
          return { S, out, effects };
        }
        S.handover = false;
        ask('MENU');
        return { S, out, effects };
      }
      if (S.handover) { effect({ type: 'inbox', text: t }); return { S, out, effects }; }
      if (returning && S.consentAt && (greeting || !S.step || S.step === 'CONFIRM')) { welcomeBack(); return { S, out, effects }; }
      if (!S.step) {
        if (S.consentAt) welcomeBack();
        else welcome();
        return { S, out, effects };
      }
      if (S.step === 'MENU') {
        const k = KEYWORDS.find(([re]) => re.test(t));
        if (k) { effect({ type: 'response', path: '', step: 'MENU', question: 'What are you looking for?', answer: C.PATH_LABELS[k[1]], inputType: 'typed' }); startPath(k[1]); return { S, out, effects }; }
      }
      const M = STEPS[S.step];
      if (M && M.text) {
        if (t.length < 2) { miss(); return { S, out, effects }; }
        answer(S.step, { kind: 'text', value: t.slice(0, 500), via: 'typed' });
        return { S, out, effects };
      }
      const c = matchTyped(t);
      if (c) { choose(c.id, 'typed'); return { S, out, effects }; }
      miss();
      return { S, out, effects };
    }

    if (input.kind === 'button' || input.kind === 'list') {
      if (!S.consentAt && !S.door && input.id === 'a:start') S.door = 'invite';
      choose(input.id || '', input.kind);
      return { S, out, effects };
    }

    const M = S.step ? STEPS[S.step] : null;
    if (input.kind === 'doc') {
      if (S.handover) { effect({ type: 'inbox', text: `[Document] ${input.value}`, link: input.link || '' }); return { S, out, effects }; }
      if (M && M.doc) answer(S.step, input);
      else botRaw({ text: "Thanks, we've got that. Please tap one of the options above, or type MENU." });
      return { S, out, effects };
    }
    if (input.kind === 'image') {
      if (S.handover) { effect({ type: 'inbox', text: '[Image]', link: input.link || '' }); return { S, out, effects }; }
      if (M && M.doc) botRaw({ text: 'Please send it as a PDF document: tap 📎, then Document.' });
      else botRaw({ text: "Thanks, we've got that. Please tap one of the options above, or type MENU." });
      return { S, out, effects };
    }
    if (input.kind === 'location') {
      if (S.handover) { effect({ type: 'inbox', text: `[Location] ${input.label || ''}`, link: input.link || '' }); return { S, out, effects }; }
      if (M && M.loc) answer(S.step, input);
      else botRaw({ text: 'Thanks. Please tap one of the options above, or type MENU.' });
      return { S, out, effects };
    }
    // voice notes, stickers, contacts, etc.
    if (S.handover) { effect({ type: 'inbox', text: `[${input.kind}]` }); return { S, out, effects }; }
    if (S.step && render(S, S.step)) miss();
    else if (!S.consentAt) welcome();
    else botRaw({ text: 'Please tap one of the options above, or type MENU.' });
    return { S, out, effects };
  }

  /** Reminder after silence ("You're 2 steps from done"). Returns null if none is due. */
  function nudge(S0, now = new Date()) {
    const S = { ...blankState(S0.phone), ...structuredClone(S0) };
    if (!S.consentAt || S.handover || S.under18 || !isPathStep(S)) return null;
    const idle = now.getTime() - S.lastInboundMs;
    if (idle < C.nudgeAfterMinutes * 60e3 || idle > 23 * 3600e3) return null; // only inside WhatsApp's free 24h window
    if (S.nudgedFor === S.step) return null;
    S.nudgedFor = S.step;
    S.resume = S.step;
    const n = remainingSteps(S);
    const msg = { text: `You're ${n} step${n > 1 ? 's' : ''} from done.`, buttons: [A.cont, A.over] };
    S.lastChoices = msg.buttons;
    return { S, out: [msg] };
  }

  /**
   * Event reminders due in the 24h before a registered event. Returns null if none.
   * `inWindow` = still inside WhatsApp's free 24h window (free text); otherwise a template is needed.
   */
  function eventReminders(S0, now = new Date()) {
    const S = { ...blankState(S0.phone), ...structuredClone(S0) };
    if (S.stopped) return null;
    const nowMs = now.getTime();
    const due = [];
    for (const r of S.evRegs) {
      const ev = C.EVENTS.find((e) => e.id === r.id);
      const startMs = eventStartMs(r.at || ev?.at);
      if (r.reminded || !ev || !startMs || nowMs >= startMs || startMs - nowMs > 24 * 3600e3) continue;
      r.reminded = true;
      due.push(ev);
    }
    if (!due.length) return null;
    const inWindow = nowMs - S.lastInboundMs < 23.5 * 3600e3;
    const name = S.name || (S.profile || '').split(' ')[0] || 'there';
    // Same event card as EV_REG in the prototype, with its usual "Back to menu / All done" buttons.
    const out = due.map((ev) => ({ text: `Hi ${name}, a reminder that you're registered for:\n\n*${ev.full}*\n${ev.date}, ${ev.time}\n${ev.venue}\n\nSee you there!`, buttons: [A.menu, A.done] }));
    S.lastChoices = out.at(-1).buttons;
    return { S, out, due, inWindow, name };
  }

  return { handle, nudge, eventReminders, render, STEPS, PATH_FIRST, ACTIONS: A };
}

// ponytail: fixed +05:30 offset (IST has no DST); use a tz library if events move to other zones.
const eventStartMs = (at) => (at ? Date.parse(`${at}:00+05:30`) || 0 : 0);

function detectDoor(C, text) {
  for (const d of C.doors) if (d.match.test(text)) return d.id;
  return C.defaultDoor;
}

/** Check every static list and button against WhatsApp's limits. */
function validateContent(C) {
  const errs = [];
  const len = (s) => [...String(s || '')].length;
  const rows = (name, list) => list.forEach((r) => {
    if (len(r.t) > 24) errs.push(`${name}: "${r.t}" is ${len(r.t)} chars (max 24)`);
    if (len(r.d) > 72) errs.push(`${name}: description of "${r.t}" is ${len(r.d)} chars (max 72)`);
    if (!/^[A-Za-z0-9_]+$/.test(r.id)) errs.push(`${name}: id "${r.id}" must be letters, digits or _`);
  });
  rows('DOMAINS', C.DOMAINS); rows('SUPPLY', C.SUPPLY); rows('LEARN', C.LEARN); rows('SLOTS', C.SLOTS);
  rows('ZONES', C.ZONES); rows('INV', C.INV); rows('BUY', C.BUY); rows('DEV_DEALS', C.DEV_DEALS);
  rows('EVENTS', [...C.EVENTS, C.EVENTS_NOTIFY]);
  C.EVENTS.forEach((e) => { if (!eventStartMs(e.at)) errs.push(`EVENTS: "${e.t}" needs at: 'YYYY-MM-DDTHH:MM' (got "${e.at}")`); });
  C.MENU.forEach((s) => rows('MENU', s.rows));
  const total = (name, n) => { if (n > 10) errs.push(`${name} has ${n} rows (WhatsApp allows 10)`); };
  total('MENU', C.MENU.reduce((n, s) => n + s.rows.length, 0));
  rows('OTHER', [C.OTHER]);
  // +1: these lists also show the "Others" row
  total('DOMAINS', C.DOMAINS.length + 1); total('SUPPLY', C.SUPPLY.length); total('LEARN', C.LEARN.length + 1);
  total('ZONES', C.ZONES.length); total('EVENTS', C.EVENTS.length + 1);
  total('INV', C.INV.length + 1); total('BUY', C.BUY.length + 1); total('DEV_DEALS', C.DEV_DEALS.length + 1);
  if (errs.length) throw new Error('Invalid content:\n - ' + errs.join('\n - '));
}

module.exports = { createEngine, validateContent, blankState, detectDoor };
