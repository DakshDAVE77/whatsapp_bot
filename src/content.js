// =====================================================================
//  EDIT THIS FILE: everything the bot says and every list it shows.
//  Ported from "GEN-RE WhatsApp Bot Prototype.html" (the final spec).
//  WhatsApp limits: button title 20 chars, list row title 24, row
//  description 72, list/section title 24, header/footer 60, max 3
//  buttons, max 10 list rows in total. `npm test` checks all of this.
// =====================================================================

module.exports = {
  business: 'Shivalik Group',
  timeZone: 'Asia/Kolkata',
  defaultCountryCode: '91',

  // Public HTTPS links (leave '' to skip).
  links: {
    welcomeImage: '', // JPG/PNG shown above the welcome message (e.g. the GEN-RE "How to Enter Real Estate" card)
    privacy: 'shivalikgroup.com/privacy-policy',
    eventsPage: 'https://shivalik.institute', // "See events" button for under-18s
    brochurePdf: '', // SIRE Course Brochure PDF, sent on "Send details"
    brochureName: 'SIRE Course Brochure.pdf',
    rosOpportunities: '', // R (Real Estate OS) opportunities page, sent at the end of the GEN-RE flow
    rApp: '', // R app sign-up / download link (shown as the "Join the R app" button)
  },

  // Paid invite template you send first to people on the Contacts tab (see SETUP.md for the exact text).
  // Its quick-reply button carries this payload, so tapping it works like the welcome's Start.
  invite: {
    templateName: 'genre_welcome',
    languageCode: 'en',
    headerImage: '', // set if the template has an IMAGE header (public JPG/PNG link)
    startPayload: 'a:start',
  },

  // How the first message tells us where someone came from (prefilled wa.me text).
  doors: [
    { id: 'web', match: /work at shivalik|shivalik group website|from your website/i },
    { id: 'comm', match: /attended gen-?re/i },
    { id: 'qr', match: /gen-?re/i },
  ],
  defaultDoor: 'qr',

  // Reminders and returning visitors
  nudgeAfterMinutes: 120, // "You're 2 steps from done" after this much silence (once per step)
  returnAfterHours: 12, // a "Hi" after this long counts as coming back

  // Reference numbers: IN-0001, JB-0001 ... (per path, continue from the sheet)
  refStart: 1,

  // First question of the GEN-RE flow, shown above the domain list.
  domainIntro: '20% of the people who attended GEN-RE selected Sales as their domain.',
  domainQuestion: 'What is your domain?',

  // GEN-RE "Opportunity" domains (whiteboard). Max 10 rows.
  DOMAINS: [
    { id: 'sales', t: 'Sales', d: 'Selling homes, offices and plots; channel partners' },
    { id: 'mkt', t: 'Marketing & Writing', d: 'Brand, content, writing, digital, PR, events' },
    { id: 'cap', t: 'Capital', d: 'Fund, investments, project finance, investor relations' },
    { id: 'tech', t: 'Technology', d: 'R (Real Estate OS), product, data, AI, automation' },
    { id: 'land', t: 'Land / BD', d: 'Land deals, business development, developer partnerships' },
    { id: 'cons', t: 'Construction', d: 'Site execution, project management, procurement' },
    { id: 'legal', t: 'Compliance & Legal', d: 'Title checks, approvals, RERA, documentation' },
    { id: 'asset', t: 'Asset Management', d: 'Leasing, facility and asset management' },
    { id: 'furn', t: 'Furniture', d: 'Furniture, interiors and fit-outs' },
  ],

  // Added as the last choice on every question step marked `other: true` in engine.js.
  // Tapping it asks the person to type their own answer. Lists using it must stay at 9 rows or fewer.
  OTHER: { id: 'other', t: 'Others', d: 'Type your own answer' },
  otherPrompt: 'Please type your answer.',

  // GEN-RE demo flow: "Start" goes straight to these questions instead of the menu
  // (set startPath to '' to show the full menu again). The website door always gets the menu.
  startPath: 'GR',
  GR_WANT: [
    { id: 'in', t: 'Internship', d: 'For students and fresh graduates' },
    { id: 'jb', t: 'Job', d: 'Full-time roles' },
    { id: 'lr', t: 'Learn real estate', d: 'Courses and masterclasses at SIRE' },
    { id: 'pt', t: 'Partner with us', d: 'Business, supply, land or investment' },
  ],

  MENU: [
    { title: 'Career and learning', rows: [
      { id: 'IN', t: 'Internship', d: 'For students and fresh graduates' },
      { id: 'JB', t: 'Job', d: 'Full-time roles across Shivalik Group' },
      { id: 'LR', t: 'Learn real estate', d: 'Courses, masterclasses and campus visits at SIRE' } ] },
    { title: 'Work with us', rows: [
      { id: 'CP', t: 'Become channel partner', d: 'Refer home buyers, earn on every booking' },
      { id: 'SP', t: 'Supply or service', d: 'Contractors, suppliers, consultants, agencies, tech, creators' },
      { id: 'LD', t: 'Land or project', d: 'Landowners, brokers, developers' },
      { id: 'IV', t: 'Invest with us', d: 'Investors, family offices, wealth distributors' } ] },
    { title: 'Something else', rows: [
      { id: 'BY', t: 'Buy or lease property', d: 'Homes, offices, shops, plots, farmland' },
      { id: 'EV', t: 'Upcoming events', d: 'Register in one tap' },
      { id: 'TK', t: 'Talk to a person', d: 'Anything else, a person replies' } ] },
  ],

  SUPPLY: [
    { id: 'civil', t: 'Civil or MEP contractor', d: 'Civil, electrical, plumbing, HVAC, fire, facade, finishing', team: 'Construction & Projects' },
    { id: 'mat', t: 'Materials and products', d: 'Building materials, fittings, fixtures, furniture', team: 'Materials & Supply Chain' },
    { id: 'arch', t: 'Architecture and design', d: 'Architects, interior designers, landscape, structural', team: 'Architecture & Design' },
    { id: 'pmc', t: 'Project management', d: 'PMC, quantity surveying, site supervision', team: 'Construction & Projects' },
    { id: 'legal', t: 'Legal, RERA, approvals', d: 'Title, documentation, RERA, government liaison', team: 'Planning, Approvals & Legal' },
    { id: 'ca', t: 'CA and finance', d: 'Audit, tax, accounts, project finance advisory', team: 'Finance & Investment' },
    { id: 'mktg', t: 'Marketing and media', d: 'Agencies, PR, production, creators and influencers', team: 'Marketing & Media' },
    { id: 'tech', t: 'Technology', d: 'Software, PropTech, AI, automation, smart buildings', team: 'Technology & PropTech' },
    { id: 'fm', t: 'Facility management', d: 'Security, housekeeping, maintenance, society operations', team: 'Property & Asset Management' },
    { id: 'other', t: 'Something else', d: 'Tell us what you offer', team: 'Shivalik' },
  ],

  // `at` = start time in Asia/Kolkata; the bot sends a reminder in the 24h before it.
  // Max 4 upcoming events + "Tell me about new events" (10 rows total allowed).
  EVENTS: [
    { id: 'rev', at: '2026-12-05T16:00', t: 'Real Estate ni Vaato', d: 'Sat 5 Dec · 4 to 6 PM · SIRE, Ambli', date: 'Sat 5 Dec', time: '4 to 6 PM', venue: 'SIRE, Ambli', full: 'Real Estate ni Vaato' },
    { id: 'rwc', at: '2026-12-08T11:00', t: 'Writers & Creators Meet', d: 'Tue 8 Dec · 11 AM · SIRE, Ambli', date: 'Tue 8 Dec', time: '11 AM', venue: 'SIRE, Ambli', full: 'R Writers & Content Creators Meet' },
    { id: 'mc', at: '2026-12-09T09:00', t: 'Land Markets Masterclass', d: 'Wed 9 Dec · 9 AM to 12 PM · SIRE, Ambli', date: 'Wed 9 Dec', time: '9 AM to 12 PM', venue: 'SIRE, Ambli', full: 'Masterclass: The Future of Land Markets' },
    { id: 'genre', at: '2027-01-09T16:00', t: 'GEN-RE', d: 'Sat 9 Jan 2027 · 4 to 6 PM · SIRE, Ambli', date: 'Sat 9 Jan', time: '4 to 6 PM', venue: 'SIRE, Ambli', full: 'GEN-RE' },
  ],
  // "We'll remind you a day before" (prototype, event confirmation). Inside WhatsApp's 24h window the bot sends
  // the reminder as a free message; outside it, it sends this approved Utility template (exact text in SETUP.md).
  // Set templateName to '' to skip reminders for people outside the window.
  eventReminder: { templateName: 'genre_event_reminder', languageCode: 'en' },
  EVENTS_NOTIFY: { id: 'notify', t: 'Tell me about new events', d: 'Get invites here on WhatsApp' },

  LEARN: [
    { id: 'jre', t: 'Journey of Real Estate', d: 'Course at SIRE' },
    { id: 'lre', t: 'Land in Real Estate', d: 'Course at SIRE' },
    { id: 'stre', t: 'Sales & Transactions', d: 'Sales and Transactions in Real Estate' },
    { id: 'pgp', t: 'Professional Growth', d: 'Professional Growth Program in Real Estate' },
    { id: 'mc', t: 'Masterclasses', d: 'Expert sessions at SIRE' },
    { id: 'visit', t: 'Visit the campus', d: 'Billionaire Street, Ambli' },
    { id: 'help', t: 'Help me choose', d: 'A counsellor calls you' },
  ],

  // Campus visit slots (replace with real slots from R Events).
  SLOTS: [
    { id: 's1', t: 'Sat, 3 to 5 PM', d: 'Campus visit' },
    { id: 's2', t: 'Sun, 11 AM to 1 PM', d: 'Campus visit' },
    { id: 's3', t: 'None of these work', d: 'A counsellor calls to fix a time' },
  ],

  ZONES: [
    { id: 'west', t: 'West Ahmedabad', d: 'SG Highway, Bopal, Shela, Satellite, Thaltej, Ambli' },
    { id: 'central', t: 'Central and East Ahd', d: 'Paldi, Navrangpura, Maninagar and nearby' },
    { id: 'gift', t: 'Gandhinagar, GIFT City', d: '' },
    { id: 'rajkot', t: 'Rajkot', d: '' }, { id: 'surat', t: 'Surat', d: '' }, { id: 'mumbai', t: 'Mumbai', d: '' },
    { id: 'nri', t: 'NRIs abroad', d: 'Buyers living outside India' }, { id: 'other', t: 'Other city', d: '' },
  ],
  INV: [
    { id: 'ind', t: 'Individual investor', d: '' }, { id: 'nri', t: 'NRI investor', d: '' }, { id: 'fo', t: 'Family office', d: '' },
    { id: 'ifa', t: 'Wealth distributor / IFA', d: '' }, { id: 'inst', t: 'Institution or company', d: '' },
  ],
  BUY: [
    { id: 'home', t: 'Home', d: 'Apartments and villas' }, { id: 'office', t: 'Office or shop', d: 'Buy commercial space' },
    { id: 'plot', t: 'Plot or farmland', d: '' }, { id: 'lease', t: 'Lease office space', d: 'For companies leasing commercial space' },
  ],
  DEV_DEALS: [
    { id: 'jd', t: 'Joint development', d: '' }, { id: 'eq', t: 'Equity venture', d: '' },
    { id: 'dm', t: 'Development management', d: '' }, { id: 'ns', t: 'Not sure yet', d: '' },
  ],

  // Which team each request goes to (used for the team tabs in the sheet).
  TEAMS: {
    LD: 'Land Acquisition', IV: 'Fund', BY: 'Sales', CP: 'Channel Partners',
    LR: 'SIRE', EV: 'Events', TK: 'Support', GR: 'GEN-RE',
  },

  PATH_LABELS: {
    IN: 'Internship', JB: 'Job', LR: 'Learn real estate', CP: 'Channel partner', SP: 'Supply or service',
    LD: 'Land or project', IV: 'Invest with us', BY: 'Buy or lease', EV: 'Event registration', TK: 'Talk to a person',
    GR: 'GEN-RE opportunity',
  },

  // Step counts used for "You're N steps from done".
  PATH_STEPS: { IN: 5, JB: 4, SP: 4, LD: 5, CP: 3, LR: 2, IV: 2, BY: 2, EV: 2, TK: 2, GR: 3 },
};
