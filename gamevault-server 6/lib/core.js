/* ══════════════════════════════════════════════════════════════════════
   GAMEVAULT CORE: every rule of the site in one place.
   The server runs this to enforce permissions (nothing the browser says is trusted).
   The standalone HTML file runs the same code locally as an offline demo.
   Ops take (db, actor, args) and return { ok, msg, err, reply, data, client, kick }.
   ══════════════════════════════════════════════════════════════════════ */
(function (root) {
  'use strict';

  const RANKS = {
    member:     { lvl:0, label:'Member',     short:'',         color:'#94a3b8', bg:'#1a1e28', border:'#2a2f3d' },
    helper:     { lvl:0.3, label:'Helper',   short:'HELPER',   color:'#4ade80', bg:'#0f2e1c', border:'#15803d', desc:'Helps players and answers questions; listed with the staff team' },
    trialmod:   { lvl:0.6, label:'Trial Moderator', short:'TRIAL', color:'#22d3ee', bg:'#0c2a33', border:'#0e7490', desc:'Report queue, warn, mute (up to 1 hour), delete chat messages' },
    mod:        { lvl:1, label:'Moderator',  short:'MOD',      color:'#60a5fa', bg:'#1e3a5f', border:'#1d4ed8', desc:'Queue, chat moderation, warn / unwarn, mute, kick, ban' },
    headmod:    { lvl:1.5, label:'Head Moderator', short:'HEAD MOD', color:'#818cf8', bg:'#1e1b4b', border:'#4338ca', desc:'Everything a Moderator can do, plus hosting Trials and Ride Alongs' },
    admin:      { lvl:2, label:'Admin',      short:'ADMIN',    color:'#f87171', bg:'#3b1515', border:'#b91c1c', desc:'Unban, permanent bans, settings, announcements, gift perks' },
    superadmin: { lvl:3, label:'Superadmin', short:'SUPER',    color:'#fbbf24', bg:'#3b2a07', border:'#b45309', desc:'Lockdown, give ranks up to Admin' },
    coowner:    { lvl:4, label:'Co-Owner',   short:'CO-OWNER', color:'#e879f9', bg:'#3b0d3f', border:'#a21caf', desc:'Give ranks up to Superadmin, manage staff' },
    owner:      { lvl:5, label:'Owner',      short:'OWNER',    color:'#a78bfa', bg:'#2d1b69', border:'#6d28d9', desc:'Everything, incl. Co-Owners, access codes and data (account only, no code)' },
  };
  const RANK_ORDER = ['member', 'helper', 'trialmod', 'mod', 'headmod', 'admin', 'superadmin', 'coowner', 'owner'];
  const PERMS = {
    queue:0.6, warn:0.6, mute:0.6, chatDelete:0.6, viewStaff:0.6,          // Trial Moderator and up
    unwarn:1, remove:1, ban:1, kick:1, clearChat:1, slow:1,
    unban:2, permban:2, settings:2, clearLog:2, announce:2, gift:2,
    lockdown:3, rank:3, staff:4, codes:5, reset:5,
  };
  const LOCK_AREAS = [['chat', 'Chat', 'Only staff can send messages'], ['reviews', 'Reviews & reports', 'No new reviews or reports'], ['signups', 'Sign-ups', 'No new accounts can be created'], ['games', 'Games', 'Members can’t launch games']];
  const DEFAULT_SETTINGS = { aiFilter:true, spam:true, bot:true, links:true, alerts:true, autoBan:true, profanity:0.6, autoBanAt:5, botLimit:3 };
  const ANN_KINDS = { info:{ label:'News', icon:'📣', color:'#60a5fa' }, update:{ label:'Update', icon:'✨', color:'#a78bfa' }, event:{ label:'Event', icon:'🎉', color:'#22c55e' }, warning:{ label:'Important', icon:'⚠️', color:'#f59e0b' } };
  const AV_OPTS = {
    skin:      ['#f6d3b3', '#e8b48a', '#c68642', '#a0663f', '#8d5524', '#5c3a21', '#9fd3a3', '#a5b4fc'],
    hair:      ['short', 'long', 'ponytail', 'mohawk', 'bald'],
    hairColor: ['#1c1917', '#3b2417', '#7c4a1e', '#d6a756', '#f5e6b8', '#b91c1c', '#7c3aed', '#0ea5e9', '#e5e7eb'],
    eyes:      ['#1e293b', '#1d4ed8', '#15803d', '#92400e', '#7c3aed'],
    shirt:     ['#2563eb', '#dc2626', '#16a34a', '#7c3aed', '#f59e0b', '#0f766e', '#334155', '#f8fafc', '#db2777', '#111827'],
    pants:     ['#2f3542', '#1e3a8a', '#3f2a1a', '#4d7c0f', '#111827', '#9ca3af'],
    boots:     ['#4a3222', '#111827', '#78350f', '#64748b'],
    cape:      ['none', '#b91c1c', '#1e3a8a', '#7c3aed', '#15803d', '#111827', '#f59e0b', '#f8fafc'],
    hat:       ['none', 'hood', 'crown', 'wizard', 'cap'],
  };
  const AV_DEFAULT = { skin:'#e8b48a', hair:'short', hairColor:'#3b2417', eyes:'#1e293b', shirt:'#2563eb', pants:'#2f3542', boots:'#4a3222', cape:'#b91c1c', hat:'none' };
  const CMDS = [
    { n:'help',     lvl:0, a:'',                          d:'List the commands you can use' },
    { n:'me',       lvl:0, a:'<action>',                  d:'Describe an action, e.g. /me waves' },
    { n:'roll',     lvl:0, a:'[max]',                     d:'Roll a number (default 1–100)' },
    { n:'flip',     lvl:0, a:'',                          d:'Flip a coin' },
    { n:'whois',    lvl:0, a:'<name>',                    d:'Show a member’s profile' },
    { n:'stats',    lvl:0, a:'',                          d:'Your stats' },
    { n:'staff',    lvl:0, a:'',                          d:'List the staff team' },
    { n:'online',   lvl:0, a:'',                          d:'Who is online right now' },
    { n:'news',     lvl:0, a:'',                          d:'Open the announcements' },
    { n:'avatar',   lvl:0, a:'',                          d:'Customise your hero' },
    { n:'play',     lvl:0, a:'<game>',                    d:'Launch a 3D world' },
    { n:'mute',     lvl:0.6, a:'<name> [minutes] [reason]', d:'Mute someone in chat (default 10 min; Trial Moderators up to 60)' },
    { n:'unmute',   lvl:0.6, a:'<name>',                    d:'Unmute someone' },
    { n:'warn',     lvl:0.6, a:'<name> [reason]',           d:'Give a warning (counts as a strike)' },
    { n:'unwarn',   lvl:1, a:'<name>',                    d:'Remove a warning' },
    { n:'kick',     lvl:1, a:'<name>',                    d:'Disconnect someone and sign them out' },
    { n:'ban',      lvl:1, a:'<name> [reason]',           d:'Ban a member' },
    { n:'suspend',  lvl:1, a:'<name> <time> [reason]',    d:'Suspend someone from GameVault for a while (e.g. 12h, 3d, 1w). They can’t sign in until it ends' },
    { n:'gameban',  lvl:1, a:'<name> <game|all> [time|perm] [reason]', d:'Ban someone from one game or all games (default 1 day)' },
    { n:'gameunban',lvl:1, a:'<name> [game|all]',         d:'Lift a game ban' },
    { n:'gamekick', lvl:1, a:'<name> [game]',             d:'Kick someone out of the game they’re playing' },
    { n:'clear',    lvl:1, a:'',                          d:'Clear the chat for everyone' },
    { n:'slow',     lvl:1, a:'<seconds|off>',             d:'Slow mode for members' },
    { n:'mod',      lvl:0.6, a:'',                          d:'Open the moderation panel' },
    { n:'unban',    lvl:2, a:'<name>',                    d:'Lift a ban' },
    { n:'announce', lvl:2, a:'<message>',                 d:'Post a quick announcement' },
    { n:'gift',     lvl:2, a:'<name> <perk> [days]',      d:'Gift a perk: vip, gold, rainbow, sparkle, noslow, allgames (days optional, default forever)' },
    { n:'duty',     lvl:0.3, a:'',                          d:'Start or end your staff shift (shows 🟢 On duty on the site and on Discord)' },
    { n:'tp',       lvl:0.3, a:'<name>',                    d:'Teleport to a player in your game (staff, on duty only)' },
    { n:'status',   lvl:0.3, a:'<name> <status|clear>',     d:'Give someone a status shown next to their name (Management+). Presets: vip, mvp, og, builder, artist, eventwinner, champion, creator, supporter, bughunter, or your own text' },
    { n:'mgmt',     lvl:0.3, a:'<name> <dir|chair|pres|svp|vp|shos|hos|sm|dsm|cm|dcm|mt|mi> [on|off]', d:'Give or remove a management role (opens a Management Board vote; Owners apply it straight away)' },
    { n:'rank',     lvl:2, a:'<name> <rank>',             d:'Give a rank below yours (member, helper, trialmod, mod, headmod, admin, superadmin, coowner)' },
    { n:'lockdown', lvl:3, a:'on|off [reason]',           d:'Lock or unlock the site' },
    { n:'link',     lvl:0, a:'<code>',                    d:'Link your Discord (type /link in Discord to get a code)' },
    { n:'unlink',   lvl:0, a:'',                          d:'Unlink your Discord account' },
    { n:'training', lvl:0, a:'[request|list|host all|join [role]|lock|unlock|roles|kick|announce|accept|deny|cancel] …', d:'Staff training: rank trainings (Helper Training, Trial Mod Training, Mod Training…) and management promotions' },
    { n:'startsection', lvl:0.3, a:'<intro|quiz|practice|situations|interview>', d:'Start a section of the training you\'re hosting' },
    { n:'endsection', lvl:0.3, a:'<section>',            d:'End a training section' },
    { n:'graderesults', lvl:0.3, a:'',                     d:'Open the grade panel for your training session' },
    { n:'cancel', lvl:0, a:'training',                    d:'Cancel the training session you\'re hosting (or leave it)' },
    { n:'pass',     lvl:0.3, a:'<name|#id>',              d:'Pass someone\'s training (promotes them here and on Discord)' },
    { n:'fail',     lvl:0.3, a:'<name|#id> [feedback]',   d:'Mark someone\'s training as not passed yet' },
    { n:'tc',       lvl:0, a:'',                          d:'Go to the Training Center' },
    { n:'meet',     lvl:0, a:'',                          d:'Open the Meeting Hall game (staff, management and the board)' },
    { n:'sc',       lvl:0.3, a:'<message>',                 d:'Send a message to staff chat (Helpers+ only)' },
  ];
  const STRONG = ['fuck', 'fucking', 'shit', 'bitch', 'asshole', 'cunt', 'bastard', 'motherfucker', 'kys', 'retard'];
  const MILD = ['damn', 'crap', 'idiot', 'stupid', 'moron', 'dumb', 'trash', 'garbage', 'sucks', 'hate', 'scam', 'scammers', 'jail', 'pathetic', 'loser'];
  const RESERVED = ['admin', 'owner', 'moderator', 'gamevault', 'staff', 'system', 'support'];
  const NAME_RE = /^[A-Za-z0-9_\-]{3,20}$/;
  const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|gg|io|xyz|ru|ly)\b)/i;
  const REASON_LABEL = { abuse:'Abuse', spam:'Spam', review:'Spoilers / off-topic', fraud:'Fraud' };
  const PERKS = {
    vip:      { icon:'💎', label:'VIP',            desc:'A 💎 VIP tag next to their name in chat and on their profile' },
    gold:     { icon:'🌟', label:'Gold name',      desc:'Their name shows in gold in chat' },
    rainbow:  { icon:'🌈', label:'Rainbow name',   desc:'Their name shows in rainbow colours in chat' },
    sparkle:  { icon:'✨', label:'Sparkle messages', desc:'Their chat messages get a sparkly border' },
    noslow:   { icon:'⚡', label:'Skip slow mode', desc:'Slow mode doesn’t apply to them' },
    allgames: { icon:'🎮', label:'Every game',     desc:'Every game is added to their library' },
  };
  const TICKET_CATS = { account:'🔐 Account & sign-in', bug:'🐞 Bug or problem', player:'🚩 Report a player', appeal:'⚖️ Ban or mute appeal', idea:'💡 Idea or feedback', other:'❓ Something else' };
  const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[A-Za-z]{2,24}$/;
  const cleanEmail = e => String(e || '').trim().toLowerCase().slice(0, 254);

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const key = n => String(n || '').trim().toLowerCase();
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
  const lvlOf = r => RANKS[r] ? RANKS[r].lvl : 0;
  const fmtDur = m => m >= 1440 ? `${Math.round(m / 1440)}d` : m >= 60 ? `${Math.round(m / 60)}h` : `${m}m`;
  function profanityScore(text) {
    const words = String(text).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    let s = 0; words.forEach(w => { if (STRONG.includes(w)) s += 0.45; else if (MILD.includes(w)) s += 0.2; });
    const letters = String(text).replace(/[^A-Za-z]/g, '');
    if (letters.length > 15 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7) s += 0.2;
    if (/!{3,}/.test(text)) s += 0.1;
    return Math.min(1, Math.round(s * 100) / 100);
  }
  const maskBad = t => String(t).replace(/[A-Za-z]+/g, w => STRONG.includes(w.toLowerCase()) ? w[0] + '*'.repeat(w.length - 1) : w);

  function newDb() {
    return { v:4, accounts:{}, reviews:[], reports:[], chat:[], log:[], announcements:[], lockdown:{ on:false, reason:'', by:'', at:0, areas:{ chat:true, reviews:true, signups:true, games:false } },
             slowMode:0, settings:{ ...DEFAULT_SETTINGS }, approved:0, codeOverrides:{}, stats:{ signups:[] } };
  }
  function migrate(db) {
    const d = Object.assign(newDb(), db || {});
    d.settings = Object.assign({ ...DEFAULT_SETTINGS }, d.settings || {});
    d.lockdown = Object.assign(newDb().lockdown, d.lockdown || {}); d.lockdown.areas = Object.assign(newDb().lockdown.areas, d.lockdown.areas || {});
    d.stats = Object.assign({ signups:[] }, d.stats || {});
    Object.values(d.accounts || {}).forEach(a => { if (Array.isArray(a.mgmt) && a.mgmt.length && !a.mgmt.includes('mi')) a.mgmt.push('mi'); });   // everyone in management is also a Management Intern
    Object.values(d.accounts).forEach(a => Object.assign(a, Object.assign({ rank:'member', warnings:0, violations:0, status:'active', library:[], plays:{}, best:{}, saves:{}, wishlist:[], notifs:[], annRead:[], reviewTimes:[] }, a)));
    return d;
  }

  function createCore(opt) {
    const now = opt.now || (() => Date.now());
    const uid = opt.uid || (() => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4));
    const GAMES = opt.games || [], byId = Object.fromEntries(GAMES.map(g => [g.id, g]));
    const codeHash = opt.codeHash;
    const CODE_HASHES = opt.codeHashes || {};

    /* ── who is acting ── */
    function who(db, actor) {
      const acct = actor && actor.name ? db.accounts[key(actor.name)] || null : null;
      const acctRank = acct && acct.status === 'active' ? acct.rank : 'member';
      const rank = lvlOf(actor && actor.codeRole) > lvlOf(acctRank) ? actor.codeRole : acctRank;
      return { acct, name:acct ? acct.name : null, rank, lvl:lvlOf(rank), label:acct ? acct.name : RANKS[rank].label };
    }
    const can = (w, p) => w.lvl >= PERMS[p];
    const hasPerk = (a, p) => !!(a && a.perks && a.perks[p] && (a.perks[p] === 1 || a.perks[p] > now()));
    const perksOf = a => Object.keys(PERKS).filter(p => hasPerk(a, p));
    const rankOf = (db, name) => { const a = db.accounts[key(name)]; return a && RANKS[a.rank] ? a.rank : 'member'; };
    const isMuted = a => !!a && (a.mutedUntil || 0) > now();
    const lockOn = (db, area) => !!(db.lockdown.on && (!area || db.lockdown.areas[area]));
    function log(db, w, icon, html, type) { db.log.unshift({ icon, html, actor:w ? w.label : 'System', type:type || 'mod', at:now() }); db.log = db.log.slice(0, 500); }
    function chatPush(db, m) { db.chat.push(Object.assign({ id:uid(), at:now(), type:'msg' }, m)); if (db.chat.length > 500) db.chat = db.chat.slice(-500); }
    const SHOP_ADMINS = ['gamevault', 'ethanh2905'];
    const SHOP_ITEMS = { polo:{ name:'GameVault Polo', desc:'Purple Gildan 8800 DryBlend sport shirt. Big GameVault logo on the front, GAME VAULT across the back and the logo on both sleeves.', sizes:['S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL'] } };
    const isShopAdmin = w => !!(w && w.acct && SHOP_ADMINS.includes(key(w.acct.name)));
    const shopCfg = db => { const C = db.shop || (db.shop = { open:true, price:53.5, bigExtra:4.84, payLink:'', notice:'' }); if (C.bigExtra === undefined) C.bigExtra = 4.84; if (!C.v) { if (!C.payLink) C.payLink = 'https://square.link/u/pyLxLeO0'; if (!C.payLinkBig) C.payLinkBig = 'https://square.link/u/r5urKnmd'; C.v = 2; } return C; };   // GameVault Polo Square checkouts: S–XL and 2XL–5XL
    const BIG_SIZES = ['2XL', '3XL', '4XL', '5XL'];
    const linkFor = (C, size) => (BIG_SIZES.includes(size) && C.payLinkBig) || C.payLink || '';   // 2XL and up can have their own checkout link
    const badPayLink = l => !/^https:\/\/\S+$/i.test(l) ? 'must start with https://' : /squareup\.com\/(dashboard|login)|\/dashboard\//i.test(l) ? 'is a Square dashboard page that only you can open. Use the item’s checkout link instead (Square → Payment links, it looks like https://square.link/u/…)' : '';
    const sizePrice = (C, size) => +((+C.price || 0) + (BIG_SIZES.includes(size) ? (+C.bigExtra || 0) : 0)).toFixed(2);   // 2XL and up cost a bit more to print
    function notify(db, name, icon, text) { const a = db.accounts[key(name)]; if (!a) return; a.notifs.unshift({ id:uid(), icon, text:String(text).slice(0, 200), at:now(), read:false }); a.notifs = a.notifs.slice(0, 50); }
    const E = err => ({ err });
    const OK = (msg, extra) => Object.assign({ ok:true, msg }, extra || {});
    function guard(db, w, name, perm) {
      const a = db.accounts[key(name)];
      if (!a) return [null, `No member called “${name || ''}”.`];
      if (perm && !can(w, perm)) return [null, 'Your rank can’t do that.'];
      if (w.acct && w.acct === a) return [null, 'You can’t do that to yourself.'];
      if (a.locked) return [null, `${a.name} is a protected Owner account and can’t be changed.`];
      if (w.lvl <= lvlOf(a.rank)) return [null, `${a.name} is ${RANKS[a.rank].label}; you can only act on ranks below yours.`];
      return [a, ''];
    }
    function addStrike(db, a) {
      a.violations = (a.violations || 0) + 1;
      if (db.settings.autoBan && a.status === 'active' && a.violations >= db.settings.autoBanAt && lvlOf(a.rank) === 0) {
        a.status = 'banned'; a.bannedAt = now(); a.banReason = `Auto-ban: ${a.violations} strikes`;
        log(db, null, '🤖', `<strong>${esc(a.name)}</strong> auto-banned after ${a.violations} strikes.`);
        return true;
      }
    }
    function autoModerate(db, a, text) {
      const st = db.settings;
      if (st.links && LINK_RE.test(text)) return { kind:'spam', reason:'Contains an external link' };
      if (st.aiFilter) { const s = profanityScore(text); if (s >= st.profanity) return { kind:'abuse', reason:`Profanity score ${s.toFixed(2)} (limit ${st.profanity})` }; }
      if (st.spam) { const n = t => t.toLowerCase().replace(/\s+/g, ' ').trim(); if (db.reviews.some(r => r.status !== 'removed' && n(r.text) === n(text))) return { kind:'spam', reason:'Duplicate of another review' }; }
      if (st.bot && (a.reviewTimes || []).length >= st.botLimit) return { kind:'spam', reason:`Posting too fast (${st.botLimit}+ reviews in a minute)` };
      return null;
    }
    const findGame = q => { q = String(q || '').toLowerCase().trim(); return q && (byId[q] || GAMES.find(g => g.title.toLowerCase() === q) || GAMES.find(g => g.title.toLowerCase().includes(q) || g.id.includes(q))); };
    const needAcct = w => w.acct ? '' : 'Please sign in first.';

    /* ── delete account: erase the member and everything tied to them ── */
    function purgeUser(db, name) {
      const k = key(name), is = n => !!n && key(n) === k; let n = 0;
      const drop = (arr, test) => { if (!Array.isArray(arr)) return arr; const out = arr.filter(x => !test(x)); n += arr.length - out.length; return out; };
      const DEL = 'Deleted user', re = name.length >= 2 ? new RegExp(`(^|[^A-Za-z0-9_])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'gi') : null;
      const scrub = t => typeof t === 'string' && re ? t.replace(re, (m, p1) => p1 + DEL) : t;
      // chat, staff chat, mentions in system lines
      db.chat = drop(db.chat, m => is(m.user) || is(m.to)); db.chat.forEach(m => { m.text = scrub(m.text); });
      if (db.staffChat) { db.staffChat = drop(db.staffChat, m => is(m.user)); db.staffChat.forEach(m => { m.text = scrub(m.text); }); }
      // reviews and every report on them or by them
      const revIds = new Set((db.reviews || []).filter(r => is(r.user)).map(r => r.id));
      db.reviews = drop(db.reviews, r => is(r.user)); db.reports = drop(db.reports, r => is(r.by) || revIds.has(r.reviewId));
      // support requests, staff notes
      db.tickets = drop(db.tickets, t => is(t.user) || is(t.contact)); (db.tickets || []).forEach(t => { (t.replies || []).forEach(r => { if (is(r.by)) r.by = DEL; }); });
      db.mgmtNotes = drop(db.mgmtNotes, x => is(x.by) || is(x.about)); db.ownerNotes = drop(db.ownerNotes, x => is(x.by));
      db.shirtOrders = drop(db.shirtOrders, o => is(o.user));
      // trainings and training sessions
      const T = trList(db); for (const [id, r] of Object.entries(T)) { if (is(r.user)) { delete T[id]; n++; } else if (is(r.trainerName)) { r.trainerName = DEL; } }
      for (const sx of Object.values(db.sessions || {})) {
        if (sx.trainees) for (const t of Object.keys(sx.trainees)) if (is(t)) { delete sx.trainees[t]; n++; }
        if (sx.roles) for (const t of Object.keys(sx.roles)) if (is(t)) delete sx.roles[t];
        if (is(sx.hostName)) sx.hostName = DEL;
      }
      // board, meetings
      if (Array.isArray(db.boardSeats)) db.boardSeats = db.boardSeats.filter(x => x !== k);
      db.motions = drop(db.motions, m => is(m.target)); (db.motions || []).forEach(m => { if (m.votes && m.votes[k]) delete m.votes[k]; if (is(m.by)) m.by = DEL; });
      db.meetings = drop(db.meetings, m => is(m.host) && m.status !== 'ended'); (db.meetings || []).forEach(m => {
        if (m.rsvp) delete m.rsvp[k]; m.present = (m.present || []).filter(x => !is(x)); if (is(m.host)) m.host = DEL;
        (m.agenda || []).forEach(x => { if (is(x.by)) x.by = DEL; }); (m.decisions || []).forEach(x => { if (is(x.by)) x.by = DEL; });
        (m.actions || []).forEach(x => { if (is(x.by)) x.by = DEL; if (is(x.who)) x.who = ''; });
      });
      // daily challenge, codes waiting to be used, announcements they wrote
      if (db.daily && db.daily.scores && db.daily.scores[k]) { delete db.daily.scores[k]; n++; }
      for (const [c, v] of Object.entries(db.verifyCodes || {})) if (is(v.name)) { delete db.verifyCodes[c]; n++; }
      (db.announcements || []).forEach(x => { if (is(x.by)) x.by = DEL; });
      // the activity log: remove what they did, hide their name everywhere else
      db.log = drop(db.log, l => typeof l.actor === 'string' && scrub(l.actor) !== l.actor); (db.log || []).forEach(l => { l.html = scrub(l.html); });
      // other members: notifications that name them
      for (const o of Object.values(db.accounts)) if (key(o.name) !== k) (o.notifs || []).forEach(x => { x.text = scrub(x.text); });
      delete db.accounts[k]; n++;
      return n;
    }

    /* ── suspensions (timed site bans) and per-game bans ── */
    const fmtUntil = t => { const h = Math.max(1, Math.round((t - now()) / 3600000)); return h >= 48 ? `${Math.round(h / 24)} days` : `${h} hour${h === 1 ? '' : 's'}`; };
    function parseHours(v, dflt) { const m = String(v == null ? '' : v).trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(m|min|h|hr|hours?|d|days?|w|weeks?)?$/); if (!m) return dflt;
      const n = +m[1], u = (m[2] || 'h')[0]; return u === 'm' ? n / 60 : u === 'd' ? n * 24 : u === 'w' ? n * 168 : n; }
    function gameBanOf(a, id) {
      if (!a || !a.gameBans) return null; const t = now();
      for (const g of [String(id || ''), '*']) { const b = a.gameBans[g]; if (b && (!b.until || b.until > t)) return Object.assign({ game:g }, b); }
      return null;
    }
    const gameName = id => id === '*' ? 'all games' : (byId[id] ? byId[id].title : id === 'training-center' ? 'the Training Center' : id === 'meeting-hall' ? 'the Meeting Hall' : id);
    function liftExpired(db) {
      let changed = false; const t = now();
      for (const a of Object.values(db.accounts)) {
        if (a.status === 'banned' && a.banUntil && a.banUntil <= t) { a.status = 'active'; delete a.banUntil; delete a.banReason; changed = true;
          notify(db, a.name, '✅', 'Your suspension is over. Welcome back to GameVault!'); log(db, null, '⏰', `<strong>${esc(a.name)}</strong>’s suspension ended.`); }
        if (a.gameBans) for (const [g, b] of Object.entries(a.gameBans)) if (b.until && b.until <= t) { delete a.gameBans[g]; changed = true; notify(db, a.name, '🎮', `You can play ${gameName(g)} again.`); }
      }
      return changed;
    }
    const findGameId = q => { q = String(q || '').toLowerCase().trim(); if (['all', '*', 'everything', 'games'].includes(q)) return '*'; if (q === 'training-center' || q === 'tc' || q.startsWith('training')) return 'training-center'; if (q.startsWith('meet')) return 'meeting-hall'; const g = findGame(q); return g && !g.bundle ? g.id : null; };

    /* ── moderation primitives (shared by panel ops and chat commands) ── */
    const M = {
      suspend(db, w, name, hours, reason) { const [a, e] = guard(db, w, name, 'ban'); if (e) return E(e);
        if (a.status === 'perm') return E(`${a.name} is permanently banned already.`);
        const h = clamp(+hours || 24, 1, 2160); reason = String(reason || '').trim().slice(0, 120);
        a.status = 'banned'; a.bannedAt = now(); a.banUntil = now() + h * 3600000; a.banReason = reason || 'Suspended by staff'; delete a.onDuty;
        const len = fmtUntil(a.banUntil);
        log(db, w, '⏸️', `<strong>${esc(a.name)}</strong> was suspended from GameVault for ${len}${reason ? ` for ${esc(reason)}` : ''}.`);
        notify(db, a.name, '⏸️', `You were suspended from GameVault for ${len}${reason ? `: ${reason}` : ''}. You can sign in again when it ends.`);
        chatPush(db, { type:'system', text:`⏸️ ${a.name} was suspended for ${len}${reason ? `: ${reason}` : ''}.` });
        return OK(`${a.name} suspended for ${len}.`, { icon:'⏸️', kick:a.name }); },
      gameBan(db, w, name, game, hours, reason) { const [a, e] = guard(db, w, name, 'ban'); if (e) return E(e);
        const id = findGameId(game); if (!id) return E(`Which game? Use a game name, or “all”.`);
        const h = hours === 0 || /^(perm|forever|0)$/i.test(String(hours)) ? 0 : clamp(+hours || 24, 1, 8760); reason = String(reason || '').trim().slice(0, 120);
        (a.gameBans || (a.gameBans = {}))[id] = { until:h ? now() + h * 3600000 : 0, why:reason, by:w.label, at:now() };
        const len = h ? `for ${fmtUntil(now() + h * 3600000)}` : 'permanently';
        log(db, w, '🎮', `<strong>${esc(a.name)}</strong> was banned from ${esc(gameName(id))} ${len}${reason ? ` for ${esc(reason)}` : ''}.`);
        notify(db, a.name, '🎮', `You were banned from ${gameName(id)} ${len}${reason ? `: ${reason}` : ''}.`);
        return OK(`${a.name} banned from ${gameName(id)} ${len}.`, { icon:'🎮', gameKick:{ name:a.name, game:id } }); },
      gameUnban(db, w, name, game) { const [a, e] = guard(db, w, name, 'ban'); if (e) return E(e);
        const keys = Object.keys(a.gameBans || {}); if (!keys.length) return E(`${a.name} isn’t banned from any games.`);
        const id = game ? findGameId(game) : (keys.length === 1 ? keys[0] : '*all');
        const clear = id === '*all' || (id === '*' && !a.gameBans['*']) ? keys : (a.gameBans[id] ? [id] : []);
        if (!clear.length) return E(`${a.name} isn’t banned from ${gameName(id)}.`);
        clear.forEach(g => delete a.gameBans[g]);
        log(db, w, '🎮', `<strong>${esc(a.name)}</strong> was unbanned from ${esc(clear.map(gameName).join(', '))}.`); notify(db, a.name, '🎮', `You can play ${clear.map(gameName).join(', ')} again.`);
        return OK(`${a.name} unbanned from ${clear.map(gameName).join(', ')}.`, { icon:'🎮' }); },
      gameKick(db, w, name, game) { const [a, e] = guard(db, w, name, 'kick'); if (e) return E(e);
        const id = game ? findGameId(game) : '*'; if (!id) return E('Which game? Leave it empty to kick them from whatever they’re playing.');
        log(db, w, '👢', `<strong>${esc(a.name)}</strong> was kicked from ${esc(id === '*' ? 'their game' : gameName(id))}.`);
        return OK(`${a.name} was kicked from ${id === '*' ? 'their game' : gameName(id)}.`, { icon:'👢', gameKick:{ name:a.name, game:id } }); },
      warn(db, w, name, reason) { const [a, e] = guard(db, w, name, 'warn'); if (e) return E(e);
        a.warnings = (a.warnings || 0) + 1; notify(db, a.name, '⚠️', `You received a warning from staff${reason ? `: ${reason}` : ''}. Please follow the community rules.`);
        const banned = addStrike(db, a); log(db, w, '⚠️', `<strong>${esc(a.name)}</strong> received a warning${reason ? ` for ${esc(reason)}` : ''}.`);
        return OK(`${a.name} warned.${banned ? ' They hit the strike limit and were auto-banned.' : ''}`, { icon:'⚠️' }); },
      unwarn(db, w, name) { const [a, e] = guard(db, w, name, 'unwarn'); if (e) return E(e); if (!a.warnings) return E(`${a.name} has no warnings.`);
        a.warnings--; a.violations = Math.max(0, (a.violations || 0) - 1);
        const ni = a.notifs.findIndex(n => n.icon === '⚠️' && !n.read && n.text.startsWith('You received a warning')); if (ni >= 0) a.notifs.splice(ni, 1);
        log(db, w, '↩️', `Warning removed from <strong>${esc(a.name)}</strong> (${a.warnings} left).`); return OK(`Removed a warning from ${a.name}.`, { icon:'↩️' }); },
      mute(db, w, name, minutes, reason) { const [a, e] = guard(db, w, name, 'mute'); if (e) return E(e);
        const m = clamp(Math.round(+minutes || 10), 1, w.lvl < 1 ? 60 : 10080); a.mutedUntil = now() + m * 60000; a.muteReason = String(reason || '').slice(0, 100);
        notify(db, a.name, '🔇', `You were muted in chat for ${fmtDur(m)}${reason ? `: ${reason}` : ''}.`);
        log(db, w, '🔇', `<strong>${esc(a.name)}</strong> muted for ${fmtDur(m)}${reason ? ` (${esc(reason)})` : ''}.`, 'chat');
        chatPush(db, { type:'system', text:`🔇 ${a.name} was muted for ${fmtDur(m)}${reason ? `: ${reason}` : ''}.` });
        return OK(`${a.name} muted for ${fmtDur(m)}.`, { icon:'🔇' }); },
      unmute(db, w, name) { const [a, e] = guard(db, w, name, 'mute'); if (e) return E(e); if (!isMuted(a)) return E(`${a.name} isn’t muted.`);
        a.mutedUntil = 0; log(db, w, '🔊', `<strong>${esc(a.name)}</strong> unmuted.`, 'chat'); notify(db, a.name, '🔊', 'You can chat again.'); return OK(`${a.name} unmuted.`, { icon:'🔊' }); },
      ban(db, w, name, perm, reason) { const [a, e] = guard(db, w, name, perm ? 'permban' : 'ban'); if (e) return E(e);
        if (a.status === (perm ? 'perm' : 'banned')) return E(`${a.name} is already ${perm ? 'permanently ' : ''}banned.`);
        if (lvlOf(a.rank)) a.rank = 'member';
        a.status = perm ? 'perm' : 'banned'; a.bannedAt = now(); delete a.banUntil; a.banReason = String(reason || 'Moderator decision').slice(0, 120);
        log(db, w, perm ? '🔒' : '🚫', `<strong>${esc(a.name)}</strong> ${perm ? 'permanently banned' : 'banned'}${reason ? ` for ${esc(reason)}` : ''}.`);
        chatPush(db, { type:'system', text:`🚫 ${a.name} was ${perm ? 'permanently ' : ''}banned${reason ? `: ${reason}` : ''}.` });
        return OK(`${a.name} ${perm ? 'permanently ' : ''}banned.`, { icon:perm ? '🔒' : '🚫', kick:a.name }); },
      unban(db, w, name) { const [a, e] = guard(db, w, name, 'unban'); if (e) return E(e); if (a.status === 'active') return E(`${a.name} isn’t banned.`);
        if (a.status === 'perm' && w.lvl < 4) return E('Only a Co-Owner or Owner can lift a permanent ban.');
        a.status = 'active'; a.violations = 0; delete a.banReason; delete a.banUntil; notify(db, a.name, '✅', 'Your ban was lifted. Welcome back!');
        log(db, w, '✅', `<strong>${esc(a.name)}</strong> unbanned.`); chatPush(db, { type:'system', text:`✅ ${a.name} was unbanned.` }); return OK(`${a.name} unbanned.`, { icon:'✅' }); },
      rank(db, w, name, rank) {
        const alias = { moderator:'mod', mod:'mod', co:'coowner', coowner:'coowner', superadmin:'superadmin', super:'superadmin', user:'member', none:'member', member:'member', admin:'admin', owner:'owner', helper:'helper', trialmod:'trialmod', trialmoderator:'trialmod', trial:'trialmod', headmod:'headmod', headmoderator:'headmod', head:'headmod' };
        rank = alias[String(rank || '').toLowerCase().replace(/[\s_-]/g, '')];
        if (!rank) return E('Ranks: member, helper, trialmod, mod, headmod, admin, superadmin, coowner.');
        const a = db.accounts[key(name)]; if (!a) return E(`No member called “${name || ''}”.`);
        // the Management Board votes on rank changes it can't make directly (up to Superadmin, never Co-Owner / Owner accounts)
        const boardVote = () => (w.lvl < 5 && isBoard(w) && w.acct !== a && !a.locked && lvlOf(a.rank) < 4 && lvlOf(rank) < 4) ? boardOpen(db, w, { kind:'rank', target:a.name, rank, reason:'' }) : null;
        if (w.lvl < 2) return boardVote() || E('Your rank can’t give ranks.');
        if (w.acct === a) return E('You can’t change your own rank.');
        if (a.locked) return E(`${a.name} is a protected Owner account and can’t be changed.`);
        if (lvlOf(a.rank) >= w.lvl) return boardVote() || E(`${a.name} is ${RANKS[a.rank].label}; you can only change ranks below yours.`);
        if (rank === 'owner' || lvlOf(rank) >= w.lvl) return boardVote() || E(`You can only give ranks below ${RANKS[w.rank].label}.`);
        if (w.lvl < 3 && lvlOf(rank) > 1) return boardVote() || E('Admins can only give Helper, Trial Moderator or Moderator.');
        if (a.status !== 'active' && lvlOf(rank) > 0) return E(`${a.name} is banned. Unban them first.`);
        const old = a.rank || 'member'; if (old === rank) return E(`${a.name} is already ${RANKS[rank].label}.`);
        a.rank = rank; const up = lvlOf(rank) > lvlOf(old);
        log(db, w, up ? '⬆️' : '⬇️', `<strong>${esc(a.name)}</strong> is now <strong>${RANKS[rank].label}</strong> (was ${RANKS[old].label}).`, 'rank');
        chatPush(db, { type:'system', text:`${up ? '⬆️' : '⬇️'} ${a.name} is now ${RANKS[rank].label}.` });
        notify(db, a.name, up ? '⭐' : '⬇️', up ? `You’re now ${RANKS[rank].label}! Open the shield button to see your tools.` : `Your rank changed to ${RANKS[rank].label}.`);
        return OK(`${a.name} is now ${RANKS[rank].label}.`, { icon:'⭐' });
      },
      giftPerk(db, w, name, perk, days, on) { if (!can(w, 'gift')) return E('Only Admins and above can gift perks.');
        const a = db.accounts[key(name)]; if (!a) return E(`No member called “${name || ''}”.`);
        perk = String(perk || '').toLowerCase(); const P = PERKS[perk]; if (!P) return E('Perks: ' + Object.keys(PERKS).join(', ') + '.');
        a.perks = a.perks || {};
        if (!on) { if (!a.perks[perk]) return E(`${a.name} doesn’t have ${P.label}.`); delete a.perks[perk]; log(db, w, '🎁', `<strong>${esc(a.name)}</strong> lost the ${esc(P.label)} perk.`); return OK(`${P.label} removed from ${a.name}.`, { icon:P.icon }); }
        days = clamp(days || 0, 0, 3650); a.perks[perk] = days ? now() + days * 864e5 : 1;
        if (perk === 'allgames') { const lib = new Set(a.library); GAMES.filter(g => !g.bundle).forEach(g => lib.add(g.id)); a.library = [...lib]; }
        const how = days ? ` for ${days} day${days === 1 ? '' : 's'}` : '';
        notify(db, a.name, '🎁', `You were gifted a perk: ${P.icon} ${P.label}${how}! ${P.desc}.`);
        log(db, w, '🎁', `<strong>${esc(a.name)}</strong> was gifted the ${esc(P.label)} perk${how}.`);
        return OK(`${P.icon} ${P.label} gifted to ${a.name}${how}.`, { icon:'🎁' }); },
      kick(db, w, name) { const [a, e] = guard(db, w, name, 'kick'); if (e) return E(e);
        log(db, w, '👢', `<strong>${esc(a.name)}</strong> was kicked.`); notify(db, a.name, '👢', 'You were disconnected by staff.');
        return OK(`${a.name} was kicked.`, { icon:'👢', kick:a.name }); },
      lockdown(db, w, on, reason) { if (!can(w, 'lockdown')) return E('Only Superadmins and above can use lockdown.');
        const L = db.lockdown; L.on = !!on; if (reason !== undefined && reason !== null) L.reason = String(reason).slice(0, 140); L.by = w.label; L.at = now();
        log(db, w, on ? '🔒' : '🔓', `Site lockdown <strong>${on ? 'enabled' : 'lifted'}</strong>${on && L.reason ? `: ${esc(L.reason)}` : ''}.`, 'lockdown');
        chatPush(db, { type:'system', text:on ? `🔒 Lockdown enabled by ${w.label}${L.reason ? `: ${L.reason}` : ''}` : `🔓 Lockdown lifted by ${w.label}. Welcome back!` });
        return OK(on ? 'Lockdown enabled.' : 'Lockdown lifted.', { icon:on ? '🔒' : '🔓' }); },
      slow(db, w, s) { if (!can(w, 'slow')) return E('Your rank can’t change slow mode.'); db.slowMode = clamp(parseInt(s) || 0, 0, 600);
        log(db, w, '🐢', `Slow mode ${db.slowMode ? `set to ${db.slowMode}s` : 'turned off'}.`, 'chat');
        chatPush(db, { type:'system', text:db.slowMode ? `🐢 Slow mode on: one message every ${db.slowMode}s.` : '🐇 Slow mode off.' }); return OK(db.slowMode ? `Slow mode ${db.slowMode}s.` : 'Slow mode off.'); },
      clear(db, w) { if (!can(w, 'clearChat')) return E('Your rank can’t clear chat.'); db.chat = []; log(db, w, '🧹', 'Chat cleared.', 'chat'); chatPush(db, { type:'system', text:`🧹 Chat was cleared by ${w.label}.` }); return OK('Chat cleared.'); },
      announce(db, w, a) {
        if (!can(w, 'announce')) return E('Only Admins and above can post announcements.');
        const title = String(a.title || '').trim().slice(0, 80), body = String(a.body || '').trim().slice(0, 1000);
        if (!title && !body) return E('Write a title or a message.');
        const kind = ANN_KINDS[a.kind] ? a.kind : 'info', audience = ['all', 'members', 'staff'].includes(a.audience) ? a.audience : 'all';
        const hours = clamp(+a.hours || 0, 0, 24 * 90);
        let ann = a.id && db.announcements.find(x => x.id === a.id);
        if (ann) Object.assign(ann, { title, body, kind, audience, pinned:!!a.pinned, popup:!!a.popup, expiresAt:hours ? now() + hours * 36e5 : null, edited:now() });
        else { ann = { id:uid(), title, body, kind, audience, pinned:!!a.pinned, popup:!!a.popup, at:now(), by:w.label, expiresAt:hours ? now() + hours * 36e5 : null };
          db.announcements.unshift(ann); db.announcements = db.announcements.slice(0, 60);
          if (audience !== 'staff') chatPush(db, { type:'announce', text:title || body, user:w.label, annId:ann.id }); }
        log(db, w, '📣', `${a.id ? 'Edited' : 'Posted'} announcement “${esc(title || body.slice(0, 60))}”${audience !== 'all' ? ` (${audience} only)` : ''}.`, 'announce');
        return OK(a.id ? 'Announcement updated.' : 'Announcement posted.', { icon:'📣', data:{ id:ann.id } });
      },
    };

    /* ── chat commands ── */
    function command(db, w, raw, extra) {
      const parts = raw.trim().slice(1).split(/\s+/), cmd = (parts.shift() || '').toLowerCase(), rest = parts.join(' '), name = parts[0], tail = parts.slice(1).join(' ');
      const def = CMDS.find(c => c.n === cmd);
      const R = (t, kind) => ({ ok:true, reply:t, replyKind:kind || 'info' });
      const fromRes = (r, show) => r.err ? { ok:false, reply:r.err, replyKind:'bad' } : Object.assign(R(show || r.msg, 'ok'), r.kick ? { kick:r.kick } : {}, r.gameKick ? { gameKick:r.gameKick } : {});
      if (!def) return R(`Unknown command /${cmd}. Type /help.`, 'warn');
      if (w.lvl < def.lvl) return R(`/${cmd} needs ${RANK_ORDER.map(k => RANKS[k]).find(r => r.lvl >= def.lvl).label} or higher.`, 'bad');
      switch (cmd) {
        case 'help': return R(`Commands for ${RANKS[w.rank].label}:\n` + CMDS.filter(c => c.lvl <= w.lvl).map(c => `/${c.n}${c.a ? ' ' + c.a : ''} · ${c.d}`).join('\n'));
        case 'me': { if (!rest) return R('Usage: /me <action>', 'warn'); const blocked = chatBlocked(db, w); if (blocked) return R(blocked, 'bad');
          chatPush(db, { user:w.name, type:'me', text:(db.settings.aiFilter ? maskBad(rest) : rest).slice(0, 200) }); w.acct.lastMsg = now(); return { ok:true }; }
        case 'roll': { const max = clamp(parseInt(rest) || 100, 2, 1e6); chatPush(db, { type:'system', text:`🎲 ${w.label} rolled ${1 + Math.floor(Math.random() * max)} (1–${max})` }); return { ok:true }; }
        case 'flip': chatPush(db, { type:'system', text:`🪙 ${w.label} flipped ${Math.random() < 0.5 ? 'heads' : 'tails'}` }); return { ok:true };
        case 'whois': { const a = name && db.accounts[key(name)]; if (!a) return R(`No member called “${name || ''}”.`, 'warn');
          return Object.assign(R(`${a.name} · ${RANKS[a.rank].label} · joined ${new Date(a.created).toDateString()} · ${a.library.length} games · ${db.reviews.filter(r => key(r.user) === key(a.name) && r.status === 'published').length} reviews` + (w.lvl >= 1 ? ` · ${a.warnings || 0} warnings · ${a.status}${isMuted(a) ? ' · muted' : ''}` : '')), { client:{ profile:a.name } }); }
        case 'stats': { if (!w.acct) return R('Sign in to see your stats.', 'warn'); const a = w.acct, plays = Object.values(a.plays).reduce((s, p) => s + p.count, 0), best = Math.max(0, ...Object.values(a.best));
          return R(`${a.name}: ${a.library.length} games · ${plays} sessions · best score ${best.toLocaleString()} · ${RANKS[a.rank].label}`); }
        case 'staff': { const st = Object.values(db.accounts).filter(a => lvlOf(a.rank) > 0).sort((a, b) => lvlOf(b.rank) - lvlOf(a.rank)); return R(st.length ? 'Staff: ' + st.map(a => `${a.name} (${RANKS[a.rank].label})`).join(', ') : 'No staff accounts yet.'); }
        case 'online': { const on = (extra && extra.online) || []; return R(on.length ? `Online (${on.length}): ` + on.map(o => o.name + (o.where ? ` [${o.where}]` : '')).join(', ') : 'Online list needs the server. Nobody else is visible in offline mode.'); }
        case 'news': return { ok:true, client:{ news:true } };
        case 'avatar': return { ok:true, client:{ avatar:true } };
        case 'play': { const g = findGame(rest); if (!g || g.bundle) return R('Which world? e.g. /play frostfall', 'warn'); return { ok:true, client:{ play:g.id } }; }
        case 'mod': return { ok:true, client:{ mod:true } };
        case 'mute': { if (!name) return R('Usage: /mute <name> [minutes] [reason]', 'warn'); const m = parseInt(parts[1]); return fromRes(M.mute(db, w, name, isNaN(m) ? 10 : m, isNaN(m) ? tail : parts.slice(2).join(' '))); }
        case 'unmute': return name ? fromRes(M.unmute(db, w, name)) : R('Usage: /unmute <name>', 'warn');
        case 'warn': if (!name) return R('Usage: /warn <name> [reason]', 'warn'); { const r = M.warn(db, w, name, tail); if (!r.err) chatPush(db, { type:'system', text:`⚠️ ${db.accounts[key(name)].name} received a warning${tail ? `: ${tail}` : ''}.` }); return fromRes(r); }
        case 'unwarn': return name ? fromRes(M.unwarn(db, w, name)) : R('Usage: /unwarn <name>', 'warn');
        case 'kick': return name ? fromRes(M.kick(db, w, name)) : R('Usage: /kick <name>', 'warn');
        case 'link': return name ? fromRes(ops.linkDiscord(db, { name:w.name }, { code:name })) : R('Type /link in Discord to get a 6-digit code, then type /link <code> here.' + (w.acct && w.acct.discordTag ? ` (Linked now: ${w.acct.discordTag})` : ''), 'info');
        case 'unlink': return fromRes(ops.unlinkDiscord(db, { name:w.name }));
        case 'meet': { const okM = w.lvl >= 0.3 || isBoard(w) || isMgmt(w) || (w.acct && meetList(db).some(m => m.status === 'live' && canSeeMeet(w, m)));
          return okM ? { ok:true, client:{ meeting:true } } : R('🔒 The Meeting Hall is for staff, management and the Management Board.', 'bad'); }
        case 'tc': { const okIn = w.lvl >= 0.3 || (w.acct && (!!liveSessionOf(db, w.acct.name) || Object.values(trList(db)).some(r => (r.status === 'open' || r.status === 'accepted') && r.user && key(r.user) === key(w.acct.name))));
          return okIn ? { ok:true, client:{ training:true } } : R('🔒 The Training Center is for Helpers+ and people with a training request (/training request trial).', 'bad'); }
        case 'pass': case 'fail': { if (!name) return R(`Usage: /${cmd} <name|#id>${cmd === 'fail' ? ' [feedback]' : ''}`, 'warn'); if (!w.acct) return R('Please sign in first.', 'bad'); return fromRes(trAct(db, trActor(db, w), cmd, name, tail)); }
        case 'training': {
          const sub = (name || '').toLowerCase(), arg = parts[1], more = parts.slice(2).join(' ');
          if (!w.acct && sub) return R('Please sign in first.', 'bad');
          if (sub === 'request') { const ty = arg && arg !== 'next' && arg !== 'mine' ? arg : TR_NEXT[w.acct.rank]; return ty ? fromRes(trCreate(db, { name:w.acct.name, discordId:w.acct.discordId, discordTag:w.acct.discordTag }, ty, { ready:more })) : R('There\'s no rank training for you right now. Try a team tryout (/training request support, appeals, events or media) or a management training (/training request <management role>).', 'warn'); }
          if (['accept', 'deny', 'cancel'].includes(sub)) return arg ? fromRes(trAct(db, trActor(db, w), sub, arg, more)) : R(`Usage: /training ${sub} <#id|name>${sub === 'deny' ? ' [reason]' : ''}`, 'warn');
          if (sub === 'host') return arg ? fromRes(sessCreate(db, w, arg)) : R('Usage: /training host <all|trial|ridealong|admin> (group session) or /training host <#request id> (1-on-1)', 'warn');
          if (sub === 'join') return fromRes(sessJoin(db, w, parts.slice(1).join(' ')));
          if (sub === 'time' || sub === 'schedule') return arg && more ? fromRes(trSchedule(db, w, arg, more)) : R('Usage: /training time <#id> <in how long, e.g. 30m, 2h, 1d>', 'warn');
          if (sub === 'stats') return R(trStatsText(db), 'info');
          if (sub === 'step') return arg ? fromRes(trStep(db, w, arg, parts[2] || 'next')) : R('Usage: /training step <#id> <next|back|number>', 'warn');
          if (sub === 'rate') return arg && parts[2] ? fromRes(trRate(db, w, arg, parts[2], parts.slice(3).join(' '))) : R('Usage: /training rate <#id> <1-5> [comment]', 'warn');
          if (sub === 'me' || sub === 'history') { const m = trMine(db, w, (extra && extra.online) || []); return R(m.hist.length || m.open.length ? `🎓 Your training record\n${m.open.map(o => `⏳ #${o.id} ${TR_TYPES[o.type].label}: #${o.pos} of ${o.of} in line`).join('\n')}${m.open.length ? '\n' : ''}${m.hist.slice(0, 8).map(h => `${{ passed:'🎉', failed:'📝', denied:'❌', expired:'⌛', cancelled:'✖' }[h.status]} #${h.id} ${TR_TYPES[h.type] ? TR_TYPES[h.type].label : h.type} · ${h.status === 'failed' ? 'not yet' : h.status}${h.trainer ? ` · ${h.trainer}` : ''}${h.card ? ` · scorecard ${h.card.reduce((n, x) => n + x.s, 0)}/${h.card.length * 2}` : ''}${h.canRate ? ` · rate it: /training rate ${h.id} 5` : ''}`).join('\n')}`.replace(/\n+$/, '') : '🎓 No trainings yet. Type /training request to ask for yours.', 'info'); }
          if (sub === 'lock' || sub === 'unlock') return fromRes(ops.trainingCtl(db, { name:w.name }, { what:'join', on:sub === 'unlock' }));
          if (sub === 'roles') return fromRes(ops.trainingCtl(db, { name:w.name }, { what:'roles', on:arg ? /^(open|on)$/i.test(arg) : undefined }));
          if (sub === 'kick') return arg ? fromRes(ops.trainingCtl(db, { name:w.name }, { what:'kick', name:arg })) : R('Usage: /training kick <name>', 'warn');
          if (sub === 'announce') return parts.length > 1 ? fromRes(ops.trainingCtl(db, { name:w.name }, { what:'announce', text:parts.slice(1).join(' ') })) : R('Usage: /training announce <message>', 'warn');
          if (sub === 'panel') return { ok:true, client:{ trPanel:true } };
          if (sub === 'list') { const l = trView(db, w).filter(r => r.status === 'open' || r.status === 'accepted'); return R(l.length ? 'Training requests:\n' + l.map(r => `#${r.id} ${TR_TYPES[r.type].emoji} ${TR_TYPES[r.type].label} · ${r.user} · ${r.status}${r.trainer ? ` (trainer ${r.trainer}, Room ${r.room})` : ''}`).join('\n') : 'No open training requests.'); }
          const mine = w.acct ? trView(db, w).filter(r => r.user && key(r.user) === key(w.acct.name)).slice(0, 3) : [];
          return R('🎓 Staff training: each training is named after the rank that takes it. Type /training request to ask for yours.\n• 🎓 Helper Training (Trial): Helpers → Trial Moderator (/training request trial)\n• 🚓 Trial Mod Training (Ride Along): Trial Moderators → Moderator (/training request ridealong)\n• 🧑‍⚖️ Mod Training: Moderators → Head Moderator (/training request headmod)\n• 🛡️ Head Mod Training (optional): Head Moderators → Admin (/training request admin)\n• ⭐ Admin Training (optional): Admins → Superadmin (/training request superadmin)\n• Team tryouts: 🛟 Support (Helpers+), ⚖️ Appeals (Moderators+), 🎉 Events and 📸 Media (anyone): /training request support · appeals · events · media\n• /training request <management role you want> (mt, dcm, cm, dsm, sm, hos, shos, vp, svp, dir): management trainings, also named after the role that takes them (e.g. Deputy Community Manager Training makes you a Community Manager). Executive trainings need 3+ people in a session. President and Chairman are appointed, not trained.\n• ⚖️ Management Board Training: management members and Superadmins → a seat on the Management Board (/training request board). Run by Co-Owners+ and needs 5+ people in a session.\n• /training join  join a live session\n• /tc  go to the Training Center\n• /training stats  top trainers this month\n• /training me  your training record and reports · /training rate <#id> <1-5>  rate your trainer\nTrainers: /training time <#id> <2h> (sets the start; reminders 15 min before) · /training step <#id> next (move the trainee along the plan) · /training host <type|#id> · /startsection · /endsection · /graderesults · /cancel training · /training list · /training accept <#id> · /training deny <#id> [reason] · /pass <name> · /fail <name> [feedback]' + (mine.length ? '\nYour requests: ' + mine.map(r => `#${r.id} ${TR_TYPES[r.type].label} (${r.status})`).join(', ') : ''));
        }
        case 'startsection': case 'endsection': return name ? fromRes(sessSection(db, w, name, cmd === 'startsection')) : R(`Usage: /${cmd} <intro|quiz|practice|situations|interview>`, 'warn');
        case 'graderesults': { const s = w.acct && liveSessionOf(db, w.acct.name); if (!s || (key(s.hostName) !== key(w.acct.name) && sRole(s, w.acct.name) !== 'ranker')) return R('Only the host or the Ranker can grade.', 'bad'); if (!Object.keys(s.trainees).length) return R('Nobody has joined your session yet.', 'warn'); s.status = 'grading'; s.section = null; return { ok:true, client:{ trPanel:'grade' } }; }
        case 'sc': return rest ? fromRes(ops.staffChat(db, { name:w.name }, { text:rest }), '🛡️ Sent to staff chat.') : { ok:true, client:{ staffChat:true } };
        case 'cancel': return (name || '').toLowerCase() === 'training' ? fromRes(sessCancel(db, w)) : R('Usage: /cancel training', 'warn');
        case 'ban': return name ? fromRes(M.ban(db, w, name, false, tail)) : R('Usage: /ban <name> [reason]', 'warn');
        case 'suspend': { const h = parseHours(parts[1], null); if (!name || h == null) return R('Usage: /suspend <name> <time> [reason], e.g. /suspend Sam 3d spamming', 'warn'); return fromRes(M.suspend(db, w, name, h, parts.slice(2).join(' '))); }
        case 'gameban': { if (!name || !parts[1]) return R('Usage: /gameban <name> <game|all> [time|perm] [reason]', 'warn'); const p2 = parts[2] || '', perm = /^(perm|forever)$/i.test(p2), h = perm ? 0 : parseHours(p2, null);
          return fromRes(M.gameBan(db, w, name, parts[1], perm ? 0 : (h == null ? 24 : h), parts.slice(perm || h != null ? 3 : 2).join(' '))); }
        case 'gameunban': return name ? fromRes(M.gameUnban(db, w, name, parts[1])) : R('Usage: /gameunban <name> [game|all]', 'warn');
        case 'gamekick': return name ? fromRes(M.gameKick(db, w, name, parts[1])) : R('Usage: /gamekick <name> [game]', 'warn');
        case 'unban': return name ? fromRes(M.unban(db, w, name)) : R('Usage: /unban <name>', 'warn');
        case 'clear': return fromRes(M.clear(db, w));
        case 'slow': { const v = rest === 'off' ? 0 : parseInt(rest); if (isNaN(v)) return R('Usage: /slow <seconds|off>', 'warn'); return fromRes(M.slow(db, w, v)); }
        case 'announce': return rest ? fromRes(M.announce(db, w, { title:rest, kind:'info' })) : R('Usage: /announce <message>', 'warn');
        case 'gift': return parts.length < 2 ? R('Usage: /gift <name> <perk> [days]. Perks: ' + Object.keys(PERKS).join(', '), 'warn') : fromRes(M.giftPerk(db, w, name, parts[1], parseInt(parts[2]) || 0, true));
        case 'duty': return fromRes(setDuty(db, w.acct, undefined, 'site'));
        case 'tp': {
          if (!w.acct || w.lvl < 0.3) return R('Only staff can teleport.', 'warn');
          if (!w.acct.onDuty) return R('Go on duty first: type /duty', 'warn');
          const t = name && db.accounts[key(name)]; if (!t) return R(name ? `No member called “${name}”.` : 'Usage: /tp <name>', 'warn');
          if (t === w.acct) return R('You can\'t teleport to yourself.', 'warn');
          log(db, w, '🌀', `Teleported to <strong>${esc(t.name)}</strong>.`, 'mod');
          return { ok:true, reply:`🌀 Teleporting to ${t.name}…`, client:{ tp:t.name } };
        }
        case 'status': return parts.length < 2 ? R('Usage: /status <name> <status|clear>. Presets: ' + Object.keys(STATUSES).join(', ') + ', or your own text (max 24 characters).', 'warn') : fromRes(setStatus(db, w, name, tail));
        case 'mgmt': return parts.length < 2 ? R('Usage: /mgmt <name> <dir|chair|pres|svp|vp|shos|hos|sm|dsm|cm|dcm|mt|mi> [on|off]', 'warn') : fromRes(setMgmt(db, w, name, parts[1], parts[2] ? !/^(off|remove|no|false)$/i.test(parts[2]) : undefined));
        case 'rank': return parts.length < 2 ? R('Usage: /rank <name> <rank>  (member, helper, trialmod, mod, headmod, admin, superadmin, coowner)', 'warn') : fromRes(M.rank(db, w, name, parts[1]));
        case 'lockdown': { const on = (name || '').toLowerCase(); if (!['on', 'off'].includes(on)) return R('Usage: /lockdown on|off [reason]', 'warn'); return fromRes(M.lockdown(db, w, on === 'on', on === 'on' ? tail : undefined)); }
      }
      return R('Unknown command.', 'warn');
    }
    function chatBlocked(db, w) {
      if (!w.acct) return 'Sign in to chat.';
      const a = w.acct;
      if (a.status !== 'active') return 'Banned accounts can’t chat.';
      if (isMuted(a)) return `You’re muted for ${Math.ceil((a.mutedUntil - now()) / 60000)} more min${a.muteReason ? ` (${a.muteReason})` : ''}.`;
      if (lockOn(db, 'chat') && w.lvl < 1) return 'Chat is paused during the lockdown. Staff can still talk.';
      if (db.slowMode && w.lvl < 1 && !hasPerk(a, 'noslow') && a.lastMsg && now() - a.lastMsg < db.slowMode * 1000) return `Slow mode is on. Wait ${Math.ceil((db.slowMode * 1000 - (now() - a.lastMsg)) / 1000)}s.`;
      return '';
    }

    /* ══ OPS ══ */
    const ops = {
      /* accounts */
      signup(db, actor, { name, pw, email }) {
        name = String(name || '').trim(); pw = String(pw || ''); const k = key(name);
        email = cleanEmail(email); if (email && !EMAIL_RE.test(email)) return E('That email doesn’t look right. Leave it empty if you don’t want to add one.');
        if (lockOn(db, 'signups')) return E('🔒 New sign-ups are paused during a lockdown. Please try again later.');
        if (!NAME_RE.test(name)) return E('Usernames need 3–20 letters, numbers, _ or -.');
        if (RESERVED.some(r => k.includes(r)) || k === 'mod') return E('That username is reserved. Please pick another.');
        if (db.accounts[k]) return E('That username is taken.');
        if (pw.length < 6) return E('Passwords need at least 6 characters.');
        if (pw.toLowerCase() === k) return E('Your password can’t be the same as your username.');
        db.accounts[k] = { name, created:now(), pass:opt.hashPass(name, pw), rank:'member', warnings:0, violations:0, status:'active', library:[], plays:{}, best:{}, saves:{}, wishlist:[], notifs:[], annRead:[], reviewTimes:[], avatar:null };
        if (email) db.accounts[k].email = email;
        db.stats.signups.push(now()); db.stats.signups = db.stats.signups.slice(-500);
        notify(db, name, '👋', 'Welcome to GameVault! Customise your hero, then jump into a 3D world.');
        return OK(`Welcome to GameVault, ${name}!`, { data:{ name } });
      },
      signin(db, actor, { name, pw }) {
        const a = db.accounts[key(name)];
        if (!String(name || '').trim()) return E('Enter your username.');
        if (!pw) return E('Enter your password.');
        if (!a) return E(`No account called “${String(name).slice(0, 20)}”.`);
        if (!a.pass) { if (String(pw).length < 6) return E('Choose a password with at least 6 characters to secure this account.'); a.pass = opt.hashPass(a.name, pw); }
        else if (!opt.checkPass(a.name, pw, a.pass)) return E('Wrong password. Please try again.');
        if (a.status === 'banned' && a.banUntil > now()) return E(`This account is suspended from GameVault for ${fmtUntil(a.banUntil)} more${a.banReason ? ` (${a.banReason})` : ''}. You can sign in when it ends.`);
        a.lastSeen = now();
        return OK(a.status !== 'active' ? `Signed in as ${a.name}. This account is ${a.status === 'perm' ? 'permanently ' : ''}banned from posting.` : lvlOf(a.rank) ? `Welcome back, ${a.name}! ${RANKS[a.rank].label} tools unlocked.` : `Welcome back, ${a.name}!`, { data:{ name:a.name } });
      },
      changePassword(db, actor, { old, pw }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w)); const a = w.acct;
        if (a.fixedPass) return E('This account’s password is fixed by the server and can’t be changed.');
        if (a.pass && !opt.checkPass(a.name, String(old || ''), a.pass)) return E('Your current password is wrong.');
        pw = String(pw || ''); if (pw.length < 6) return E('New passwords need at least 6 characters.');
        if (pw.toLowerCase() === key(a.name)) return E('Your password can’t be the same as your username.');
        a.pass = opt.hashPass(a.name, pw); a.tempPass = false; delete a.gvPass; delete a.gvPassAt; return OK('Password changed.', { icon:'🔐' });
      },
      deleteAccount(db, actor, { pw, confirm }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w)); const a = w.acct, k = key(a.name);
        if (a.rank === 'owner' || a.locked || a.fixedPass) return E('Owner accounts can’t be deleted.');
        if (a.status !== 'active') return E('Banned accounts can’t be deleted. You can appeal the ban instead.');
        if (a.pass && !opt.checkPass(a.name, String(pw || ''), a.pass)) return E('Wrong password.');
        if (key(confirm || '') !== k) return E(`Type your username (${a.name}) to confirm.`);
        const gone = purgeUser(db, a.name);
        log(db, { name:'Deleted user', label:'Deleted user', lvl:0 }, '🗑️', `A member deleted their account. ${gone} item${gone === 1 ? '' : 's'} of their data were erased.`, 'system');
        return OK('Your account was deleted. Goodbye!', { icon:'🗑️', resetAll:true });
      },
      codeLogin(db, actor, { code }) {
        const h = codeHash(String(code || ''));
        const role = ['admin', 'mod'].find(r => (db.codeOverrides[r] || CODE_HASHES[r]) && (db.codeOverrides[r] || CODE_HASHES[r]) === h);
        if (!role) return E('Invalid access code.');
        log(db, { label:RANKS[role].label }, '🔑', `<strong>${RANKS[role].label}</strong> signed in with an access code.`, 'system');
        return OK(`${RANKS[role].label} access granted.`, { data:{ role } });
      },
      avatar(db, actor, { av }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        const clean = {}; for (const k of Object.keys(AV_OPTS)) clean[k] = AV_OPTS[k].includes(av && av[k]) ? av[k] : AV_DEFAULT[k];
        if (av && av.uniform && lvlOf(w.acct.rank) >= 0.3) clean.uniform = true;   // staff uniform: Helper and up can choose to wear it
        w.acct.avatar = clean; return OK('Avatar saved. Your hero will look like this in every world.', { icon:'🎨' });
      },
      notifRead(db, actor, { id }) { const w = who(db, actor); if (!w.acct) return E(needAcct(w)); w.acct.notifs.forEach(n => { if (!id || n.id === id) n.read = true; }); return { ok:true }; },
      annRead(db, actor, { id }) { const w = who(db, actor); if (!w.acct) return { ok:true }; if (!w.acct.annRead.includes(id)) w.acct.annRead.push(id); w.acct.annRead = w.acct.annRead.slice(-100); return { ok:true }; },

      /* library & play */
      getGame(db, actor, { id }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w)); const g = byId[id]; if (!g) return E('Unknown game.');
        const lib = new Set(w.acct.library), ids = g.bundle || [id], added = ids.filter(x => !lib.has(x)); ids.forEach(x => lib.add(x));
        w.acct.library = [...lib]; w.acct.wishlist = w.acct.wishlist.filter(x => !(byId[x].bundle || [x]).every(y => lib.has(y)));
        return OK(g.bundle ? `${added.length} ${added.length === 1 ? 'game' : 'games'} from ${g.title} added to your library.` : `${g.title} is in your library. Have fun!`, { icon:'🎉' });
      },
      removeGame(db, actor, { id }) { const w = who(db, actor); if (!w.acct) return E(needAcct(w)); w.acct.library = w.acct.library.filter(x => x !== id); return OK(`${byId[id] ? byId[id].title : 'Game'} removed from your library.`, { icon:'🗑️' }); },
      wish(db, actor, { id, on }) { const w = who(db, actor); if (!w.acct) return E(needAcct(w)); if (!byId[id]) return E('Unknown game.');
        w.acct.wishlist = w.acct.wishlist.filter(x => x !== id); if (on) w.acct.wishlist.push(id); return { ok:true }; },
      play(db, actor, { id }) {
        const w = who(db, actor); if (!byId[id] || byId[id].bundle) return E('Unknown world.');
        if (lockOn(db, 'games') && w.lvl < 1) return E('Games are paused during a site lockdown. Please check back soon.');
        const gb = gameBanOf(w.acct, id); if (gb) return E(`You’re banned from ${gameName(gb.game)}${gb.until ? ` for ${fmtUntil(gb.until)} more` : ''}${gb.why ? ` (${gb.why})` : ''}.`);
        if (w.acct) { const p = w.acct.plays[id] || { count:0, last:0 }; p.count++; p.last = now(); w.acct.plays[id] = p; }
        return { ok:true };
      },
      saveWorld(db, actor, { id, save, score }) {
        const w = who(db, actor); if (!w.acct || !byId[id]) return { ok:true };
        const json = JSON.stringify(save || {}); if (json.length > 60000) return E('Save too large.');
        w.acct.saves[id] = JSON.parse(json);
        const s = clamp(Math.round(+score || 0), 0, 1e7); if (s > (w.acct.best[id] || 0)) w.acct.best[id] = s;
        return { ok:true };
      },

      /* reviews */
      review(db, actor, { gid, rating, text }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w)); const a = w.acct;
        if (!byId[gid] || byId[gid].bundle) return E('Unknown game.');
        if (a.status !== 'active') return E('Your account is banned from posting reviews.');
        if (lockOn(db, 'reviews') && w.lvl < 1) return E('Reviews are paused during the lockdown.');
        rating = Math.round(+rating); text = String(text || '').trim();
        if (!(rating >= 1 && rating <= 5)) return E('Pick a star rating.');
        if (text.length < 10) return E('Write at least 10 characters.');
        if (db.reviews.some(r => r.gameId === gid && key(r.user) === key(a.name) && r.status !== 'removed')) return E('You already reviewed this game.');
        a.reviewTimes = (a.reviewTimes || []).filter(t => now() - t < 60000);
        const flag = autoModerate(db, a, text); a.reviewTimes.push(now());
        db.reviews.push({ id:uid(), gameId:gid, user:a.name, rating, text:text.slice(0, 1000), at:now(), status:flag ? 'pending' : 'published', flag });
        if (flag) log(db, null, '🤖', `Auto-filter held a review by <strong>${esc(a.name)}</strong> on ${esc(byId[gid].title)}: ${esc(flag.reason)}.`);
        return flag ? OK('Thanks! Your review is waiting for a moderator to approve it.', { icon:'⏳', kind:'warn', alert:'🤖 New auto-flagged review' }) : OK('Review posted. Thanks for sharing!', { icon:'✅' });
      },
      deleteReview(db, actor, { id }) {
        const w = who(db, actor), r = db.reviews.find(x => x.id === id); if (!r) return E('Review not found.');
        const own = w.acct && key(r.user) === key(w.acct.name);
        if (!own && !can(w, 'remove')) return E('You can only delete your own reviews.');
        if (own) db.reviews = db.reviews.filter(x => x.id !== id); else { r.status = 'removed'; log(db, w, '🗑️', `Review by <strong>${esc(r.user)}</strong> removed.`); }
        db.reports = db.reports.filter(x => x.reviewId !== id);
        return OK(own ? 'Your review was deleted.' : 'Review removed.', { icon:'🗑️' });
      },
      report(db, actor, { id, reason, note }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        if (lockOn(db, 'reviews') && w.lvl < 1) return E('Reports are paused during the lockdown. Staff are still watching.');
        const r = db.reviews.find(x => x.id === id); if (!r) return E('Review not found.');
        if (db.reports.some(x => x.reviewId === id && key(x.by) === key(w.acct.name))) return E('You already reported this review.');
        db.reports.push({ id:uid(), reviewId:id, reason:REASON_LABEL[reason] ? reason : 'abuse', note:String(note || '').slice(0, 300), by:w.acct.name, at:now() });
        return OK('Report sent. Thanks for helping keep GameVault friendly.', { icon:'⚑', alert:'⚑ New user report' });
      },

      /* chat */
      chat(db, actor, { text }, extra) {
        const w = who(db, actor); text = String(text || '').trim(); if (!text) return { ok:true };
        if (text.startsWith('/')) return command(db, w, text, extra);
        const blocked = chatBlocked(db, w); if (blocked) return { ok:false, reply:blocked, replyKind:'bad' };
        if (db.settings.links && w.lvl < 1 && LINK_RE.test(text)) return { ok:false, reply:'Links aren’t allowed in chat.', replyKind:'warn' };
        const clean = (db.settings.aiFilter ? maskBad(text) : text).slice(0, 300);
        w.acct.lastMsg = now(); chatPush(db, { user:w.acct.name, text:clean });
        (clean.match(/@([A-Za-z0-9_\-]{3,20})/g) || []).slice(0, 5).forEach(m => { const t = db.accounts[key(m.slice(1))]; if (t && t !== w.acct) notify(db, t.name, '💬', `${w.acct.name} mentioned you: “${clean.slice(0, 80)}”`); });
        return { ok:true };
      },
      staffChat(db, actor, { text }, extra) {
        const w = who(db, actor); text = String(text || '').trim(); if (!text) return { ok:true };
        if (text.startsWith('/')) return command(db, w, text, extra);
        if (!w.acct || w.lvl < 0.3) return E('Staff chat is for Helpers and above.');
        if (w.acct.status !== 'active') return E('Banned accounts can’t chat.');
        const sc = db.staffChat || (db.staffChat = []), clean = text.slice(0, 500);
        sc.push({ id:uid(), at:now(), type:'msg', user:w.acct.name, text:clean, staff:true }); if (sc.length > 300) db.staffChat = sc.slice(-300);
        (clean.match(/@([A-Za-z0-9_\-]{3,20})/g) || []).slice(0, 5).forEach(m => { const t = db.accounts[key(m.slice(1))]; if (t && t !== w.acct && lvlOf(t.rank) >= 0.3) notify(db, t.name, '🛡️', `${w.acct.name} mentioned you in staff chat: “${clean.slice(0, 80)}”`); });
        return { ok:true };
      },
      deleteMsg(db, actor, { id }) {
        const w = who(db, actor); if (!can(w, 'chatDelete')) return E('Your rank can’t delete messages.');
        const m = db.chat.find(x => x.id === id) || (db.staffChat || []).find(x => x.id === id); if (!m) return E('Message not found.');
        if (m.user && lvlOf(rankOf(db, m.user)) >= w.lvl && (!w.acct || key(m.user) !== key(w.acct.name))) return E('You can’t delete messages from equal or higher ranks.');
        m.deleted = true; m.text = ''; log(db, w, '🗑️', `Deleted a chat message by <strong>${esc(m.user)}</strong>.`, 'chat'); return OK('Message deleted.');
      },

      /* moderation */
      warn:(db, a, x) => M.warn(db, who(db, a), x.name, x.reason), unwarn:(db, a, x) => M.unwarn(db, who(db, a), x.name),
      mute:(db, a, x) => M.mute(db, who(db, a), x.name, x.minutes, x.reason), unmute:(db, a, x) => M.unmute(db, who(db, a), x.name),
      ban:(db, a, x) => M.ban(db, who(db, a), x.name, !!x.perm, x.reason), unban:(db, a, x) => M.unban(db, who(db, a), x.name),
      rank:(db, a, x) => M.rank(db, who(db, a), x.name, x.rank), giftPerk:(db, a, x) => M.giftPerk(db, who(db, a), x.name, x.perk, parseInt(x.days) || 0, x.on !== false),
      kick:(db, a, x) => M.kick(db, who(db, a), x.name),
      suspend:(db, a, x) => M.suspend(db, who(db, a), x.name, parseHours(x.hours, 24), x.reason),
      gameBan:(db, a, x) => M.gameBan(db, who(db, a), x.name, x.game, x.hours === 0 || x.hours === '0' ? 0 : parseHours(x.hours, 24), x.reason),
      gameUnban:(db, a, x) => M.gameUnban(db, who(db, a), x.name, x.game),
      gameKick:(db, a, x) => M.gameKick(db, who(db, a), x.name, x.game),
      lockdown:(db, a, x) => M.lockdown(db, who(db, a), !!x.on, x.reason),
      lockArea(db, actor, { area, on }) { const w = who(db, actor); if (!can(w, 'lockdown')) return E('Only Superadmins and above can use lockdown.');
        if (!db.lockdown.areas.hasOwnProperty(area)) return E('Unknown area.'); db.lockdown.areas[area] = !!on; return { ok:true }; },
      slow:(db, a, x) => M.slow(db, who(db, a), x.s), clearChat:(db, a) => M.clear(db, who(db, a)),
      announce:(db, a, x) => M.announce(db, who(db, a), x),
      annDelete(db, actor, { id }) { const w = who(db, actor); if (!can(w, 'announce')) return E('Only Admins and above can manage announcements.');
        const ann = db.announcements.find(x => x.id === id); if (!ann) return E('Not found.');
        db.announcements = db.announcements.filter(x => x.id !== id); log(db, w, '🗑️', `Deleted announcement “${esc(ann.title || ann.body.slice(0, 40))}”.`, 'announce'); return OK('Announcement deleted.'); },
      note(db, actor, { name, text }) { const w = who(db, actor); if (!can(w, 'viewStaff')) return E('Staff only.'); const a = db.accounts[key(name)]; if (!a) return E('Not found.'); a.note = String(text || '').slice(0, 300); return OK('Note saved.', { icon:'📝' }); },
      resolveReport(db, actor, { id, action }) {
        const w = who(db, actor); if (!can(w, 'queue')) return E('Staff only.');
        const rep = db.reports.find(r => r.id === id); if (!rep) return E('Report already handled.');
        const rv = db.reviews.find(r => r.id === rep.reviewId), author = rv ? rv.user : 'Unknown', label = REASON_LABEL[rep.reason] || rep.reason;
        const same = db.reports.filter(r => r.reviewId === rep.reviewId).map(r => r.id), close = ids => { db.reports = db.reports.filter(r => !ids.includes(r.id)); };
        if (action === 'dismiss') { close([rep.id]); log(db, w, '✖', `Report on <strong>${esc(author)}</strong>'s review dismissed.`); return OK('Report dismissed.', { icon:'✖' }); }
        if (action === 'warn') { const r = M.warn(db, w, author, label.toLowerCase()); if (r.err) return r; close(same); return r; }
        if (action === 'remove') { if (rv) rv.status = 'removed'; close(same); const a = db.accounts[key(author)]; if (a) { addStrike(db, a); notify(db, a.name, '🗑️', `Your review on ${byId[rv.gameId]?.title || 'a game'} was removed (${label}).`); }
          log(db, w, '🗑️', `Review by <strong>${esc(author)}</strong> removed (${esc(label)}).`); return OK('Review removed.', { icon:'🗑️' }); }
        if (action === 'ban') { const r = M.ban(db, w, author, false, label.toLowerCase()); if (r.err) return r; if (rv) rv.status = 'removed'; close(same); return r; }
        return E('Unknown action.');
      },
      resolveFlag(db, actor, { id, action }) {
        const w = who(db, actor); if (!can(w, 'queue')) return E('Staff only.');
        const rv = db.reviews.find(r => r.id === id && r.status === 'pending'); if (!rv) return E('Already handled.');
        if (action === 'allow') { rv.status = 'published'; db.approved++; notify(db, rv.user, '✅', `Your review on ${byId[rv.gameId]?.title || 'a game'} was approved.`); log(db, w, '✅', `Held review by <strong>${esc(rv.user)}</strong> approved.`); return OK('Review approved and published.', { icon:'✅' }); }
        rv.status = 'removed'; const a = db.accounts[key(rv.user)]; if (a) addStrike(db, a);
        log(db, w, '🗑️', `Held review by <strong>${esc(rv.user)}</strong> rejected (${esc(rv.flag ? rv.flag.reason : 'auto-filter')}).`); return OK('Review rejected.', { icon:'🗑️' });
      },
      setting(db, actor, { k }) { const w = who(db, actor); if (!can(w, 'settings')) return E('Admins only.'); if (typeof DEFAULT_SETTINGS[k] !== 'boolean') return E('Unknown setting.');
        db.settings[k] = !db.settings[k]; log(db, w, db.settings[k] ? '✅' : '⏸', `Setting <strong>${esc(k)}</strong> ${db.settings[k] ? 'enabled' : 'disabled'}.`, 'system'); return OK(`${k} ${db.settings[k] ? 'enabled' : 'disabled'}.`); },
      threshold(db, actor, { k, v }) { const w = who(db, actor); if (!can(w, 'settings')) return E('Admins only.');
        const lim = { profanity:[0.1, 1], autoBanAt:[1, 50], botLimit:[1, 20] }[k]; if (!lim) return E('Unknown setting.');
        v = clamp(k === 'profanity' ? Math.round(+v * 100) / 100 : Math.round(+v), lim[0], lim[1]); if (isNaN(v)) return E('Enter a number.');
        db.settings[k] = v; log(db, w, '⚙️', `${esc(k)} changed to <strong>${v}</strong>.`, 'system'); return OK(`${k} set to ${v}.`); },
      clearLog(db, actor) { const w = who(db, actor); if (!can(w, 'clearLog')) return E('Admins only.'); db.log = []; log(db, w, '🧹', 'Action log cleared.', 'system'); return OK('Log cleared.'); },
      changeCode(db, actor, { role, code }) { const w = who(db, actor); if (!can(w, 'codes')) return E('Owner only.');
        if (!['admin', 'mod'].includes(role)) return E('Only Admin and Moderator have access codes. Owner, Co-Owner and Superadmin are account ranks.');
        code = String(code || '').trim(); if (code.length < 8) return E('Codes must be at least 8 characters.');
        const h = codeHash(code); if (['admin', 'mod'].some(r => r !== role && (db.codeOverrides[r] || CODE_HASHES[r]) === h)) return E('That code is already used by another role.');
        db.codeOverrides[role] = h; log(db, w, '🔑', `${RANKS[role].label} access code changed.`, 'system'); return OK(`${RANKS[role].label} code updated.`, { icon:'🔑' }); },
      resetCodes(db, actor) { const w = who(db, actor); if (!can(w, 'codes')) return E('Owner only.'); db.codeOverrides = {}; log(db, w, '🔑', 'Access codes restored to defaults.', 'system'); return OK('Default codes restored.'); },
      resetData(db, actor) { const w = who(db, actor); if (!can(w, 'reset')) return E('Owner only.'); const keep = { settings:db.settings, codeOverrides:db.codeOverrides };
        const owners = Object.fromEntries(Object.entries(db.accounts).filter(([, a]) => a.rank === 'owner'));
        Object.keys(db).forEach(k => delete db[k]); Object.assign(db, newDb(), keep); db.accounts = owners; log(db, w, '🧨', 'All site data was reset (Owner accounts kept).', 'system'); return OK('All data reset.', { icon:'🧨', resetAll:true }); },
    };

    /* ══ VIEW: what a given person is allowed to see ══ */
    /* ── staff training: shared by the website and the Discord bot ──
       trial: Helper → Trial Moderator · ridealong: Trial Moderator → Moderator · admin (optional): Head Moderator → Admin.
       Hosts: Head Moderators+ on the site (Superadmins+ for Admin Training), or a linked Discord Head Moderator+ (Superadmin+). */
    const TR_TYPES = {
      trial:     { label:'Helper Training', emoji:'🎓', aka:'Trial', need:'helper',   to:'trialmod', host:1.5, hostD:5, dNeed:2, dTo:'Trial Moderator', hostName:'Head Moderator+' },
      ridealong: { label:'Trial Mod Training', emoji:'🚓', aka:'Ride Along', need:'trialmod', to:'mod',      host:1.5, hostD:5, dNeed:3, dTo:'Moderator',       hostName:'Head Moderator+' },
      admin:     { label:'Head Mod Training', emoji:'🛡️', need:'headmod',  to:'admin',    host:3, hostD:7, dNeed:5, dTo:'Admin',           hostName:'Superadmin+', optional:true },
      headmod:   { label:'Mod Training', emoji:'🧑‍⚖️', need:'mod',   to:'headmod',  host:2, hostD:6, dNeed:4, dTo:'Head Moderator',  hostName:'Admin+' },
      superadmin:{ label:'Admin Training', emoji:'⭐', need:'admin', to:'superadmin', host:4, hostD:8, dNeed:6, dTo:'Superadmin', hostName:'Co-Owner+', optional:true },
      // team (division) tryouts: join a staff team. minLvl = lowest site rank that can try out
      t_support: { label:'Support Team Tryout', emoji:'🛟', team:'Support Team', minLvl:0.3, host:1.5, hostD:5, dNeed:2, dTo:'Support Team', hostName:'Head Moderator+' },
      t_appeals: { label:'Appeals Team Tryout', emoji:'⚖️', team:'Appeals Team', minLvl:1,   host:2,   hostD:6, dNeed:4, dTo:'Appeals Team', hostName:'Admin+' },
      t_events:  { label:'Events Team Tryout',  emoji:'🎉', team:'Events Team',  minLvl:0,   host:1.5, hostD:5, dNeed:0, dTo:'Events Team',  hostName:'Head Moderator+' },
      t_media:   { label:'Media Team Tryout',   emoji:'📸', team:'Media Team',   minLvl:0,   host:1.5, hostD:5, dNeed:0, dTo:'Media Team',   hostName:'Head Moderator+' },
    };
    const TR_ALIAS = { trial:'trial', ridealong:'ridealong', ride:'ridealong', ra:'ridealong', admin:'admin', admintraining:'admin', headmod:'headmod', headmoderator:'headmod', hm:'headmod', headmodtraining:'headmod', helpertraining:'trial', trialmodtraining:'ridealong', trialtraining:'ridealong', modtraining:'headmod', superadmin:'superadmin', super:'superadmin', sa:'superadmin', support:'t_support', supportteam:'t_support', appeals:'t_appeals', appealsteam:'t_appeals', events:'t_events', eventsteam:'t_events', media:'t_media', mediateam:'t_media', tsupport:'t_support', tappeals:'t_appeals', tevents:'t_events', tmedia:'t_media' };
    TR_ALIAS.headmodtraining = 'admin'; TR_ALIAS.admintraining = 'superadmin';
    const TR_NEXT = { helper:'trial', trialmod:'ridealong', mod:'headmod', headmod:'admin', admin:'superadmin' };   // "/training request" with no type picks the one for your rank
    // management promotions: one training per management rank. prev = the role you need first; exec ranks are run by Owners (Directive: Co-Owner+)
    const MT_DEF = [['mt', 'Management Team', '👔', null, 1], ['dcm', 'Deputy Community Manager', '🌐', 'mt', 2], ['cm', 'Community Manager', '🌐', 'dcm', 3], ['dsm', 'Deputy Staff Manager', '📋', 'mt', 4],
      ['sm', 'Staff Manager', '📋', 'dsm', 5], ['hos', 'Head of Staff', '🧭', 'sm', 6], ['shos', 'Senior Head of Staff', '🧭', 'hos', 7], ['vp', 'Vice President', '🕴️', 'shos', 8], ['svp', 'Senior Vice President', '🕴️', 'vp', 9],
      ['pres', 'President', '🕴️', 'svp', 10], ['chair', 'Chairman', '🕴️', 'pres', 11], ['dir', 'Directive', '🔱', 'chair', 12]];
    const MT_LABEL = Object.fromEntries(MT_DEF.map(d => [d[0], d[1]]));
    for (const [k, label, icon, prev, ml] of MT_DEF) {
      if (k === 'pres' || k === 'chair') continue;   // President and Chairman are appointed, not trained
      const exec = ml >= 8;
      TR_TYPES['m_' + k] = { label:(prev ? `${MT_LABEL[prev]} Training${k === 'dcm' ? ' (Community)' : k === 'dsm' ? ' (Staff)' : ''}` : 'Management Tryout'), emoji:icon, mgmt:k, prev, mlvl:ml, exec, need:null, to:null, toLabel:label, host:k === 'dir' ? 4 : exec ? 5 : 4, hostD:k === 'dir' ? 8 : exec ? 9 : 8, dNeed:99, dTo:label,
        hostName:k === 'dir' ? 'Co-Owner+' : exec ? 'Owner' : 'higher manager or Co-Owner+', mgmtTr:true };
      for (const a of [k, 'm' + k, 'mgmt' + k, label.toLowerCase().replace(/[^a-z]/g, '')]) TR_ALIAS[a] = 'm_' + k;
    }
    // Management Board training: for management members and Superadmins who aren't on the board yet. Run by Co-Owners+, needs 5+ people.
    TR_TYPES.m_board = { label:'Management Board Training', emoji:'⚖️', board:true, exec:true, minPeople:5, need:null, to:null, toLabel:'Management Board member', host:4, hostD:8, dNeed:99, dTo:'Management Board', hostName:'Co-Owner+', mgmtTr:true };
    for (const a of ['board', 'mboard', 'managementboard', 'bod', 'boardofdirectors', 'managementboardtraining', 'boardtraining']) TR_ALIAS[a] = 'm_board';
    const trMinPeople = t => t ? (t.minPeople || (t.exec ? 3 : 0)) : 0;
    TR_ALIAS.admin = 'admin';   // "admin" stays Admin Training
    const trElig = (t, acct) => { if (!acct) return false; if (t.board) return lvlOf(acct.rank) >= 0.3 && lvlOf(acct.rank) < 4 && !onBoard(acct) && (mgmtOf(acct).some(k => k !== 'mi') || acct.rank === 'superadmin'); if (t.team) return lvlOf(acct.rank) >= t.minLvl && !(acct.teams || []).includes(t.team); if (!t.mgmt) return acct.rank === t.need; const L = ((acct.mgmt) || []); if (L.includes(t.mgmt)) return false; return t.prev ? L.includes(t.prev) : lvlOf(acct.rank) >= 1 && !L.filter(k => k !== 'mi').length; };
    const trNeedText = t => t.board ? 'management members and Superadmins who aren\'t on the Management Board yet' : t.team ? (t.minLvl ? `${(RANK_ORDER.map(k => RANKS[k]).find(r => r.lvl >= t.minLvl) || RANKS.owner).label}s and above who aren't in the ${t.team} yet` : `anyone who isn't in the ${t.team} yet`) : t.mgmt ? (t.prev ? MT_LABEL[t.prev].replace(/Head of Staff$|$/, m => m ? 'Heads of Staff' : 's') : 'Moderators+ who aren\'t in management yet') : RANKS[t.need].label + 's';
    const trToLabel = t => t.board ? t.toLabel : t.team ? `${t.team} member` : t.mgmt ? t.toLabel : RANKS[t.to].label;
    const aToLabel = t => { const l = trToLabel(t); return (/^[AEIOU]/.test(l) ? 'an ' : 'a ') + l; };
    const roomName = x => 'ABC'.includes(x) ? `Interview Room ${x}` : `Room ${x} in the Training Wing`;
    function trPromote(t, acct) {
      if (t.board) { const S0 = boardSeats(seatDb), k0 = key(acct.name); if (!S0.includes(k0)) seatDb.boardSeats = [...S0, k0]; return; }
      if (t.team) { const T = acct.teams || (acct.teams = []); if (!T.includes(t.team)) T.push(t.team); return; }
      if (!t.mgmt) { acct.rank = t.to; return; }
      const L = (acct.mgmt || []).filter(k => k !== t.prev || k === 'mt'); if (!L.includes(t.mgmt)) L.push(t.mgmt); if (!L.includes('mt')) L.push('mt'); if (!L.includes('mi')) L.push('mi'); acct.mgmt = L;
    }
    const trList = db => db.training || (db.training = {});
    // rooms D–W in the Training Wing: one room per training (Interview Rooms A–C are for interviews and group sessions)
    const TR_ROOM = { trial:'T', ridealong:'U', headmod:'V', admin:'W', m_mt:'D', m_dcm:'E', m_cm:'F', m_dsm:'G', m_sm:'H', m_hos:'I', m_shos:'J', t_support:'K', m_vp:'L', m_svp:'M', t_appeals:'N', t_events:'O', m_dir:'P', superadmin:'Q', t_media:'R', m_board:'X' };
    const dLvl = id => (id && opt.discordLevel ? opt.discordLevel(id) || 0 : 0);
    function trSchedule(db, w, ref, when) {
      const r = trFind(db, ref, 'accepted'); if (!r) return E(`No training in progress for “${ref}”. Accept it first.`);
      const t = TR_TYPES[r.type], mine = r.trainerName && key(r.trainerName) === key(w.acct.name);
      if (!mine && !canHost(t, trActor(db, w))) return E('Only the trainer (or someone who can host it) can set the time.');
      const m = String(when).trim().toLowerCase().replace(/^in\s+/, '').match(/^(\d+)\s*(m|min|mins|h|hr|hrs|hours?|d|days?)?$/); if (!m) return E('Say how long until it starts, e.g. 30m, 2h or 1d.');
      const ms = +m[1] * (/^d/.test(m[2] || '') ? 864e5 : /^h/.test(m[2] || '') ? 36e5 : 60e3); if (ms < 60e3 || ms > 14 * 864e5) return E('Pick a time between 1 minute and 14 days from now.');
      r.when = now() + ms; r.reminded = ms <= TR_REMIND;
      const at = `in ${m[1]}${(m[2] || 'm')[0]}`;
      const rem = r.reminded ? '' : ' A reminder comes 15 minutes before.';
      if (r.user) notify(db, r.user, '📅', `Your ${t.label} with ${r.trainer} starts ${at}.${rem}`);
      trEmit('schedule', r, w.acct.name);
      return OK(`📅 ${t.label} #${r.id} starts ${at}.${r.reminded ? '' : ` ${r.user || r.discordTag} and you get a reminder 15 minutes before.`}`, { icon:'📅', request:r });
    }
    function trStats(db, since) {
      const by = {}, add = (n, k) => { if (!n) return; const x = by[key(n)] || (by[key(n)] = { name:n, passed:0, notyet:0, sessions:0, rs:0, rn:0 }); x[k]++; };
      for (const r of Object.values(trList(db))) if ((r.doneAt || 0) >= since && (r.status === 'passed' || r.status === 'failed')) add(r.trainerName || r.trainer || r.by, r.status === 'passed' ? 'passed' : 'notyet');
      for (const s of Object.values(db.sessions || {})) if ((s.endedAt || s.at || 0) >= since && s.status === 'done') add(s.hostName, 'sessions');
      for (const r of Object.values(trList(db))) if (r.rating && (r.rating.at || 0) >= since && by[key(r.trainerName || r.trainer || '')]) { const x = by[key(r.trainerName || r.trainer)]; x.rs += r.rating.s; x.rn++; }
      return Object.values(by).map(x => ({ ...x, total:x.passed + x.notyet + x.sessions, stars:x.rn ? Math.round(x.rs / x.rn * 10) / 10 : null })).sort((a, b) => b.total - a.total);
    }
    const monthStart = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); };
    function trStatsText(db) {
      const L = trStats(db, monthStart()).slice(0, 10);
      return '🏅 Top trainers this month\n' + (L.length ? L.map((x, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${x.name}: ${x.total} (🎉 ${x.passed} passed · 📝 ${x.notyet} not yet · 🎙️ ${x.sessions} sessions)${x.stars ? ` · ⭐ ${x.stars} (${x.rn})` : ''}`).join('\n') : 'No trainings finished yet this month.');
    }
    // runs every 30 s on the server: 15-minute reminders and closing requests nobody picked up in 7 days
    function tick(db) {
      let changed = liftExpired(db); if (meetTick(db)) changed = true; const t0 = now();
      for (const r of Object.values(trList(db))) {
        const t = TR_TYPES[r.type]; if (!t) continue;
        if (r.status === 'open' && t0 - (r.at || t0) > TR_EXPIRE) {
          r.status = 'expired'; r.doneAt = t0; r.by = 'GameVault'; changed = true;
          if (r.user) notify(db, r.user, '⌛', `Your ${t.label} request #${r.id} closed after 7 days without a trainer. Sorry! Request it again whenever you like.`);
          log(db, { label:'GameVault' }, '⌛', `${esc(t.label)} request #${r.id} expired after 7 days.`, 'staff'); trEmit('expire', r);
        }
        if (r.status === 'accepted' && r.when && !r.reminded && t0 >= r.when - TR_REMIND && t0 < r.when + 30 * 60e3) {
          r.reminded = true; changed = true;
          for (const n of [r.user, r.trainerName]) if (n) notify(db, n, '⏰', `${t.label} #${r.id} starts in about 15 minutes · ${'ABC'.includes(r.room) ? `Interview Room ${r.room}` : `Room ${r.room} in the Training Wing`} (/tc).`);
          trEmit('remind', r);
        }
      }
      return changed;
    }
    // daily challenge: the same 10 practice cases for everyone each day; first try counts
    const dayKey = () => new Date().toISOString().slice(0, 10);
    function dailyView(db, w) {
      const d = db.daily && db.daily.date === dayKey() ? db.daily : { date:dayKey(), scores:{} };
      const top = Object.values(d.scores).sort((a, b) => b.r - a.r || a.at - b.at).slice(0, 10).map(x => [x.name, x.r]);
      return { date:d.date, top, mine:w.acct && d.scores[key(w.acct.name)] ? d.scores[key(w.acct.name)].r : null, players:Object.keys(d.scores).length };
    }
    const trEmit = (evt, r, by) => { try { opt.onTraining && opt.onTraining(evt, r, by); } catch (_) {} };
    // who is acting: { name (site account or null), label, siteLvl, dLvl, discordId, discordTag }
    function trActor(db, w) { const a = w.acct; return { mtop:a ? Math.max(0, ...((a.mgmt || []).map(k => (MT_DEF.find(d => d[0] === k) || [0, 0, 0, 0, 0])[4]))) : 0, name:a ? a.name : null, label:w.label, siteLvl:w.lvl, discordId:a && a.discordId || null, discordTag:a && a.discordTag || null, dLvl:dLvl(a && a.discordId) }; }
    const canHost = (t, a) => a.siteLvl >= t.host || a.dLvl >= t.hostD || (!!t.mgmt && !t.exec && (a.mtop || 0) > t.mlvl);
    const TR_RETAKE = 3 * 864e5, TR_EXPIRE = 7 * 864e5, TR_REMIND = 15 * 60e3;
    const sameReq = (r, who) => (who.name && r.user && key(r.user) === key(who.name)) || (who.discordId && r.discordId === who.discordId);
    function trFind(db, ref, status) {
      const all = Object.values(trList(db)), n = String(ref || '').replace(/^#/, '');
      if (/^\d+$/.test(n) && trList(db)[n]) return trList(db)[n];
      return all.filter(r => (!status || r.status === status) && ((r.user && key(r.user) === key(n)) || (r.discordTag && r.discordTag.toLowerCase() === n.toLowerCase()))).sort((x, y) => y.at - x.at)[0] || null;
    }
    // who: { name, discordId, discordTag }; opts.checked = the Discord bot already checked their Discord rank
    function trCreate(db, who, type, form, opts = {}) {
      const t = TR_TYPES[TR_ALIAS[String(type || '').toLowerCase().replace(/[\s_-]/g, '')]]; if (!t) return E('Training types: trial, ridealong, headmod, admin, superadmin, a team (support, appeals, events, media), a management rank (mt, dcm, cm, dsm, sm, hos, shos, vp, svp, dir), or board (Management Board).');
      const tk = Object.keys(TR_TYPES).find(k => TR_TYPES[k] === t);
      const acct = who.name ? db.accounts[key(who.name)] : null;
      if (!opts.checked) {
        if (!acct) return E('Please sign in first.');
        if (!trElig(t, acct)) return E(`${t.emoji} ${t.label} is for ${trNeedText(t)} only.`);
      }
      if (Object.values(trList(db)).some(r => r.type === tk && (r.status === 'open' || r.status === 'accepted') && sameReq(r, who))) return E(`You already have a ${t.label} request waiting.`);
      const lastNo = Object.values(trList(db)).filter(r => r.type === tk && r.status === 'failed' && sameReq(r, who)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))[0];
      if (lastNo && now() - (lastNo.doneAt || 0) < TR_RETAKE) { const h = Math.ceil(((lastNo.doneAt || 0) + TR_RETAKE - now()) / 36e5); return E(`⏳ You can request ${t.label} again in ${h >= 24 ? `${Math.ceil(h / 24)} day${Math.ceil(h / 24) === 1 ? '' : 's'}` : `${h} hour${h === 1 ? '' : 's'}`} (there's a 3-day wait after "Not yet"). Practise in the Training Center meanwhile!`); }
      db.trNext = (db.trNext || 0) + 1;
      const r = trList(db)[db.trNext] = { id:db.trNext, type:tk, user:acct ? acct.name : (who.name || null), discordId:who.discordId || (acct && acct.discordId) || null, discordTag:who.discordTag || (acct && acct.discordTag) || null,
        at:now(), status:'open', avail:String(form && form.avail || '').slice(0, 300), ready:String(form && form.ready || '').slice(0, 900), notes:String(form && form.notes || '').slice(0, 900), src:opts.src || 'site' };
      log(db, { label:r.user || r.discordTag || 'Discord' }, t.emoji, `<strong>${esc(r.user || r.discordTag)}</strong> requested ${esc(t.label)} #${r.id}.`, 'staff');
      trEmit('new', r);
      return OK(`${t.emoji} Your ${t.label} request #${r.id} was sent! ${/^[AEIOU]/.test(t.hostName) ? 'An' : 'A'} ${t.hostName} will pick it up.`, { icon:t.emoji, data:{ id:r.id }, request:r });
    }
    // a: actor from trActor (or built by the bot). action: accept | deny | pass | fail | cancel
    function trAct(db, a, action, ref, why, card) {
      const want = { accept:'open', deny:'open', pass:'accepted', fail:'accepted', cancel:null }[action];
      { const r0 = action === 'pass' && trFind(db, ref, 'accepted'), t0 = r0 && TR_TYPES[r0.type]; if (t0 && t0.exec && !a.fromSession) return E(`${t0.emoji} ${t0.label} needs ${trMinPeople(t0)}+ people. Run it as a session with a panel: /training host ${r0.type === 'm_board' ? 'board' : r0.type}, then grade it there.`); }
      if (want === undefined) return E('Unknown training action.');
      const r = trFind(db, ref, want || null); if (!r) return E(`No ${want ? want + ' ' : ''}training request for “${ref}”.`);
      const t = TR_TYPES[r.type];
      if (action === 'cancel') {
        if (!sameReq(r, a) && !canHost(t, a)) return E('You can only cancel your own request.');
        if (r.status !== 'open' && r.status !== 'accepted') return E('That request is already finished.');
        r.status = 'cancelled'; r.doneAt = now(); r.by = a.label; trEmit('cancel', r, a); return OK(`Cancelled ${t.label} request #${r.id}.`);
      }
      if (r.status !== want) return E(`Request #${r.id} is ${r.status}, not ${want}.`);
      if (!canHost(t, a)) return E(`Only ${t.hostName} can run ${t.label}s.`);
      if (sameReq(r, a)) return E('You can\'t run your own training.');
      const who = r.user || r.discordTag || 'them';
      if (action === 'accept') {
        const busy = new Set(Object.values(trList(db)).filter(x => x.status === 'accepted').map(x => x.room));
        r.status = 'accepted'; r.trainer = a.label; r.trainerName = a.name; r.trainerDiscord = a.discordId || null; r.acceptedAt = now(); r.room = TR_ROOM[r.type] || ['A', 'B', 'C'].find(x => !busy.has(x)) || 'A';
        if (r.user) notify(db, r.user, t.emoji, `${a.label} accepted your ${t.label}! Meet them in ${roomName(r.room)} at the Training Center (/tc).`);
        log(db, { label:a.label }, '✅', `Accepted ${esc(t.label)} #${r.id} for <strong>${esc(who)}</strong> (Room ${r.room}).`, 'staff');
        trEmit('accept', r, a); return OK(`✅ You're running ${who}'s ${t.label}. Meet in ${roomName(r.room)} (/tc). Then /pass ${who} or /fail ${who} [feedback].`, { icon:'✅', request:r });
      }
      r.why = String(why || '').slice(0, 500); r.doneAt = now(); r.by = a.label;
      if ((action === 'pass' || action === 'fail') && Array.isArray(card) && card.length) r.card = card.slice(0, 10).map(x => ({ c:String(x && x.c || '').slice(0, 90), s:Math.max(0, Math.min(2, Math.round(+(x && x.s) || 0))) })).filter(x => x.c);
      const cardTxt = r.card && r.card.length ? ` Scorecard ${r.card.reduce((n, x) => n + x.s, 0)}/${r.card.length * 2}.` : '';
      if (action === 'deny' || action === 'fail') {
        r.status = action === 'deny' ? 'denied' : 'failed';
        if (r.user) notify(db, r.user, action === 'deny' ? '❌' : '📝', action === 'deny' ? `Your ${t.label} request was denied${r.why ? `: ${r.why}` : '.'}` : `You didn't pass your ${t.label} this time${r.why ? `. Feedback: ${r.why}` : ''}.${cardTxt} Your full report is in the Training Center (🎓 Me tab). You can request again in 3 days.`);
        log(db, { label:a.label }, action === 'deny' ? '❌' : '📝', `${action === 'deny' ? 'Denied' : 'Not passed:'} ${esc(t.label)} #${r.id} for <strong>${esc(who)}</strong>.`, 'staff');
        trEmit(action, r, a); return OK(action === 'deny' ? `❌ Denied ${who}'s ${t.label}.` : `📝 Marked ${who}'s ${t.label} as not passed. They got your feedback.`, { request:r });
      }
      // pass: promote on the site (Discord is promoted by the bot)
      r.status = 'passed'; r.sitePromoted = false;
      const acct = r.user && db.accounts[key(r.user)];
      if (acct && trElig(t, acct)) {
        trPromote(t, acct); r.sitePromoted = true;
        notify(db, acct.name, '🎉', `You passed your ${t.label}! You're now ${aToLabel(t)}.${cardTxt} Rate your trainer in the Training Center (🎓 Me tab).`);
        chatPush(db, { type:'system', text:`🎉 ${acct.name} passed their ${t.label} and is now ${aToLabel(t)}!` });
      }
      log(db, { label:a.label }, '🎉', `<strong>${esc(who)}</strong> passed ${esc(t.label)} #${r.id}${r.sitePromoted ? ` and is now ${aToLabel(t)}` : ''}.`, t.mgmt ? 'rank' : 'staff');
      trEmit('pass', r, a);
      return OK(`🎉 ${who} passed! ${r.sitePromoted ? `They're now ${aToLabel(t)} on the site` : 'Site rank unchanged (no matching site account)'}${r.discordId ? ' and Discord is being updated.' : '.'}`, { icon:'🎉', request:r });
    }
    /* account linking: the bot makes a code, the player types /link <code> on the site */
    function linkCode(db, discordId, discordTag) {
      const t = now(); db.linkCodes = Object.fromEntries(Object.entries(db.linkCodes || {}).filter(([, v]) => v.exp > t));
      let code; do { code = String(100000 + Math.floor(Math.random() * 900000)); } while (db.linkCodes[code]);
      db.linkCodes[code] = { discordId:String(discordId), discordTag:String(discordTag || '').slice(0, 40), exp:t + 30 * 60000 };
      const linked = Object.values(db.accounts).find(a => a.discordId === String(discordId));
      return { code, linkedTo:linked ? linked.name : null };
    }
    const siteNameFor = (db, discordId) => { const a = Object.values(db.accounts).find(x => x.discordId === String(discordId)); return a ? a.name : null; };
    Object.assign(ops, {
      linkDiscord(db, actor, { code }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        const c = (db.linkCodes || {})[String(code || '').replace(/\D/g, '')];
        if (!c || c.exp < now()) return E('That code is wrong or expired. Type /link in Discord to get a new one.');
        for (const a of Object.values(db.accounts)) if (a.discordId === c.discordId) { delete a.discordId; delete a.discordTag; }
        w.acct.discordId = c.discordId; w.acct.discordTag = c.discordTag; delete db.linkCodes[String(code).replace(/\D/g, '')];
        for (const r of Object.values(trList(db))) if (!r.user && r.discordId === c.discordId) r.user = w.acct.name;
        log(db, w, '🔗', `<strong>${esc(w.acct.name)}</strong> linked Discord ${esc(c.discordTag)}.`, 'staff');
        try { opt.onLink && opt.onLink(w.acct.name, c.discordId); } catch (_) {}
        return OK(`🔗 Linked to Discord ${c.discordTag}! Training passes now update both.`, { icon:'🔗' });
      },
      // "That wasn't me": throw away any pending Discord verification codes for your account
      verifyCancel(db, actor) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        let n = 0; for (const [c, v] of Object.entries(db.verifyCodes || {})) if (key(v.name) === key(w.acct.name)) { delete db.verifyCodes[c]; n++; }
        if (n) log(db, w, '🛑', `<strong>${esc(w.acct.name)}</strong> cancelled a Discord verification request.`, 'staff');
        return n ? OK('Cancelled. Nobody can use that code now.', { icon:'🛑' }) : E('There is no code waiting.');
      },
      unlinkDiscord(db, actor) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w)); if (!w.acct.discordId) return E('Your account isn\'t linked.');
        delete w.acct.discordId; delete w.acct.discordTag; return OK('Unlinked from Discord.');
      },
      trainingRequest(db, actor, { type, avail, ready, notes }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        return trCreate(db, { name:w.acct.name, discordId:w.acct.discordId, discordTag:w.acct.discordTag }, type, { avail, ready, notes });
      },
      trainingAct(db, actor, { action, id, why, card }) { const w = who(db, actor); if (!w.acct) return E(needAcct(w)); return trAct(db, trActor(db, w), action, id, why, card); },
      trainingStep(db, actor, { id, to }) { const w = who(db, actor); if (!w.acct) return E(needAcct(w)); return trStep(db, w, id, to); },
      trainingRate(db, actor, { id, stars, note }) { const w = who(db, actor); return trRate(db, w, id, stars, note); },
    });
    // live progress through a 1-on-1: the trainer moves the step along, the trainee sees it
    function trStep(db, w, ref, to) {
      const r = trFind(db, ref, 'accepted'); if (!r) return E(`No training in progress for “${ref}”.`);
      const t = TR_TYPES[r.type], mine = r.trainerName && w.acct && key(r.trainerName) === key(w.acct.name);
      if (!mine && !canHost(t, trActor(db, w))) return E('Only the trainer can move the steps.');
      const cur = r.step || 0, v = String(to || 'next').toLowerCase(), n = v === 'next' ? cur + 1 : v === 'back' ? cur - 1 : parseInt(v, 10) - 1;
      if (!Number.isFinite(n)) return E('Usage: /training step <#id> <next|back|number>');
      r.step = Math.max(0, Math.min(20, n)); r.stepAt = now();
      return OK(`➡️ ${t.label} #${r.id}: step ${r.step + 1}.`, { icon:'➡️', request:r });
    }
    // trainees rate their trainer once, up to 14 days after the result
    function trRate(db, w, ref, stars, note) {
      if (!w.acct) return E('Please sign in first.');
      const n = String(ref || '').replace(/^#/, ''), r = trList(db)[n];
      if (!r || !r.user || key(r.user) !== key(w.acct.name)) return E('You can only rate your own trainings.');
      if (r.status !== 'passed' && r.status !== 'failed') return E('You can rate it once it\'s finished.');
      if (r.rating) return E('You already rated this training. Thanks!');
      if (now() - (r.doneAt || 0) > 14 * 864e5) return E('Ratings close 14 days after the training.');
      const st = Math.round(+stars); if (!(st >= 1 && st <= 5)) return E('Give 1 to 5 stars.');
      r.rating = { s:st, note:String(note || '').slice(0, 300), at:now() };
      const t = TR_TYPES[r.type];
      if (r.trainerName) notify(db, r.trainerName, '⭐', `${w.acct.name} rated your ${t.label} ${'★'.repeat(st)}${'☆'.repeat(5 - st)}${r.rating.note ? `: “${r.rating.note}”` : ''}`);
      trEmit('rate', r, { label:w.acct.name });
      return OK(`⭐ Thanks! You gave ${r.trainer || 'your trainer'} ${st}/5.`, { icon:'⭐' });
    }
    // everything a trainee needs about their own trainings: history with reports, queue spot, retake waits
    function trMine(db, w, online) {
      if (!w.acct) return null;
      const all = Object.values(trList(db)).filter(r => r.user && key(r.user) === key(w.acct.name)), t0 = now();
      const hist = all.filter(r => ['passed', 'failed', 'denied', 'expired', 'cancelled'].includes(r.status)).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 20)
        .map(r => ({ id:r.id, type:r.type, status:r.status, trainer:r.trainer || r.by || null, at:r.at, doneAt:r.doneAt || null, why:r.why || '', card:r.card || null, rating:r.rating ? r.rating.s : null, canRate:(r.status === 'passed' || r.status === 'failed') && !r.rating && !!r.trainer && t0 - (r.doneAt || 0) < 14 * 864e5 }));
      const hostsOn = tk => (online || []).filter(o => o && o.name && key(o.name) !== key(w.acct.name)).filter(o => { const ww = who(db, { name:o.name }); return ww.acct && canHost(TR_TYPES[tk], trActor(db, ww)); }).length;
      const open = all.filter(r => r.status === 'open').map(r => { const q = Object.values(trList(db)).filter(x => x.status === 'open' && x.type === r.type).sort((a, b) => a.at - b.at); return { id:r.id, type:r.type, pos:q.findIndex(x => x.id === r.id) + 1, of:q.length, hosts:hostsOn(r.type), expires:(r.at || t0) + TR_EXPIRE }; });
      const waits = {}; for (const r of all) if (r.status === 'failed' && t0 - (r.doneAt || 0) < TR_RETAKE) waits[r.type] = Math.max(waits[r.type] || 0, (r.doneAt || 0) + TR_RETAKE);
      return { hist, open, waits, passed:all.filter(r => r.status === 'passed').length };
    }
    function trView(db, w) {
      const staff = w.lvl >= 0.3, t = now(), mine = r => w.acct && ((r.user && key(r.user) === key(w.acct.name)) || (r.trainerName && key(r.trainerName) === key(w.acct.name)));
      return Object.values(trList(db)).filter(r => (r.status === 'open' || r.status === 'accepted' || t - (r.doneAt || r.at) < 7 * 864e5) && (staff || mine(r)))
        .map(r => ({ id:r.id, type:r.type, user:r.user || r.discordTag, trainer:r.trainer || null, trainerName:r.trainerName || null, status:r.status, room:r.room || null, at:r.at, avail:staff ? r.avail : '', step:r.step || 0, when:r.when || null, doneAt:r.doneAt || null, ready:staff || mine(r) ? r.ready || '' : '' }))
        .sort((a, b) => b.at - a.at).slice(0, 40);
    }
    /* ── training sessions: a host runs a Trial / Ride Along / Admin Training with sections and a grade panel ── */
    const TR_SECTIONS = {
      intro:      { label:'Introduction',  icon:'👋' },
      quiz:       { label:'Rules quiz',    icon:'📝' },
      practice:   { label:'Practice yard', icon:'🎯' },
      situations: { label:'Situations',    icon:'🧭' },
      interview:  { label:'Interview',     icon:'🎤' },
    };
    const SEC_ALIAS = { intro:'intro', introduction:'intro', quiz:'quiz', rules:'quiz', rulesquiz:'quiz', practice:'practice', practiceyard:'practice', yard:'practice', situations:'situations', situation:'situations', scenarios:'situations', interview:'interview' };
    // [question, [choices], index of the right answer]
    const TR_QUIZ = [
      ['Someone posts the same message 6 times in a row. What do you do first?', ['Ban them', 'Mute them for a few minutes', 'Ignore it', 'Kick them'], 1, 'A short mute stops the spam without being harsher than needed. Ban only if they keep going after mutes.'],
      ['A player asks for your password "to verify" you. What is it?', ['A normal staff check', 'A scam: never share it, report them', 'Fine if they are an Admin', 'A bug'], 1, "Real staff never ask for passwords. It's always a scam: don't share it and report them."],
      ['Who can give someone the Moderator rank?', ['Any staff member', 'Trial Moderators', 'Admins and above', 'Helpers'], 2, "Ranks are given by Admins and above (Superadmins up to Admin). Lower staff can't promote."],
      ['A friend breaks the rules. You should…', ['Let it slide', 'Treat them like anyone else', 'Ban them harder', 'Ask them to leave quietly'], 1, "Rules are the same for everyone. Favouring friends breaks players' trust in staff."],
      ['What should a warning include?', ['Nothing, just warn', 'A short, clear reason', 'A joke', 'Their password'], 1, 'A clear reason tells the player what to stop doing and makes the log useful for other staff.'],
      ['Someone is upset and arguing with you. Best move?', ['Argue back', 'Stay calm, explain the rule, involve a senior if needed', 'Mute them right away', 'Leave the server'], 1, 'Calm staff calm players down. Explain the rule, and pass it up if it keeps going.'],
      ['Where do you report a serious problem (threats, scams)?', ['Public chat', 'To a Head Moderator / Admin', 'Nowhere', 'On social media'], 1, "Serious problems go to a Head Moderator or Admin, not public chat, so they're handled properly and privately."],
      ['Before punishing someone you should…', ['Check what really happened', 'Punish fast, ask later', 'Ask the player to punish themselves', 'Flip a coin'], 0, 'Check the chat and the log first. Punishing the wrong person is worse than acting a minute later.'],
    ];
    const TR_SITUATIONS = [
      ['Two players are insulting each other in chat. One says the other started it.', ['Warn both and ask them to stop', 'Ban the one who complained', 'Do nothing', 'Mute everyone in chat'], 0, "Both broke the rule, so both get the same warning. Don't take sides without proof."],
      ['A new player keeps asking how to start a game. Others are getting annoyed.', ['Mute the new player', 'Help them politely and point them to /help', 'Kick them', 'Tell them to leave'], 1, "Being new isn't against the rules. Helping them stops the annoyance and keeps a new player."],
      ['Someone says "I\'m staff, give me Admin" but has no staff role.', ['Give them Admin', 'Ignore it but stay alert', 'Tell them staff never ask for ranks, report it to a Head Moderator', 'Ban everyone'], 2, "Staff never ask for ranks in chat. It's a social-engineering attempt: refuse and report it."],
      ['A player posts a link to a "free coins" site.', ['Click it to check', 'Delete it, warn them, tell players not to click', 'Share it', 'Ignore it'], 1, 'Never click it. Remove the link, warn the poster and warn players so nobody gets scammed.'],
      ['You made a mistake and muted the wrong person.', ['Hide it', 'Unmute them, apologise and note it', 'Blame another mod', 'Mute them longer'], 1, 'Owning a mistake keeps trust. Undo it, apologise and note it so others know what happened.'],
      ['A player threatens to hurt someone.', ['Laugh it off', 'Warn them', 'Ban and report to a Head Moderator / Admin right away', 'Mute for 1 minute'], 2, 'Threats are the most serious rule break: ban and report right away so seniors can follow up.'],
    ];
    const sessList = db => db.sessions || (db.sessions = {});
    // session roles people can choose (on top of trainee). need: site level, or 'host' = must be able to host this training
    const SROLES = {
      cohost:      { label:'Co-host',        icon:'🤝', need:'host', does:'Helps run every section and can send announcements' },
      ranker:      { label:'Ranker',         icon:'🎖️', need:'host', does:'Grades trainees and gives the new rank when they pass' },
      interviewer: { label:'Interviewer',    icon:'🎤', need:'host', does:'Runs the Interview section' },
      practice:    { label:'Practice Lead',  icon:'🎯', need:1,      does:'Runs the Practice yard section' },
      grader:      { label:'Grader',         icon:'📝', need:1,      does:'Sees everyone\'s scores live to help grade' },
      scribe:      { label:'Note-taker',     icon:'🗒️', need:0.6,    does:'Writes notes for the host during the session' },
      mentor:      { label:'Mentor',         icon:'🎓', need:0.6,    does:'Supports trainees and answers their questions' },
      observer:    { label:'Observer',       icon:'👀', need:0.3,    does:'Watches the session' },
      rooma:       { label:'Trial Room Lead', icon:'🚪', need:1,     does:'Runs Room A for the Trial group' },
      roomb:       { label:'Ride Along Lead', icon:'🚓', need:1.5,   does:'Runs Room B and takes trainees on the ride along' },
      roomc:       { label:'Boardroom Lead', icon:'🏛️', need:3,      does:'Runs Room C for Admin training' },
      proctor:     { label:'Quiz Proctor',   icon:'🧑‍🏫', need:0.6,    does:'Watches the Classroom and can start the quiz and situations' },
      actor:       { label:'Scenario Actor', icon:'🎭', need:0.6,    does:'Plays rule-breakers and upset players for practice and mock appeals' },
      appeals:     { label:'Appeals Judge',  icon:'⚖️', need:3,      does:'Sits on the panel for the Admin mock appeal' },
      shadow:      { label:'Shadow Trainer', icon:'👥', need:1,      does:'Shadows a trainee during the Ride Along' },
      greeter:     { label:'Greeter',        icon:'👋', need:0.3,    does:'Welcomes trainees in the lobby and points them to the hall' },
      usher:       { label:'Usher',          icon:'🧭', need:0.3,    does:'Moves people between rooms and keeps groups together' },
      timekeeper:  { label:'Timekeeper',     icon:'⏱️', need:0.3,    does:'Keeps each section on time and warns when time is nearly up' },
      chatmod:     { label:'Chat Moderator', icon:'💬', need:0.6,    does:'Keeps the training chat calm and on topic' },
      security:    { label:'Hall Security',  icon:'🛡️', need:0.6,    does:'Keeps the center safe and deals with trolls' },
      support:     { label:'Tech Support',   icon:'🛠️', need:0.3,    does:'Helps anyone with lag, controls or the training panel' },
      photographer:{ label:'Photographer',   icon:'📸', need:0.3,    does:'Takes the group photo for everyone who passes' },
    };
    const ROLE_ALIAS = { cohost:'cohost', co:'cohost', ranker:'ranker', rank:'ranker', interviewer:'interviewer', interview:'interviewer', practice:'practice', practicelead:'practice', grader:'grader', grade:'grader', scribe:'scribe', notes:'scribe', notetaker:'scribe', mentor:'mentor', buddy:'mentor', observer:'observer', observe:'observer', watch:'observer', spectate:'observer', rooma:'rooma', roomb:'roomb', roomc:'roomc', triallead:'rooma', ridealonglead:'roomb', boardroom:'roomc', proctor:'proctor', actor:'actor', appeals:'appeals', judge:'appeals', shadow:'shadow', greeter:'greeter', usher:'usher', timekeeper:'timekeeper', timer:'timekeeper', chatmod:'chatmod', security:'security', support:'support', tech:'support', photographer:'photographer', photo:'photographer' };
    const sRole = (s, name) => { if (!s.roles || !name) return null; const n = Object.keys(s.roles).find(x => key(x) === key(name)); return n ? s.roles[n] : null; };
    const inSess = (s, name) => key(s.hostName || '') === key(name) || Object.keys(s.trainees).some(n => key(n) === key(name)) || !!sRole(s, name);
    const liveSessionOf = (db, name) => Object.values(sessList(db)).find(s => (s.status === 'live' || s.status === 'grading') && inSess(s, name)) || null;
    const isCo = (s, w) => !!(w.acct && sRole(s, w.acct.name) === 'cohost');
    const seesScores = (s, w) => !!(w.acct && (key(s.hostName) === key(w.acct.name) || ['cohost', 'ranker', 'grader', 'interviewer', 'rooma', 'roomb', 'roomc', 'proctor', 'shadow', 'appeals'].includes(sRole(s, w.acct.name))));
    const pct = (a, b) => (b ? Math.round(a / b * 100) : null);
    function sessScores(s, n) {
      const t = s.trainees[n] || {}, q = t.quiz || {}, si = t.situations || {}, p = t.practice || { right:0, total:0 };
      const ran = k => s.section === k || s.done.includes(k), qN = ran('quiz') ? TR_QUIZ.length : 0, sN = ran('situations') ? TR_SITUATIONS.length : 0;
      return { quiz:pct(q.right || 0, qN), quizN:`${q.right || 0}/${qN}`, situations:pct(si.right || 0, sN), situationsN:`${si.right || 0}/${sN}`, practice:pct(p.right, p.total), practiceN:`${p.right}/${p.total}` };
    }
    // "All Training": one session for every type; the interview rooms become Trial (A), Ride Along (B) and Admin (C) rooms
    const TR_ALL = { label:'All Training', emoji:'🎓', hostName:'Head Moderator+' };
    const ALL_ROOMS = { trial:'A', ridealong:'B', admin:'C', headmod:'B' };
    const sessT = s => s.type === 'all' ? TR_ALL : TR_TYPES[s.type];
    function sessHost(db, w, type) {
      if (type === 'all') type = 'trial';
      const t = TR_TYPES[type]; if (!t) return E('Training types: all, trial, ridealong, headmod, admin, superadmin, a team (support, appeals, events, media), a management rank (mt, dcm, cm, dsm, sm, hos, shos, vp, svp, dir), or board (Management Board).');
      if (!canHost(t, trActor(db, w))) return E(`Only ${t.hostName} can host ${t.label}s.`);
      return null;
    }
    function sessCreate(db, w, ref) {
      if (!w.acct) return E('Please sign in first.');
      if (liveSessionOf(db, w.acct.name)) return E('You\'re already in a training session. End it with /cancel training first.');
      const refK = String(ref || '').toLowerCase().replace(/[\s_-]/g, '');
      let type = ['all', 'alltraining', 'alltrainings', 'everything'].includes(refK) ? 'all' : TR_ALIAS[refK], req = null;
      if (!type) { req = trFind(db, ref, null); if (!req || (req.status !== 'open' && req.status !== 'accepted')) return E('Usage: /training host <trial|ridealong|admin> for a group session, or /training host <#request id> for a 1-on-1.'); type = req.type; }
      const bad = sessHost(db, w, type); if (bad) return bad;
      const t = type === 'all' ? TR_ALL : TR_TYPES[type];
      db.sessNext = (db.sessNext || 0) + 1;
      const s = sessList(db)[db.sessNext] = { id:db.sessNext, type, hostName:w.acct.name, at:now(), status:'live', section:null, done:[], trainees:{}, roles:{}, joinOpen:true, rolesOpen:true, mode:req ? 'one' : 'group' };
      if (req) {
        if (req.status === 'open') { const r = trAct(db, trActor(db, w), 'accept', req.id); if (r.err) { delete sessList(db)[s.id]; return r; } }
        if (req.user) { s.trainees[req.user] = { joinedAt:now(), req:req.id }; notify(db, req.user, t.emoji, `${w.acct.name} started your ${t.label}! Open the training panel (/training) or go to the Training Center (/tc).`); }
      } else {
        // everyone waiting for this type gets told
        for (const r of Object.values(trList(db))) if ((type === 'all' || r.type === type) && r.status === 'open' && r.user) notify(db, r.user, t.emoji, `${w.acct.name} is hosting a ${t.label} session now! Type /training join to take part.`);
        chatPush(db, { type:'system', text:`${t.emoji} ${w.acct.name} is hosting a ${t.label} session. ${type === 'all' ? 'Helpers, Trial Moderators, Moderators and Head Moderators' : trNeedText(t)}: type /training join to take part.${type === 'all' ? ' Rooms: A = Helper Training, B = Trial Mod & Mod Training, C = Head Mod Training.' : ''}` });
      }
      (db.staffChat || (db.staffChat = [])).push({ id:uid(), at:now(), type:'system', text:`${t.emoji} ${w.acct.name} started ${t.label} session #${s.id}${req ? ` for ${req.user || req.discordTag}` : ' (group)'}.` });
      log(db, w, t.emoji, `Hosting ${esc(t.label)} session #${s.id}${req ? ` for <strong>${esc(req.user || req.discordTag)}</strong>` : ''}.`, 'staff');
      trEmit('session_start', Object.assign({ session:true }, s));
      return OK(`${t.emoji} You're hosting ${t.label} session #${s.id}. Use /startsection intro to begin. Sections: intro, quiz, practice, situations, interview. Then /graderesults.`, { icon:t.emoji, client:{ trPanel:true } });
    }
    // role choosing: staff can join a session in a role (co-host, ranker, interviewer…) while the host has role choosing open
    function sessJoinAs(db, w, ref, as) {
      if (!w.acct) return E('Please sign in first.');
      const R0 = SROLES[as]; if (!R0) return E('Roles: ' + Object.keys(SROLES).join(', ') + '.');
      const live = Object.values(sessList(db)).filter(s => s.status === 'live');
      const s = ref ? sessList(db)[String(ref).replace(/^#/, '')] : live.length === 1 ? live[0] : null;
      if (!s || s.status !== 'live') return E(live.length > 1 ? `Several sessions are live: add the number, e.g. /training join ${as} #${live[0].id}` : 'No live training session right now.');
      if (key(s.hostName) === key(w.acct.name)) return E('You\'re the host of that session.');
      if (s.rolesOpen === false) return E(`${s.hostName} has closed role choosing for this session.`);
      const other = liveSessionOf(db, w.acct.name); if (other && other !== s) return E('You\'re already in another session. Leave it first (/cancel training).');
      if (Object.keys(s.trainees).some(n => key(n) === key(w.acct.name))) return E('You\'re a trainee in this session. Leave first to pick another role.');
      const t = sessT(s), hostT = TR_TYPES[s.type === 'all' ? 'trial' : s.type];
      if (R0.need === 'host' ? !canHost(hostT, trActor(db, w)) : w.lvl < R0.need) return E(`${R0.label}s need to be ${R0.need === 'host' ? hostT.hostName : RANK_ORDER.map(k => RANKS[k]).find(r => r.lvl >= R0.need).label + '+'}.`);
      if (['ranker', 'interviewer', 'practice'].includes(as)) { const taken = Object.keys(s.roles || {}).find(n => s.roles[n] === as && key(n) !== key(w.acct.name)); if (taken) return E(`${taken} is already the ${R0.label}.`); }
      s.roles = s.roles || {}; for (const n of Object.keys(s.roles)) if (key(n) === key(w.acct.name)) delete s.roles[n];
      s.roles[w.acct.name] = as;
      notify(db, s.hostName, R0.icon, `${w.acct.name} joined your ${t.label} session as ${R0.label}.`);
      return OK(`${R0.icon} You're the ${R0.label} in ${s.hostName}'s ${t.label} session. ${R0.does}. Taking you to the Training Center…`, { client:{ trPanel:true, training:true } });
    }
    function sessJoin(db, w, ref) {
      if (!w.acct) return E('Please sign in first.');
      const roleArg = String(ref || '').toLowerCase().split(/\s+/), as = ROLE_ALIAS[roleArg[0].replace(/[\s_-]/g, '')];
      if (as) return sessJoinAs(db, w, roleArg[1], as);
      if (roleArg[0] === 'trainee') ref = roleArg[1];
      const live = Object.values(sessList(db)).filter(s => s.status === 'live');
      const myTypes = Object.keys(TR_TYPES).filter(k => trElig(TR_TYPES[k], w.acct)), myType = myTypes.find(k => ALL_ROOMS[k]) || null;
      const s = ref ? sessList(db)[String(ref).replace(/^#/, '')] : live.find(x => myTypes.includes(x.type)) || live.find(x => x.type === 'all' && myType) || (live.length === 1 ? live[0] : null);
      if (!s || s.status !== 'live') return E(live.length > 1 ? `Several sessions are live: add the number, e.g. /training join #${live[0].id}` : 'No live training session to join right now.');
      const ty = s.type === 'all' ? (myType || 'trial') : s.type, t = TR_TYPES[ty];
      if (key(s.hostName) === key(w.acct.name)) return E('You\'re the host of that session.');
      if (!t) return E('There\'s no training in that session.');
      if (s.trainees[w.acct.name]) return OK('You\'re already in this session. Taking you to the Training Center…', { client:{ trPanel:true, training:true } });
      if (s.joinOpen === false) return E(`${s.hostName} has closed joining for this session.`);
      if (s.roles) for (const n of Object.keys(s.roles)) if (key(n) === key(w.acct.name)) delete s.roles[n];
      const other = liveSessionOf(db, w.acct.name); if (other && other !== s) return E('You\'re already in another session.');
      if (!trElig(t, w.acct)) {   // any rank can be a trainee: if it isn't the training for your rank, it's a practice run and your rank doesn't change
        s.trainees[w.acct.name] = { joinedAt:now(), req:null, type:ty, guest:true };
        notify(db, s.hostName, '🙋', `${w.acct.name} joined your ${t.label} session as a trainee (practice run).`);
        return OK(`${t.emoji} You joined ${s.hostName}'s ${t.label} session as a trainee. It isn't the training for your rank, so it's a practice run: passing won't change your rank. Taking you to the Training Center…`, { icon:t.emoji, client:{ trPanel:true, training:true } });
      }
      let req = Object.values(trList(db)).find(r => r.type === ty && (r.status === 'open' || r.status === 'accepted') && r.user && key(r.user) === key(w.acct.name));
      if (!req) { const c = trCreate(db, { name:w.acct.name, discordId:w.acct.discordId, discordTag:w.acct.discordTag }, ty, { ready:'Joined a live session' }); if (c.err) return c; req = c.request; }
      if (req.status === 'open') { const host = db.accounts[key(s.hostName)]; if (host) { const ar = trAct(db, trActor(db, who(db, { name:host.name })), 'accept', req.id); if (ar.err) return E(`${s.hostName} can't run your ${t.label}: ${ar.err}`); } }
      if (s.type === 'all') req.room = ALL_ROOMS[ty];
      s.trainees[w.acct.name] = { joinedAt:now(), req:req.id, type:ty };
      notify(db, s.hostName, '🙋', `${w.acct.name} joined your ${t.label} session.`);
      return OK(`${t.emoji} You joined ${s.hostName}'s ${t.label} session! Taking you to the Training Center…`, { icon:t.emoji, client:{ trPanel:true, training:true } });
    }
    function sessOwn(db, w, coOK) {
      const s = w.acct && liveSessionOf(db, w.acct.name);
      if (!s) return [null, E('You\'re not hosting a training session. Start one with /training host <trial|ridealong|admin>.')];
      if (key(s.hostName) !== key(w.acct.name) && !(coOK && isCo(s, w))) return [null, E(coOK ? 'Only the host or a co-host can do that.' : 'Only the host can do that.')];
      return [s, null];
    }
    function sessSection(db, w, which, start) {
      const s = w.acct && liveSessionOf(db, w.acct.name); if (!s) return E('You\'re not running a training session.');
      const sec = SEC_ALIAS[String(which || '').toLowerCase().replace(/[\s_-]/g, '')];
      if (!sec) return E('Sections: intro, quiz, practice, situations, interview.');
      const myR = sRole(s, w.acct.name), boss = key(s.hostName) === key(w.acct.name) || myR === 'cohost';
      if (!boss && !(myR === 'interviewer' && sec === 'interview') && !(myR === 'practice' && sec === 'practice') && !(myR === 'proctor' && (sec === 'quiz' || sec === 'situations'))) return E('Only the host, a co-host, or that section\'s lead can do that.');
      const L = TR_SECTIONS[sec];
      if (start) {
        s.status = 'live';
        s.section = sec; s.sectionAt = now();
        for (const n of Object.keys(s.trainees)) notify(db, n, L.icon, `${L.label} has started in your training. ${sec === 'practice' ? 'Go to the Practice Yard (/tc).' : sec === 'interview' ? `Meet ${s.hostName} in the Training Center (/tc).` : 'Open the training panel.'}`);
        return OK(`${L.icon} ${L.label} started.`, { client:{ trPanel:true } });
      }
      if (s.section !== sec) return E(`${L.label} isn't the current section.`);
      s.section = null; if (!s.done.includes(sec)) s.done.push(sec);
      return OK(`${L.icon} ${L.label} ended.${s.done.length >= 3 ? ' Use /graderesults when you\'re ready.' : ''}`, { client:{ trPanel:true } });
    }
    function sessAnswer(db, w, { sid, section, q, choice }) {
      const s = sessList(db)[sid]; if (!s || !w.acct || !s.trainees[w.acct.name]) return E('You\'re not in that session.');
      if (s.section !== section || !['quiz', 'situations'].includes(section)) return E('That section isn\'t open.');
      const bank = section === 'quiz' ? TR_QUIZ : TR_SITUATIONS, item = bank[q | 0]; if (!item) return E('Unknown question.');
      const tr = s.trainees[w.acct.name], rec = tr[section] || (tr[section] = { answers:{}, right:0, total:0 });
      if (rec.answers[q] !== undefined) return E('Already answered.');
      rec.answers[q] = choice | 0; rec.total++; if ((choice | 0) === item[2]) rec.right++;
      return OK('Answer saved.');
    }
    function sessPractice(db, w, { right, total }) {
      const s = w.acct && liveSessionOf(db, w.acct.name); if (!s || !s.trainees[w.acct.name] || s.section !== 'practice') return OK('');
      s.trainees[w.acct.name].practice = { right:clamp(right | 0, 0, 200), total:clamp(total | 0, 0, 200) }; return OK('');
    }
    function sessGrade(db, w, { results }) {
      const s = w.acct && liveSessionOf(db, w.acct.name); if (!s) return E('You\'re not in a training session.');
      if (key(s.hostName) !== key(w.acct.name) && sRole(s, w.acct.name) !== 'ranker') return E('Only the host or the Ranker can grade.');
      const a = Object.assign(trActor(db, w), { fromSession:true }), out = [];
      const people = 1 + Object.keys(s.roles || {}).length + Object.keys(s.trainees || {}).length;
      if (people < trMinPeople(sessT(s))) return E(`${sessT(s).emoji} ${sessT(s).label} needs ${trMinPeople(sessT(s))}+ people in the session (it has ${people}). Ask others to join as panel members (/training join cohost, grader, appeals…).`);
      for (const r of (results || [])) {
        const tr = s.trainees[r.name]; if (!tr || tr.result) continue;
        const sc = sessScores(s, r.name), fb = String(r.feedback || '').slice(0, 400);
        const sum = `Quiz ${sc.quizN}, Situations ${sc.situationsN}, Practice ${sc.practiceN}`;
        const res = tr.guest ? (notify(db, r.name, r.result === 'pass' ? '🎉' : '📝', r.result === 'pass' ? `You passed the ${sessT(s).label} practice run! (No rank change.)` : `Practice run feedback: ${fb || sum}`), {}) : trAct(db, a, r.result === 'pass' ? 'pass' : 'fail', tr.req, r.result === 'pass' ? '' : `${fb}${fb ? ' · ' : ''}${sum}`);
        tr.result = r.result === 'pass' ? 'pass' : 'fail'; tr.feedback = fb; out.push(`${r.name}: ${res.err ? res.err : tr.result === 'pass' ? 'passed 🎉' : 'not yet 📝'}`);
      }
      if (!out.length) return E('Pick Pass or Not yet for at least one trainee.');
      if (Object.values(s.trainees).every(t => t.result)) { s.status = 'done'; s.endedAt = now(); trEmit('session_end', Object.assign({ session:true }, s)); }
      return OK('Graded: ' + out.join(' · '), { icon:'🎓' });
    }
    function sessCancel(db, w) {
      const s = w.acct && liveSessionOf(db, w.acct.name); if (!s) return E('You\'re not in a training session.');
      if (key(s.hostName) !== key(w.acct.name)) { delete s.trainees[w.acct.name]; if (s.roles) for (const n of Object.keys(s.roles)) if (key(n) === key(w.acct.name)) delete s.roles[n]; return OK('You left the training session.'); }
      s.status = 'cancelled'; s.endedAt = now();
      for (const n of Object.keys(s.trainees)) notify(db, n, '🚫', `${s.hostName} cancelled the ${sessT(s).label} session. Your request is still waiting.`);
      for (const t of Object.values(s.trainees)) { const r = trList(db)[t.req]; if (r && r.status === 'accepted' && !t.result) { r.status = 'open'; delete r.trainer; delete r.trainerName; delete r.room; trEmit('reopen', r); } }
      trEmit('session_end', Object.assign({ session:true, cancelled:true }, s));
      return OK('🚫 Training session cancelled. Requests went back to the waiting list.');
    }
    Object.assign(ops, {
      trainingHost(db, actor, { ref }) { return sessCreate(db, who(db, actor), ref); },
      trainingJoin(db, actor, { sid }) { return sessJoin(db, who(db, actor), sid); },
      trainingSection(db, actor, { section, start }) { return sessSection(db, who(db, actor), section, !!start); },
      trainingAnswer(db, actor, args) { return sessAnswer(db, who(db, actor), args || {}); },
      trainingPractice(db, actor, args) { return sessPractice(db, who(db, actor), args || {}); },
      trainingDaily(db, actor, { right, total }) {
        const w = who(db, actor); if (!w.acct) return E('Sign in to save your daily score.');
        if (+total !== 10) return E('The daily challenge has 10 cases.');
        if (!db.daily || db.daily.date !== dayKey()) db.daily = { date:dayKey(), scores:{} };
        const k = key(w.acct.name); if (db.daily.scores[k]) return OK(`You already did today's challenge (${db.daily.scores[k].r}/10). Come back tomorrow!`, { icon:'📅' });
        const r = Math.max(0, Math.min(10, Math.floor(+right || 0))); db.daily.scores[k] = { name:w.acct.name, r, at:now() };
        const place = Object.values(db.daily.scores).sort((a, b) => b.r - a.r || a.at - b.at).findIndex(x => x.name === w.acct.name) + 1;
        return OK(`📅 Daily challenge: ${r}/10 · you're #${place} today out of ${Object.keys(db.daily.scores).length}.`, { icon:'📅' });
      },
      trainingGrade(db, actor, args) { return sessGrade(db, who(db, actor), args || {}); },
      trainingCancelSession(db, actor) { return sessCancel(db, who(db, actor)); },
      // host controls: open/close joining and role choosing, remove someone, announce to everyone in the session
      trainingCtl(db, actor, { what, on, name, text }) {
        const w = who(db, actor), [s, e] = sessOwn(db, w, what === 'announce'); if (e) return e;
        const t = sessT(s), all = () => [...Object.keys(s.trainees), ...Object.keys(s.roles || {}), s.hostName].filter(n => key(n) !== key(w.acct.name));
        if (what === 'join' || what === 'roles') {
          const k = what === 'join' ? 'joinOpen' : 'rolesOpen'; s[k] = on === undefined ? s[k] === false : !!on;
          return OK(what === 'join' ? (s.joinOpen ? '🔓 Joining is open: trainees can /training join.' : '🔒 Joining is closed: no new trainees.') : (s.rolesOpen ? '🎭 Role choosing is open: staff can pick a role (co-host, ranker, interviewer…).' : '🎭 Role choosing is closed.'));
        }
        if (what === 'kick') {
          const n = [...Object.keys(s.trainees), ...Object.keys(s.roles || {})].find(x => key(x) === key(name || ''));
          if (!n) return E(`${name || 'That person'} isn't in your session.`);
          const tr = s.trainees[n];
          if (tr && !tr.result) { const r = trList(db)[tr.req]; if (r && r.status === 'accepted') { r.status = 'open'; delete r.trainer; delete r.trainerName; delete r.room; trEmit('reopen', r); } }
          delete s.trainees[n]; if (s.roles) delete s.roles[n];
          notify(db, n, '🚪', `${w.acct.name} removed you from the ${t.label} session.${tr ? ' Your request is back on the waiting list.' : ''}`);
          return OK(`🚪 Removed ${n} from the session.`);
        }
        if (what === 'announce') {
          text = String(text || '').trim().slice(0, 200); if (!text) return E('Write an announcement first.');
          for (const n of all()) notify(db, n, '📣', `[${t.label} #${s.id}] ${w.acct.name}: ${text}`);
          s.lastAnn = { at:now(), by:w.acct.name, text };   // Training Center messages are never saved to community chat
          return OK('📣 Sent to everyone in the session.');
        }
        return E('Unknown control.');
      },
    });
    function sessView(db, w) {
      if (!w.acct) return null;
      const s = liveSessionOf(db, w.acct.name); if (!s) return null;
      const host = key(s.hostName) === key(w.acct.name), co = isCo(s, w), me = s.trainees[w.acct.name], myRole = sRole(s, w.acct.name), sees = seesScores(s, w);
      const qs = sec => (sec === 'quiz' ? TR_QUIZ : TR_SITUATIONS).map(([q, c]) => ({ q, c }));
      return { id:s.id, type:s.type, label:sessT(s).label, emoji:sessT(s).emoji, rooms:s.type === 'all' ? ALL_ROOMS : null, host:s.hostName, isHost:host, isCohost:co, myRole, canGrade:host || myRole === 'ranker', status:s.status, mode:s.mode, section:s.section, done:s.done,
        joinOpen:s.joinOpen !== false, rolesOpen:s.rolesOpen !== false, roles:Object.entries(s.roles || {}).map(([name, role]) => ({ name, role })), sroles:SROLES, lastAnn:s.lastAnn || null,
        sections:TR_SECTIONS, questions:(s.section === 'quiz' || s.section === 'situations') ? qs(s.section) : null,
        mine:me ? { quiz:me.quiz ? me.quiz.answers : {}, situations:me.situations ? me.situations.answers : {}, result:me.result || null } : null,
        trainees:Object.keys(s.trainees).map(n => Object.assign({ name:n, result:s.trainees[n].result || null, type:s.trainees[n].type || s.type }, sees ? sessScores(s, n) : {})) };
    }

    /* ── management roles (on top of a rank) + management / owner notes ── */
    // same order as the Discord roles. lvl: higher = more senior. Deputy Staff Manager (4) and up sit on the Management Board.
    const MGMT = {
      dir:  { lvl:12, label:'Directive',               icon:'🔱', color:'#fbbf24', desc:'Top of management' },
      chair:{ lvl:11, label:'Chairman',                icon:'🕴️', color:'#facc15', desc:'Executive: chairs the management team' },
      pres: { lvl:10, label:'President',               icon:'🕴️', color:'#fcd34d', desc:'Executive: leads day-to-day management' },
      svp:  { lvl:9,  label:'Senior Vice President',   icon:'🕴️', color:'#fde047', desc:'Executive: senior deputy to the President' },
      vp:   { lvl:8,  label:'Vice President',          icon:'🕴️', color:'#fef08a', desc:'Executive: deputy to the President' },
      shos: { lvl:7, label:'Senior Head of Staff',     icon:'🧭', color:'#ef4444', desc:'Leads the Heads of Staff' },
      hos:  { lvl:6, label:'Head of Staff',            icon:'🧭', color:'#f87171', desc:'Runs the whole staff team' },
      sm:   { lvl:5, label:'Staff Manager',            icon:'📋', color:'#c084fc', desc:'Applications, training and activity' },
      dsm:  { lvl:4, label:'Deputy Staff Manager',     icon:'📋', color:'#a855f7', desc:'Helps the Staff Managers; sits on the Management Board' },
      cm:   { lvl:3, label:'Community Manager',        icon:'🌐', color:'#2dd4bf', desc:'Events, announcements and giveaways' },
      dcm:  { lvl:2, label:'Deputy Community Manager', icon:'🌐', color:'#14b8a6', desc:'Helps the Community Managers' },
      mt:   { lvl:1, label:'Management Team',          icon:'👔', color:'#94a3b8', desc:'Opens the Management panel' },
      mi:   { lvl:0.5, label:'Management Intern',      icon:'🔰', color:'#cbd5e1', desc:'Learning the ropes; comes with Management Team' },
    };
    const BOARD_MIN = 4;   // Deputy Staff Manager+
    const EXEC_MIN = 8;    // Vice President and up (and Directive): only Co-Owners and Owners give these
    const mgmtOf = a => ((a && a.mgmt) || []).filter(k => MGMT[k]);
    const isMgmt = w => !!(w.acct && (mgmtOf(w.acct).length || w.lvl >= 1.5));
    const mgmtTop = a => Math.max(0, ...mgmtOf(a).map(k => MGMT[k].lvl));
    /* Management Board: Co-Owners, plus the seats Co-Owners and Owners choose. Owners can act without a vote. */
    let seatDb = null;   // the db the seats belong to (set by boardSeats)
    const boardSeats = db => { seatDb = db; if (!db.boardSeats) db.boardSeats = Object.values(db.accounts).filter(a => mgmtTop(a) >= BOARD_MIN || a.rank === 'superadmin').map(a => key(a.name)); return db.boardSeats; };
    const onBoard = a => !!a && a.status === 'active' && (lvlOf(a.rank) === 4 || (!!seatDb && boardSeats(seatDb).includes(key(a.name)) && lvlOf(a.rank) >= 0.3));
    const isBoard = w => !!(w.acct && (onBoard(w.acct) || w.lvl >= 4));
    const SHR = ['headmod', 'admin', 'superadmin'];
    const PRES_ROLES = ['chair', 'pres', 'svp', 'vp'];
    function setMgmt(db, w, name, role, on, viaVote, reason) {
      if (!w.acct && !viaVote) return E('Please sign in first.');
      role = { dir:'dir', directive:'dir', director:'dir', chair:'chair', chairman:'chair', pres:'pres', president:'pres', svp:'svp', seniorvicepresident:'svp', vp:'vp', vicepresident:'vp', shos:'shos', seniorheadofstaff:'shos', hos:'hos', headofstaff:'hos', sm:'sm', staffmanager:'sm', dsm:'dsm', deputystaffmanager:'dsm',
               cm:'cm', communitymanager:'cm', dcm:'dcm', deputycommunitymanager:'dcm', mt:'mt', management:'mt', managementteam:'mt', mi:'mi', intern:'mi', managementintern:'mi', mgmtintern:'mi' }[String(role || '').toLowerCase().replace(/[\s_-]/g, '')];
      if (!role) return E('Management roles: dir (Directive), chair (Chairman), pres (President), svp (Senior Vice President), vp (Vice President), shos (Senior Head of Staff), hos (Head of Staff), sm (Staff Manager), dsm (Deputy Staff Manager), cm (Community Manager), dcm (Deputy Community Manager), mt (Management Team), mi (Management Intern).');
      if (PRES_ROLES.includes(role) && w.lvl < 5) return E(`Only Owners choose the President ranks (${MGMT[role].label}).`);
      if (!viaVote && w.lvl < 5 && !isBoard(w)) return E('Only the Management Board and Owners can change management roles.');
      const a = db.accounts[key(name)]; if (!a) return E(`No member called “${name || ''}”.`);
      if ((a.locked || lvlOf(a.rank) >= 5) && w.lvl < 5) return E(`${a.name} is an Owner; only Owners can change that.`);
      const list = mgmtOf(a), has = list.includes(role), want = on === undefined ? !has : !!on;
      if (want && lvlOf(a.rank) < 0.3) return E(`${a.name} isn't staff yet. Give them a staff rank first.`);
      if (has === want) return E(`${a.name} ${want ? 'already has' : 'doesn\'t have'} ${MGMT[role].label}.`);
      if (!viaVote && w.lvl < 5) return boardOpen(db, w, { kind:'role', target:a.name, role, on:want, reason });   // the Management Board votes on every role change
      a.mgmt = want ? [...list, role] : list.filter(k => k !== role);
      if (want && role !== 'mt' && role !== 'mi' && !a.mgmt.includes('mt')) a.mgmt.push('mt');   // every manager is on the Management Team
      if (want && role !== 'mi' && !a.mgmt.includes('mi')) a.mgmt.push('mi');                    // and the Management Team comes with Management Intern
      if (!want && role === 'mt') a.mgmt = a.mgmt.includes('mi') ? ['mi'] : [];                   // leaving the team removes the roles above it (they stay an Intern)
      if (!want && role === 'mi') a.mgmt = [];                                                     // removing Intern takes them out of management
      const M2 = MGMT[role];
      log(db, w, M2.icon, `<strong>${esc(a.name)}</strong> ${want ? 'is now' : 'is no longer'} <strong>${M2.label}</strong>.`, 'rank');
      notify(db, a.name, M2.icon, want ? `You're now ${M2.label}! Open the shield button → 👔 Management.` : `You're no longer ${M2.label}.`);
      if (want) chatPush(db, { type:'system', text:`${M2.icon} ${a.name} is now ${M2.label}.` });
      return OK(`${M2.icon} ${a.name} ${want ? 'is now' : 'is no longer'} ${M2.label}.`, { icon:M2.icon });
    }
    /* ── Management Board: votes to terminate someone from management or an SHR rank ── */
    const boardMembers = (db, except) => Object.values(db.accounts).filter(a => onBoard(a) && lvlOf(a.rank) < 5 && (!except || key(a.name) !== key(except)));   // Owners don't need to vote
    function boardTarget(db, w, name) {
      const a = db.accounts[key(name)]; if (!a) return [null, `No member called “${String(name || '').slice(0, 20)}”.`];
      if (w.acct && a === w.acct) return [null, 'You can’t put yourself up for termination.'];
      if (lvlOf(a.rank) >= 4 || a.locked) return [null, `${a.name} is ${RANKS[a.rank].label}; only an Owner can change that.`];
      if (!mgmtOf(a).length && !SHR.includes(a.rank)) return [null, `${a.name} isn’t in management or an SHR rank (Head Moderator, Admin, Superadmin).`];
      return [a];
    }
    /* open a board vote on anything: kind term (scope mgmt|staff), role (role, on) or rank (rank) */
    function boardOpen(db, w, spec) {
      const M = db.motions || (db.motions = []), k = key(spec.target);
      if (!boardMembers(db, spec.target).length) return E(w.lvl >= 5 ? 'Nobody is on the board to vote yet. Seat members first, or use “Decide now”.' : 'Nobody is on the board to vote yet.');
      if (M.some(m => m.status === 'open' && key(m.target) === k && (m.kind || 'term') === spec.kind && (spec.kind !== 'role' || m.role === spec.role) && (spec.kind !== 'team' || m.team === spec.team) && (spec.kind !== 'proposal' || key(m.title) === key(spec.title)))) return E(spec.kind === 'proposal' ? 'There’s already an open proposal with that title.' : `There’s already an open board vote on that for ${spec.target}.`);
      const m = Object.assign({ id:uid(), by:w.acct.name, at:now(), votes:{ [key(w.acct.name)]:'yes' }, status:'open', reason:'' }, spec);
      m.reason = String(m.reason || '').trim().slice(0, 400);
      M.unshift(m); if (M.length > 200) M.splice(200);
      const what = motionText(m);
      log(db, w, '🗳️', `Management Board vote opened: <strong>${esc(m.target)}</strong> · ${esc(what)}.`, 'rank');
      boardMembers(db, m.target).filter(x => x !== w.acct).forEach(x => notify(db, x.name, '🗳️', `Management Board vote: ${m.target} · ${what}. Open the shield button → ⚖️ Management Board.`));
      boardSettle(db, m, w);
      return OK(m.status === 'passed' ? `Vote passed straight away: ${m.target} · ${what}.` : `🗳️ Board vote opened: ${m.target} · ${what}. Your vote counts as yes.`, { icon:'🗳️', vote:true });
    }
    function motionText(m) {
      const kind = m.kind || 'term';
      if (kind === 'role') return `${m.on ? 'give' : 'remove'} ${MGMT[m.role] ? MGMT[m.role].icon + ' ' + MGMT[m.role].label : m.role}`;
      if (kind === 'rank') return `${m.dir === 'up' ? 'promote to' : m.dir === 'down' ? 'demote to' : 'set rank to'} ${RANKS[m.rank] ? RANKS[m.rank].label : m.rank}`;
      if (kind === 'ban') return 'ban from the site';
      if (kind === 'unban') return 'lift their ban';
      if (kind === 'seat') return m.on ? 'give a seat on the Management Board' : 'remove from the Management Board';
      if (kind === 'team') return `${m.on ? 'add to' : 'remove from'} the ${m.team}`;
      if (kind === 'status') return m.status2 ? `give the status “${m.status2}”` : 'remove their status';
      if (kind === 'mute') return `mute in chat for ${fmtDur(m.minutes || 60)}`;
      if (kind === 'warnreset') return 'clear all their warnings';
      if (kind === 'proposal') return `proposal: ${m.title}`;
      return m.scope === 'staff' ? 'terminate from staff' : 'remove from management';
    }
    function applyMotion(db, w, m, how) {
      if (m.kind === 'proposal') {   // a general proposal: rules, events, ideas, anything the board decides on
        log(db, w, '📜', `Board proposal passed ${how}: <strong>${esc(m.title)}</strong>${m.reason ? ` · ${esc(m.reason)}` : ''}`, 'rank');
        boardMembers(db).forEach(x => notify(db, x.name, '📜', `Proposal passed: ${m.title}`));
        if (m.announce) { chatPush(db, { type:'announce', text:`📜 The Management Board decided: ${m.title}${m.reason ? ` · ${m.reason}` : ''}` }); }
        return OK('Done.');
      }
      const a = db.accounts[key(m.target)]; if (!a) return E('That member no longer exists.');
      const kind = m.kind || 'term';
      if (kind === 'role') return setMgmt(db, w, a.name, m.role, m.on, true);
      if (kind === 'rank') return applyRank(db, w, a, m.rank, how);
      if (kind === 'ban') { if (lvlOf(a.rank) >= 4 || a.locked) return E(`${a.name} is ${RANKS[a.rank].label}; only an Owner can change that.`); if (a.status !== 'active') return E(`${a.name} is already banned.`);
        if (lvlOf(a.rank)) a.rank = 'member'; a.mgmt = []; a.status = 'banned'; a.bannedAt = now(); delete a.banUntil; a.banReason = String(m.reason || 'Management Board decision').slice(0, 120);
        log(db, w, '🚫', `<strong>${esc(a.name)}</strong> was banned ${how}.${m.reason ? ` Reason: ${esc(m.reason)}` : ''}`); notify(db, a.name, '🚫', `You were banned by the Management Board.${m.reason ? ` Reason: ${m.reason}` : ''} You can appeal.`);
        chatPush(db, { type:'system', text:`🚫 ${a.name} was banned by the Management Board.` }); return OK('Done.'); }
      if (kind === 'unban') { if (a.status === 'active') return E(`${a.name} isn’t banned.`); if (a.status === 'perm') return E('Only an Owner can lift a permanent ban.');
        a.status = 'active'; a.violations = 0; delete a.banReason; delete a.banUntil; notify(db, a.name, '✅', 'The Management Board lifted your ban. Welcome back!'); log(db, w, '✅', `<strong>${esc(a.name)}</strong> was unbanned ${how}.`); return OK('Done.'); }
      if (kind === 'seat') { const S0 = boardSeats(db), k0 = key(a.name); if (m.on && lvlOf(a.rank) < 0.3) return E(`${a.name} isn’t staff.`);
        db.boardSeats = m.on ? (S0.includes(k0) ? S0 : [...S0, k0]) : S0.filter(x => x !== k0);
        log(db, w, '⚖️', `<strong>${esc(a.name)}</strong> was ${m.on ? 'given a seat on' : 'removed from'} the Management Board ${how}.`, 'rank'); notify(db, a.name, '⚖️', m.on ? 'The board voted you onto the Management Board!' : 'The board voted to remove you from the Management Board.'); return OK('Done.'); }
      if (kind === 'team') { const T = a.teams || (a.teams = []), has = T.includes(m.team); if (has === !!m.on) return E(`${a.name} is ${has ? 'already' : 'not'} in the ${m.team}.`);
        a.teams = m.on ? [...T, m.team] : T.filter(x => x !== m.team); log(db, w, '🧩', `<strong>${esc(a.name)}</strong> was ${m.on ? 'added to' : 'removed from'} the ${esc(m.team)} ${how}.`, 'rank');
        notify(db, a.name, '🧩', m.on ? `You're now in the ${m.team}!` : `You're no longer in the ${m.team}.`); return OK('Done.'); }
      if (kind === 'status') { if (m.status2) { a.badge = { text:m.status2, by:'Management Board', at:now() }; notify(db, a.name, '🏷️', `The Management Board gave you the status “${m.status2}”.`); } else delete a.badge;
        log(db, w, '🏷️', `<strong>${esc(a.name)}</strong> ${m.status2 ? `got the status <strong>${esc(m.status2)}</strong>` : 'had their status removed'} ${how}.`, 'rank'); return OK('Done.'); }
      if (kind === 'mute') { const mins = clamp(Math.round(+m.minutes || 60), 1, 10080); a.mutedUntil = now() + mins * 60000; a.muteReason = String(m.reason || 'Management Board').slice(0, 100);
        notify(db, a.name, '🔇', `The Management Board muted you for ${fmtDur(mins)}.${m.reason ? ` Reason: ${m.reason}` : ''}`); log(db, w, '🔇', `<strong>${esc(a.name)}</strong> muted for ${fmtDur(mins)} ${how}.`, 'chat'); return OK('Done.'); }
      if (kind === 'warnreset') { a.warnings = 0; a.violations = 0; notify(db, a.name, '🧽', 'The Management Board cleared your warnings. Fresh start!'); log(db, w, '🧽', `<strong>${esc(a.name)}</strong>’s warnings were cleared ${how}.`); return OK('Done.'); }
      terminate(db, w, a, m.scope, m.reason, how); return OK('Done.');
    }
    function applyRank(db, w, a, rank, how) {
      const old = a.rank || 'member'; if (old === rank) return E(`${a.name} is already ${RANKS[rank].label}.`);
      a.rank = rank; const up = lvlOf(rank) > lvlOf(old);
      if (!lvlOf(rank)) { a.mgmt = []; delete a.onDuty; }
      log(db, w, up ? '⬆️' : '⬇️', `<strong>${esc(a.name)}</strong> is now <strong>${RANKS[rank].label}</strong> (was ${RANKS[old].label})${how ? ' ' + how : ''}.`, 'rank');
      chatPush(db, { type:'system', text:`${up ? '⬆️' : '⬇️'} ${a.name} is now ${RANKS[rank].label}.` });
      notify(db, a.name, up ? '⭐' : '⬇️', up ? `You’re now ${RANKS[rank].label}! Open the shield button to see your tools.` : `Your rank changed to ${RANKS[rank].label}.`);
      return OK(`${a.name} is now ${RANKS[rank].label}.`, { icon:'⭐' });
    }
    function terminate(db, w, a, scope, reason, how) {
      const roles = mgmtOf(a).map(k => MGMT[k].label), oldRank = a.rank;
      a.mgmt = [];
      if (scope === 'staff') { a.rank = 'member'; delete a.onDuty; }
      const what = scope === 'staff' ? `terminated from staff${lvlOf(oldRank) ? ` (was ${RANKS[oldRank].label})` : ''}` : 'removed from management';
      log(db, w, '⚖️', `<strong>${esc(a.name)}</strong> was ${what} ${how}.${roles.length ? ` Roles removed: ${esc(roles.join(', '))}.` : ''}${reason ? ` Reason: ${esc(reason)}` : ''}`, 'rank');
      notify(db, a.name, '⚖️', `You were ${what} by the Management Board.${reason ? ` Reason: ${reason}` : ''}`);
    }
    function boardTally(db, m) {
      const voters = boardMembers(db, m.target).map(a => key(a.name)), n = voters.length, need = Math.floor(n / 2) + 1;
      const yes = voters.filter(k => m.votes[k] === 'yes').length, no = voters.filter(k => m.votes[k] === 'no').length;
      return { n, need, yes, no };
    }
    function boardSettle(db, m, w) {
      if (m.status !== 'open') return;
      const t = boardTally(db, m), a = db.accounts[key(m.target)];
      if (!a && m.kind !== 'proposal') { m.status = 'cancelled'; m.decidedAt = now(); return; }
      if (t.yes >= t.need) { m.status = 'passed'; m.decidedAt = now(); const r = applyMotion(db, w, m, `by a Management Board vote (${t.yes}–${t.no})`); if (r && r.err) m.note = r.err; }
      else if (t.no > t.n - t.need) { m.status = 'failed'; m.decidedAt = now(); log(db, w, '⚖️', `Board vote on <strong>${esc(m.target)}</strong> (${esc(motionText(m))}) failed (${t.yes}–${t.no}).`, 'rank'); }
      else if (now() - m.at > 7 * 864e5) { m.status = 'failed'; m.decidedAt = now(); }
    }
    /* ── 📅 Meeting Center: scheduled staff / management / board meetings with RSVPs, agenda, minutes, decisions and action items ── */
    const MEET_AUD = { staff:'All staff', mgmt:'Management', board:'Management Board' };
    const meetList = db => db.meetings || (db.meetings = []);
    const canSeeMeet = (w, m) => !!w.acct && (m.audience === 'board' ? isBoard(w) : m.audience === 'mgmt' ? isMgmt(w) || isBoard(w) : w.lvl >= 0.3);
    const canHostMeet = w => !!w.acct && (w.lvl >= 2 || isBoard(w) || isMgmt(w));
    const meetBoss = (w, m) => !!w.acct && (key(m.host) === key(w.acct.name) || w.lvl >= 4 || (m.audience === 'board' && isBoard(w) && w.lvl >= 3));
    const meetInvitees = (db, m) => Object.values(db.accounts).filter(a => a.status === 'active' && canSeeMeet(who(db, { name:a.name }), m));
    const fmtWhen = t => new Date(t).toUTCString().slice(0, 22) + ' UTC';
    function meetGet(db, w, id) { const m = meetList(db).find(x => x.id === id); if (!m || !canSeeMeet(w, m)) return [null, 'Meeting not found.']; return [m, '']; }
    function meetTick(db) {
      let ch = false; const t = now();
      for (const m of meetList(db)) {
        if (m.status === 'scheduled' && !m.reminded && m.when - t <= 15 * 60000 && m.when > t - 60000) { m.reminded = true; ch = true; meetInvitees(db, m).forEach(a => notify(db, a.name, '📅', `“${m.title}” starts in 15 minutes. Open Meetings in the staff panel.`)); }
        if (m.status === 'live' && t - (m.startedAt || t) > 6 * 3600000) { m.status = 'ended'; m.endedAt = t; ch = true; }
      }
      const old = meetList(db).filter(m => m.status !== 'scheduled' && m.status !== 'live' && t - (m.endedAt || m.when) > 90 * 864e5);
      if (old.length) { db.meetings = meetList(db).filter(m => !old.includes(m)); ch = true; }
      return ch;
    }
    function meetView(db, w) {
      if (!w.acct || w.lvl < 0.3 && !isBoard(w) && !isMgmt(w)) return null;
      const me = key(w.acct.name);
      return { canHost:canHostMeet(w), list:meetList(db).filter(m => canSeeMeet(w, m)).sort((a, b) => a.when - b.when).map(m => Object.assign({}, m, {
        audLabel:MEET_AUD[m.audience] || m.audience, boss:meetBoss(w, m), myRsvp:(m.rsvp || {})[me] || '', here:(m.present || []).some(n => key(n) === me),
        invited:meetInvitees(db, m).length })) };
    }
    // for the Discord bot: read-only facts about the game (online list comes from the server)
    function botInfo(db, what, q, online) {
      online = Array.isArray(online) ? online : [];
      const accts = Object.values(db.accounts), acctOf = x => db.accounts[key(x || '')] || accts.find(a => a.discordId && String(a.discordId) === String(x)) || null;
      const total = a => Object.values(a.plays || {}).reduce((n, p) => n + (p.count || 0), 0);
      const gameTitle = id => byId[id] ? byId[id].title : id === 'training-center' ? 'Training Center' : id === 'meeting-hall' ? 'Meeting Hall' : id;
      const staffLvl = a => a.status === 'active' ? lvlOf(a.rank) : 0;
      const isOn = n => online.some(o => key(o.name) === key(n));
      if (what === 'online') return { online:online.map(o => ({ name:o.name, rank:RANKS[o.rank] ? RANKS[o.rank].label : o.rank, where:o.where || '' })), total:online.length };
      if (what === 'profile') {
        const a = acctOf(q); if (!a) return E(`No GameVault account called “${String(q || '').slice(0, 20)}”.`);
        const top = Object.entries(a.plays || {}).sort((x, y) => y[1].count - x[1].count).slice(0, 3).map(([id, p]) => `${gameTitle(id)} (${p.count})`);
        const susp = a.status === 'banned' && a.banUntil > now();
        return { name:a.name, rank:RANKS[a.rank] ? RANKS[a.rank].label : a.rank, staff:staffLvl(a) >= 0.3, teams:a.teams || [], mgmt:(a.mgmt || []).length, badge:a.badge ? a.badge.text : '', created:a.created || 0, lastSeen:a.lastSeen || 0,
          plays:total(a), games:(a.library || []).length, top, online:isOn(a.name), where:(online.find(o => key(o.name) === key(a.name)) || {}).where || '', linked:!!a.discordId,
          status:a.status === 'perm' ? 'Permanently banned' : susp ? 'Suspended' : a.status !== 'active' ? 'Banned' : isMuted(a) ? 'Muted' : 'Good standing', board:boardSeats(db).includes(key(a.name)) };
      }
      if (what === 'stats') {
        const act = accts.filter(a => a.status === 'active'), plays = accts.reduce((n, a) => n + total(a), 0);
        return { accounts:accts.length, staff:act.filter(a => staffLvl(a) >= 0.3).length, online:online.length, games:GAMES.filter(g => !g.bundle).length, plays,
          trainings:Object.values(trList(db)).filter(r => r.status === 'open' || r.status === 'accepted').length, meetings:meetList(db).filter(m => m.status === 'scheduled' || m.status === 'live').length,
          lockdown:!!(db.lockdown && db.lockdown.on), slow:db.slowMode || 0, banned:accts.filter(a => a.status !== 'active').length };
      }
      if (what === 'games' || what === 'game') {
        const rows = {};
        for (const a of accts) for (const [id, p] of Object.entries(a.plays || {})) { const r = rows[id] || (rows[id] = { id, title:gameTitle(id), plays:0, players:0, best:[] }); r.plays += p.count || 0; r.players++; if (a.best && a.best[id]) r.best.push({ name:a.name, score:a.best[id] }); }
        for (const r of Object.values(rows)) r.best = r.best.sort((x, y) => y.score - x.score).slice(0, 5);
        if (what === 'game') { const g = findGame(q); if (!g) return E(`No game called “${String(q || '').slice(0, 30)}”.`); const r = rows[g.id] || { plays:0, players:0, best:[] };
          return { id:g.id, title:g.title, desc:g.desc || g.description || '', cat:g.cat || g.category || '', plays:r.plays, players:r.players, best:r.best, playingNow:online.filter(o => o.where === g.title || o.where === g.id).map(o => o.name) }; }
        return { games:Object.values(rows).sort((x, y) => y.plays - x.plays).slice(0, 15), list:GAMES.filter(g => !g.bundle).map(g => ({ id:g.id, title:g.title })) };
      }
      if (what === 'top') {
        const d = db.daily && db.daily.date === dayKey() ? Object.values(db.daily.scores || {}).sort((x, y) => y.r - x.r || x.at - y.at).slice(0, 10) : [];
        return { players:accts.filter(a => a.status === 'active').map(a => ({ name:a.name, plays:total(a) })).filter(x => x.plays).sort((x, y) => y.plays - x.plays).slice(0, 10), daily:d.map(x => ({ name:x.name, r:x.r })) };
      }
      if (what === 'staff') return { staff:accts.filter(a => staffLvl(a) >= 0.3).sort((x, y) => lvlOf(y.rank) - lvlOf(x.rank) || x.name.localeCompare(y.name)).map(a => ({ name:a.name, rank:RANKS[a.rank].label, online:isOn(a.name), board:boardSeats(db).includes(key(a.name)) })) };
      if (what === 'training') {
        const T = id => TR_TYPES[id] || { label:id === 'all' ? 'All Training' : id, emoji:'🎓' };
        const sessions = Object.values(db.sessions || {}).filter(x => x.status === 'live' || x.status === 'grading').map(x => ({ id:x.id, type:x.type, label:T(x.type).label, emoji:T(x.type).emoji, host:x.hostName, mode:x.mode, section:x.section || '', joinOpen:x.joinOpen,
          trainees:Object.entries(x.trainees || {}).map(([n, t]) => ({ name:n, result:t.result || '' })), roles:Object.keys(x.roles || {}) }));
        const requests = Object.values(trList(db)).filter(r => r.status === 'open' || r.status === 'accepted').sort((a, b) => (a.at || 0) - (b.at || 0)).map(r => ({ id:r.id, type:r.type, label:T(r.type).label, emoji:T(r.type).emoji,
          user:r.user || r.discordTag || '?', status:r.status, trainer:r.trainerName || r.trainer || '', room:r.room || '', when:r.when || 0, at:r.at || 0 }));
        return { sessions, requests };
      }
      if (what === 'chat') return { chat:db.chat.filter(m => m.user && !m.to && m.type !== 'system').slice(-12).map(m => ({ name:m.user, text:String(m.text || '').slice(0, 200), at:m.at || 0 })) };
      return E('Unknown info request.');
    }
    // for the Discord bot: every meeting, plain data (the bot decides which channel can see what)
    function meetFeed(db) {
      return meetList(db).map(m => { const rs = Object.entries(m.rsvp || {}), nm = k => (db.accounts[k] || {}).name || 'Deleted user';
        return { id:m.id, title:m.title, when:m.when, dur:m.dur, audience:m.audience, audLabel:MEET_AUD[m.audience] || m.audience, host:m.host, status:m.status, startedAt:m.startedAt || 0, endedAt:m.endedAt || 0,
          invited:meetInvitees(db, m).length, going:rs.filter(([, v]) => v === 'yes').map(([k]) => nm(k)), maybe:rs.filter(([, v]) => v === 'maybe').map(([k]) => nm(k)), no:rs.filter(([, v]) => v === 'no').map(([k]) => nm(k)),
          present:(m.present || []).slice(), agenda:(m.agenda || []).map(a => ({ text:a.text, done:!!a.done })), decisions:(m.decisions || []).map(d => d.text),
          actions:(m.actions || []).map(a => ({ text:a.text, who:a.who || '', done:!!a.done })), notes:m.notes || '' }; });
    }
    // a Discord user acting on a meeting through their linked GameVault account
    function meetDiscord(db, discordId, op, args) {
      const a = Object.values(db.accounts).find(x => x.discordId && String(x.discordId) === String(discordId));
      if (!a) return E('Your Discord isn’t linked to a GameVault account yet. Use /verify first.');
      if (op === 'create') return ops.meetCreate(db, { name:a.name }, args || {});
      if (op === 'ctl') return ops.meetCtl(db, { name:a.name }, args || {});
      return E('Unknown meeting request.');
    }
    function boardView(db, w) {
      if (!isBoard(w)) return null;
      const ms = (db.motions || []); ms.forEach(m => boardSettle(db, m, { label:'Management Board' }));
      return { owner:w.lvl >= 5, chooser:w.lvl >= 4, me:key(w.acct.name), members:boardMembers(db).map(a => a.name), seats:boardSeats(db).slice(),
        recs:(db.mgmtNotes || []).filter(n => n.status === 'pending'),
        motions:ms.slice(0, 60).map(m => Object.assign({}, m, boardTally(db, m), { what:motionText(m), kind:m.kind || 'term', myVote:m.votes[key(w.acct.name)] || null, voted:Object.keys(m.votes).length })) };
    }
    /* ── staff duty: /duty on the site or on Discord (they stay in sync) ── */
    function setDuty(db, acct, on, src) {
      if (!acct) return E('Please sign in first.');
      if (lvlOf(acct.rank) < 0.3) return E('Only staff can go on duty.');
      const want = on === undefined ? !acct.onDuty : !!on;
      if (want === !!acct.onDuty) return OK(want ? '🟢 You\'re already on duty.' : '🔴 You\'re already off duty.');
      let mins = 0;
      if (want) acct.onDuty = now(); else { mins = Math.round((now() - acct.onDuty) / 60000); acct.dutyTotal = (acct.dutyTotal || 0) + mins; delete acct.onDuty; }
      log(db, { name:acct.name, label:acct.name, lvl:lvlOf(acct.rank) }, want ? '🟢' : '🔴', `<strong>${esc(acct.name)}</strong> is ${want ? 'on duty' : `off duty after ${mins} min`}${src === 'discord' ? ' (from Discord)' : ''}.`, 'mod');
      if (src !== 'discord') { try { opt.onDuty && opt.onDuty(acct.name, want, acct.discordId || null, mins); } catch (_) {} }
      return OK(want ? '🟢 You\'re on duty. Staff tools like /tp are unlocked.' : `🔴 You're off duty after ${mins} min.`, { icon:want ? '🟢' : '🔴', onDuty:want });
    }
    /* ── Discord verification: code shown in the website account's notifications ── */
    function verifyStart(db, name, discordId, discordTag) {
      const a = db.accounts[key(name || '')]; if (!a) return E(`No website account called “${name || ''}”.`);
      const t = now(); db.verifyCodes = Object.fromEntries(Object.entries(db.verifyCodes || {}).filter(([, v]) => v.exp > t));
      for (const [c, v] of Object.entries(db.verifyCodes)) if (v.discordId === String(discordId)) delete db.verifyCodes[c];
      let code; do { code = String(100000 + Math.floor(Math.random() * 900000)); } while (db.verifyCodes[code]);
      db.verifyCodes[code] = { name:a.name, discordId:String(discordId), discordTag:String(discordTag || '').slice(0, 40), exp:t + 30 * 60000, tries:0 };
      notify(db, a.name, '🔐', `Discord verification code: ${code} · Someone (${String(discordTag || 'a Discord user').slice(0, 40)}) wants to link this account. Only type the code in Discord if it was you. It expires in 30 minutes.`);
      return OK('Code sent.', { name:a.name });
    }
    function verifyFinish(db, discordId, code) {
      const t = now(), c = (db.verifyCodes || {})[String(code || '').replace(/\D/g, '')];
      if (!c || c.exp < t || c.discordId !== String(discordId)) {
        for (const v of Object.values(db.verifyCodes || {})) if (v.discordId === String(discordId)) { v.tries++; if (v.tries >= 5) v.exp = 0; }
        return E('That code is wrong or expired. Use /verify again to get a new one.');
      }
      const a = db.accounts[key(c.name)]; if (!a) return E('That account no longer exists.');
      for (const x of Object.values(db.accounts)) if (x.discordId === c.discordId) { delete x.discordId; delete x.discordTag; }
      a.discordId = c.discordId; a.discordTag = c.discordTag;
      for (const k of Object.keys(db.verifyCodes)) if (db.verifyCodes[k].discordId === c.discordId) delete db.verifyCodes[k];
      for (const r of Object.values(trList(db))) if (!r.user && r.discordId === c.discordId) r.user = a.name;
      notify(db, a.name, '✅', `Your account is now verified and linked to Discord (${c.discordTag}).`);
      try { opt.onLink && opt.onLink(a.name, c.discordId); } catch (_) {}
      return OK(`✅ Verified! Discord is linked to ${a.name}.`, { name:a.name });
    }
    /* ── statuses: a little tag next to someone's name, given by Management+ ── */
    const STATUSES = {
      vip:'⭐ VIP', mvp:'🏆 MVP', og:'🧡 OG', builder:'🧱 Builder', artist:'🎨 Artist', eventwinner:'🎉 Event Winner',
      champion:'👑 Champion', creator:'🎬 Creator', supporter:'💜 Supporter', bughunter:'🐞 Bug Hunter',
    };
    const canGiveStatus = w => !!w.acct && (mgmtOf(w.acct).length > 0 || w.lvl >= 2 || isBoard(w));
    function setStatus(db, w, name, status) {
      if (!canGiveStatus(w)) return E('Only Management and Admins+ can give statuses.');
      const a = db.accounts[key(name)]; if (!a) return E(`No member called “${name || ''}”.`);
      if (a !== w.acct && lvlOf(a.rank) > w.lvl && w.lvl < 5) return E(`${a.name} is ranked above you.`);
      let raw = String(status || '').trim();
      if (!raw || /^(clear|none|remove|off|reset)$/i.test(raw)) {
        if (!a.badge) return E(`${a.name} doesn't have a status.`);
        const old = a.badge.text; delete a.badge;
        log(db, w, '🏷️', `Removed the status <strong>${esc(old)}</strong> from <strong>${esc(a.name)}</strong>.`, 'rank');
        return OK(`🏷️ Removed ${a.name}'s status.`, { icon:'🏷️' });
      }
      const text = STATUSES[raw.toLowerCase().replace(/[\s_-]/g, '')] || raw.replace(/[<>]/g, '').replace(/\s+/g, ' ').slice(0, 24);
      if (!text.trim()) return E('Write a status first.');
      if (/(owner|admin|moderator|\bmod\b|staff|management|helper)/i.test(text) && !STATUSES[raw.toLowerCase()]) return E('Statuses can\'t look like a staff rank. Use /rank or /mgmt for that.');
      a.badge = { text, by:w.acct.name, at:now() };
      log(db, w, '🏷️', `Gave <strong>${esc(a.name)}</strong> the status <strong>${esc(text)}</strong>.`, 'rank');
      notify(db, a.name, '🏷️', `${w.acct.name} gave you the status “${text}”. It shows next to your name.`);
      return OK(`🏷️ ${a.name} now has the status “${text}”.`, { icon:'🏷️' });
    }
    const NOTE_KINDS = { note:'📝', promo:'⬆️', demote:'⬇️', concern:'⚠️', idea:'💡' };
    Object.assign(ops, {
      setMgmt(db, actor, { name, role, on }) { return setMgmt(db, who(db, actor), name, role, on); },
      boardSeat(db, actor, { name, on }) {
        const w = who(db, actor); if (w.lvl < 4) return E('Only Co-Owners and Owners choose the Management Board.');
        const seats = boardSeats(db), a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
        if (lvlOf(a.rank) >= 4) return E(`${a.name} is ${RANKS[a.rank].label}; Co-Owners are always on the board and Owners don’t need a seat.`);
        if (on && lvlOf(a.rank) < 0.3) return E(`${a.name} isn’t staff. Give them a staff rank first.`);
        const k = key(a.name), has = seats.includes(k); if (!!on === has) return E(`${a.name} is ${has ? 'already' : 'not'} on the board.`);
        db.boardSeats = on ? [...seats, k] : seats.filter(x => x !== k);
        log(db, w, '⚖️', `<strong>${esc(a.name)}</strong> was ${on ? 'given a seat on' : 'removed from'} the Management Board.`, 'rank');
        notify(db, a.name, '⚖️', on ? 'You’re now on the Management Board! Open the shield button → ⚖️ Management Board.' : 'You were removed from the Management Board.');
        return OK(`${a.name} ${on ? 'joined' : 'left'} the Management Board.`, { icon:'⚖️' });
      },
      meetCreate(db, actor, { title, when, dur, audience, agenda }) {
        const w = who(db, actor); if (!canHostMeet(w)) return E('Head Mods+, management and the board can schedule meetings.');
        title = String(title || '').replace(/[<>]/g, '').trim().slice(0, 80); if (title.length < 3) return E('Give the meeting a title.');
        when = +when; if (!when || when < now() - 3600000) return E('Pick a time in the future.'); if (when > now() + 365 * 864e5) return E('That’s too far ahead.');
        audience = MEET_AUD[audience] ? audience : 'staff';
        if (audience === 'board' && !isBoard(w)) return E('Only board members can schedule board meetings.');
        const m = { id:uid(), title, when, dur:clamp(Math.round(+dur || 30), 5, 240), audience, host:w.acct.name, status:'scheduled', at:now(), rsvp:{ [key(w.acct.name)]:'yes' },
          agenda:String(agenda || '').split('\n').map(x => x.replace(/[<>]/g, '').trim()).filter(Boolean).slice(0, 20).map(text => ({ id:uid(), text:text.slice(0, 140), by:w.acct.name, done:false })),
          present:[], notes:'', decisions:[], actions:[] };
        meetList(db).push(m); if (meetList(db).length > 200) db.meetings = meetList(db).slice(-200);
        meetInvitees(db, m).forEach(a => { if (a !== w.acct) notify(db, a.name, '📅', `${w.acct.name} scheduled “${title}” (${MEET_AUD[audience]}) for ${fmtWhen(when)}. RSVP in Meetings.`); });
        log(db, w, '📅', `Meeting scheduled: <strong>${esc(title)}</strong> · ${esc(MEET_AUD[audience])}.`, 'system');
        return OK(`📅 “${title}” scheduled.`, { icon:'📅', data:{ id:m.id } });
      },
      meetCtl(db, actor, { id, what, text, value, item, who:target }) {
        const w = who(db, actor); const [m, err] = meetGet(db, w, id); if (err) return E(err);
        const me = w.acct.name, boss = meetBoss(w, m), closed = m.status === 'ended' || m.status === 'cancelled';
        const clean = (v, n) => String(v || '').replace(/[<>]/g, '').trim().slice(0, n);
        const needBoss = () => boss ? '' : 'Only the host (or an Owner / Co-Owner) can do that.';
        switch (what) {
          case 'rsvp': { if (closed) return E('That meeting is over.'); if (!['yes', 'no', 'maybe'].includes(value)) return E('RSVP yes, no or maybe.'); (m.rsvp || (m.rsvp = {}))[key(me)] = value; return OK(value === 'yes' ? '✅ See you there!' : value === 'no' ? '❌ Marked as not going.' : '🤔 Marked as maybe.'); }
          case 'agendaAdd': { if (closed) return E('That meeting is over.'); const t = clean(text, 140); if (t.length < 2) return E('Type an agenda item.'); if (m.agenda.length >= 30) return E('The agenda is full.'); m.agenda.push({ id:uid(), text:t, by:me, done:false }); return OK('📝 Added to the agenda.'); }
          case 'agendaToggle': { const e = needBoss(); if (e) return E(e); const a = m.agenda.find(x => x.id === item); if (!a) return E('Item not found.'); a.done = !a.done; return OK(a.done ? '✔️ Item done.' : 'Item reopened.'); }
          case 'agendaDel': { const a = m.agenda.find(x => x.id === item); if (!a) return E('Item not found.'); if (!boss && key(a.by) !== key(me)) return E('Only the host or whoever added it can remove it.'); m.agenda = m.agenda.filter(x => x !== a); return OK('Removed.'); }
          case 'start': { const e = needBoss(); if (e) return E(e); if (m.status !== 'scheduled') return E('This meeting isn’t waiting to start.'); m.status = 'live'; m.startedAt = now(); if (!m.present.some(n => key(n) === key(me))) m.present.push(me);
            meetInvitees(db, m).forEach(a => { if (a !== w.acct) notify(db, a.name, '🔴', `“${m.title}” has started! Join from Meetings or the 🏛️ Meeting Hall.`); });
            log(db, w, '🔴', `Meeting started: <strong>${esc(m.title)}</strong>.`, 'system'); return OK('🔴 Meeting started. Everyone invited was notified.'); }
          case 'here': { if (m.status !== 'live') return E('You can check in once the meeting has started.'); if (!m.present.some(n => key(n) === key(me))) m.present.push(me); return OK('🙋 Checked in.'); }
          case 'notes': { const e = needBoss(); if (e) return E(e); m.notes = clean(text, 4000); return OK('📝 Minutes saved.'); }
          case 'decision': { if (!boss && m.status !== 'live') return E('Decisions are added during the meeting.'); const t = clean(text, 200); if (t.length < 3) return E('Type the decision.'); m.decisions.push({ id:uid(), text:t, by:me, at:now() }); return OK('✅ Decision recorded.'); }
          case 'decisionDel': { const e = needBoss(); if (e) return E(e); m.decisions = m.decisions.filter(x => x.id !== item); return OK('Removed.'); }
          case 'action': { const t = clean(text, 160); if (t.length < 3) return E('Type the action item.'); const owner = target && db.accounts[key(target)] ? db.accounts[key(target)].name : '';
            m.actions.push({ id:uid(), text:t, who:owner, by:me, done:false }); if (owner && key(owner) !== key(me)) notify(db, owner, '📌', `Action item from “${m.title}”: ${t}`); return OK('📌 Action item added.'); }
          case 'actionToggle': { const a = m.actions.find(x => x.id === item); if (!a) return E('Item not found.'); if (!boss && key(a.who) !== key(me)) return E('Only the host or the person it’s assigned to can tick it.'); a.done = !a.done; return OK(a.done ? '✔️ Done!' : 'Reopened.'); }
          case 'actionDel': { const e = needBoss(); if (e) return E(e); m.actions = m.actions.filter(x => x.id !== item); return OK('Removed.'); }
          case 'end': { const e = needBoss(); if (e) return E(e); if (m.status !== 'live') return E('This meeting isn’t live.'); m.status = 'ended'; m.endedAt = now(); if (text != null) m.notes = clean(text, 4000);
            const done = m.agenda.filter(x => x.done).length;
            meetInvitees(db, m).forEach(a => notify(db, a.name, '🏁', `“${m.title}” ended. ${m.decisions.length} decision${m.decisions.length === 1 ? '' : 's'}, ${m.actions.length} action item${m.actions.length === 1 ? '' : 's'}. Minutes are in Meetings.`));
            log(db, w, '🏁', `Meeting ended: <strong>${esc(m.title)}</strong> · ${m.present.length} present · ${done}/${m.agenda.length} agenda items.`, 'system'); return OK('🏁 Meeting ended. Minutes saved.'); }
          case 'edit': { const e = needBoss(); if (e) return E(e); if (closed) return E('That meeting is over.'); const t = clean(text, 80); if (t.length >= 3) m.title = t; if (+value > now() && m.status === 'scheduled') { m.when = +value; m.reminded = false;
              meetInvitees(db, m).forEach(a => { if (a !== w.acct) notify(db, a.name, '🕒', `“${m.title}” moved to ${fmtWhen(m.when)}.`); }); } return OK('Saved.'); }
          case 'cancel': { const e = needBoss(); if (e) return E(e); if (closed) return E('That meeting is already over.'); m.status = 'cancelled'; m.endedAt = now(); meetInvitees(db, m).forEach(a => { if (a !== w.acct) notify(db, a.name, '🚫', `“${m.title}” was cancelled.`); }); return OK('Meeting cancelled.'); }
          case 'delete': { if (!(w.lvl >= 4 || (key(m.host) === key(me) && m.status !== 'live'))) return E('Only the host or an Owner / Co-Owner can delete it.'); db.meetings = meetList(db).filter(x => x !== m); return OK('🗑️ Meeting deleted.'); }
        }
        return E('Unknown meeting action.');
      },
      boardPropose(db, actor, { name, scope, reason, now:instant, kind, role, on, rank, team, status, minutes, title, announce }) {
        const w = who(db, actor); if (!isBoard(w)) return E('Only the Management Board can do this.');
        reason = String(reason || '').trim().slice(0, 400);
        if (kind === 'proposal') { title = String(title || '').replace(/[<>]/g, '').trim().slice(0, 120); if (title.length < 5) return E('Give the proposal a title (at least 5 characters).');
          const m0 = { kind:'proposal', target:'📜 Proposal', title, reason, announce:!!announce };
          if (instant && w.lvl >= 5) { applyMotion(db, w, m0, `by ${w.label} (Owner)`); return OK(`📜 Decided: ${title}`, { icon:'📜' }); }
          return boardOpen(db, w, m0); }
        if (['ban', 'unban', 'seat', 'team', 'status', 'mute', 'warnreset'].includes(kind)) {
          const a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
          if (a === w.acct) return E('You can’t open a board vote about yourself.');
          if ((lvlOf(a.rank) >= 4 || a.locked) && kind !== 'team' && kind !== 'status') return E(`${a.name} is ${RANKS[a.rank].label}; only an Owner can change that.`);
          const spec = { kind, target:a.name, reason };
          if (kind === 'ban') { if (a.status !== 'active') return E(`${a.name} is already banned.`); if (reason.length < 5) return E('Give a reason (at least 5 characters).'); }
          if (kind === 'unban' && a.status === 'active') return E(`${a.name} isn’t banned.`);
          if (kind === 'seat') { spec.on = on !== false; if (spec.on && lvlOf(a.rank) < 0.3) return E(`${a.name} isn’t staff. Give them a staff rank first.`); if (spec.on === boardSeats(db).includes(key(a.name))) return E(`${a.name} is ${spec.on ? 'already' : 'not'} on the board.`); }
          if (kind === 'team') { const T0 = Object.values(TR_TYPES).filter(t => t.team).map(t => t.team), tm = T0.find(t => key(t) === key(team) || key(t).startsWith(key(team || '-'))); if (!tm) return E(`Teams: ${T0.join(', ')}.`); spec.team = tm; spec.on = on !== false; if ((a.teams || []).includes(tm) === spec.on) return E(`${a.name} is ${spec.on ? 'already' : 'not'} in the ${tm}.`); }
          if (kind === 'status') { const raw = String(status || '').trim(); spec.status2 = /^(|clear|none|remove)$/i.test(raw) ? '' : (STATUSES[raw.toLowerCase().replace(/[\s_-]/g, '')] || raw.replace(/[<>]/g, '').slice(0, 24)); if (!spec.status2 && !a.badge) return E(`${a.name} doesn't have a status.`);
            if (spec.status2 && /(owner|admin|moderator|\bmod\b|staff|management|helper)/i.test(spec.status2)) return E('Statuses can\'t look like a staff rank.'); }
          if (kind === 'mute') spec.minutes = clamp(Math.round(+minutes || 60), 1, 10080);
          if (kind === 'warnreset' && !a.warnings) return E(`${a.name} has no warnings.`);
          if (instant && w.lvl >= 5) { const r = applyMotion(db, w, spec, `by ${w.label} (Owner)`); return r && r.err ? r : OK(`Done: ${a.name} · ${motionText(spec)}.`, { icon:'⚖️' }); }
          return boardOpen(db, w, spec);
        }
        if (kind === 'role') { if (instant && w.lvl < 5) return E('Only Owners can change roles without a vote.'); return setMgmt(db, w, name, role, on !== false, false, reason); }
        if (kind === 'promo' || kind === 'demo') {   // one step up or down the rank ladder
          const a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
          if (a === w.acct) return E('You can’t vote on your own rank.');
          if (lvlOf(a.rank) >= 4 || a.locked) return E(`${a.name} is ${RANKS[a.rank].label}; only an Owner can change that.`);
          if (a.status !== 'active') return E(`${a.name} is banned.`);
          const i = RANK_ORDER.indexOf(a.rank || 'member'), up = kind === 'promo', to = RANK_ORDER[i + (up ? 1 : -1)];
          if (!to || i < 0) return E(up ? `${a.name} can’t go higher.` : `${a.name} is already a Member.`);
          if (up && lvlOf(to) >= 4) return E(`The board can promote up to Superadmin. ${a.name} is already ${RANKS[a.rank].label}.`);
          reason = String(reason || '').trim().slice(0, 400); if (!up && reason.length < 5) return E('Give a reason for the demotion (at least 5 characters).');
          const spec = { kind:'rank', target:a.name, rank:to, dir:up ? 'up' : 'down', reason };
          if (instant && w.lvl >= 5) return applyRank(db, w, a, to, `by ${w.label} (Owner)`);
          return boardOpen(db, w, spec);
        }
        if (kind === 'rank') { const a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
          if (w.lvl >= 5 && instant) return M.rank(db, w, a.name, rank);
          if (!RANKS[rank] || lvlOf(rank) >= 4) return E('The board can vote on ranks up to Superadmin.'); if (lvlOf(a.rank) >= 4 || a.locked) return E(`${a.name} is ${RANKS[a.rank].label}; only an Owner can change that.`);
          if (a === w.acct) return E('You can’t vote on your own rank.');
          return boardOpen(db, w, { kind:'rank', target:a.name, rank, reason }); }
        const [a, err] = boardTarget(db, w, name); if (err) return E(err);
        scope = scope === 'staff' ? 'staff' : 'mgmt'; reason = String(reason || '').trim().slice(0, 400);
        if (scope === 'mgmt' && !mgmtOf(a).length) return E(`${a.name} has no management roles. Choose “Terminate from staff” instead.`);
        if (reason.length < 5) return E('Give a reason (at least 5 characters).');
        if (instant) { if (w.lvl < 5) return E('Only Owners can terminate without a vote.'); terminate(db, w, a, scope, reason, `by ${w.label} (Owner)`); return OK(`${a.name} was ${scope === 'staff' ? 'terminated from staff' : 'removed from management'}.`, { icon:'⚖️' }); }
        return boardOpen(db, w, { kind:'term', target:a.name, scope, reason });
      },
      boardVote(db, actor, { id, vote }) {
        const w = who(db, actor); if (!isBoard(w)) return E('Only the Management Board can vote.');
        const m = (db.motions || []).find(x => x.id === id); if (!m) return E('That vote no longer exists.'); if (m.status !== 'open') return E('That vote is already closed.');
        if (key(m.target) === key(w.acct.name)) return E('You can’t vote on yourself.');
        if (!['yes', 'no', 'abstain'].includes(vote)) return E('Vote yes, no or abstain.');
        if (vote === 'abstain') delete m.votes[key(w.acct.name)]; else m.votes[key(w.acct.name)] = vote;
        boardSettle(db, m, w);
        return OK(m.status === 'passed' ? `Vote passed: ${m.target} · ${motionText(m)}.` : m.status === 'failed' ? 'Vote failed.' : 'Vote recorded.', { icon:'🗳️' });
      },
      boardDecide(db, actor, { id, decision }) {
        const w = who(db, actor), m = (db.motions || []).find(x => x.id === id); if (!m) return E('That vote no longer exists.'); if (m.status !== 'open') return E('That vote is already closed.');
        if (decision === 'cancel' && w.acct && (key(m.by) === key(w.acct.name) || w.lvl >= 5)) { m.status = 'cancelled'; m.decidedAt = now(); return OK('Vote cancelled.', { icon:'🛑' }); }
        if (w.lvl < 5) return E('Only Owners can decide a vote on their own.');
        const a = db.accounts[key(m.target)];
        if (decision === 'pass') { if (!a && m.kind !== 'proposal') return E('That member no longer exists.'); const r = applyMotion(db, w, m, `by ${w.label} (Owner)`); if (r && r.err) return r; m.status = 'passed'; m.decidedAt = now(); m.owner = w.acct.name; return OK(`Passed: ${m.target} · ${motionText(m)}.`, { icon:'⚖️' }); }
        if (decision === 'veto') { m.status = 'failed'; m.decidedAt = now(); m.owner = w.acct.name; log(db, w, '⚖️', `Owner vetoed the board vote on <strong>${esc(m.target)}</strong>.`, 'rank'); return OK('Vote vetoed.', { icon:'🛑' }); }
        return E('Unknown decision.');
      },
      setStatus(db, actor, { name, status }) { return setStatus(db, who(db, actor), name, status); },
      mgmtNote(db, actor, { kind, text, about }) {
        const w = who(db, actor); if (!isMgmt(w)) return E('Management only.');
        text = String(text || '').trim().slice(0, 600); if (!text) return E('Write something first.');
        kind = NOTE_KINDS[kind] ? kind : 'note';
        const ab = about ? db.accounts[key(about)] : null; if (about && !ab) return E(`No member called “${about}”.`);
        const n = { id:uid(), at:now(), by:w.acct.name, kind, text, about:ab ? ab.name : null, status:(kind === 'promo' || kind === 'demote') ? 'pending' : null };
        (db.mgmtNotes || (db.mgmtNotes = [])).unshift(n); db.mgmtNotes.splice(200);
        if (n.status) for (const a of Object.values(db.accounts)) if (lvlOf(a.rank) >= 3 && a.name !== w.acct.name) notify(db, a.name, NOTE_KINDS[kind], `${w.acct.name} recommends ${kind === 'promo' ? 'promoting' : 'demoting'} ${n.about || 'someone'}. Check 🔱 Superadmin.`);
        return OK('Posted to the management board.');
      },
      mgmtNoteDel(db, actor, { id }) {
        const w = who(db, actor), l = db.mgmtNotes || [], n = l.find(x => x.id === id); if (!n) return E('Note not found.');
        if (!(w.acct && (n.by === w.acct.name || w.lvl >= 3))) return E('Only the author or a Superadmin+ can delete this.');
        db.mgmtNotes = l.filter(x => x !== n); return OK('Deleted.');
      },
      mgmtDecide(db, actor, { id, decision }) {
        const w = who(db, actor); boardSeats(db); if (w.lvl < 3 && !isBoard(w)) return E('Superadmins+ and the Management Board only.');
        const n = (db.mgmtNotes || []).find(x => x.id === id); if (!n || !n.status) return E('Recommendation not found.');
        n.status = decision === 'approve' ? 'approved' : 'declined'; n.decidedBy = w.acct.name; n.decidedAt = now();
        notify(db, n.by, n.status === 'approved' ? '✅' : '❌', `Your recommendation about ${n.about || 'someone'} was ${n.status} by ${w.acct.name}.`);
        return OK(`Marked as ${n.status}.`);
      },
      /* optional email on your account: only you, the Owner and Co-Owners can see it */
      setEmail(db, actor, { email }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        email = cleanEmail(email);
        if (!email) { delete w.acct.email; return OK('Email removed from your account.', { icon:'📧' }); }
        if (!EMAIL_RE.test(email)) return E('That email doesn’t look right.');
        w.acct.email = email; return OK('Email saved. Only you and the Owner / Co-Owners can see it.', { icon:'📧' });
      },
      /* support tickets: members (or guests who can't sign in) ask for help, Helpers and up answer */
      ticketOpen(db, actor, { cat, subject, text, email, contact }) {
        const w = who(db, actor), T = db.tickets || (db.tickets = []);
        cat = TICKET_CATS[cat] ? cat : 'other';
        subject = String(subject || '').trim().slice(0, 80); text = String(text || '').trim().slice(0, 1500);
        email = cleanEmail(email); contact = String(contact || '').trim().slice(0, 30);
        if (!subject) return E('Add a short subject.'); if (text.length < 10) return E('Tell us a bit more (at least 10 characters).');
        if (email && !EMAIL_RE.test(email)) return E('That email doesn’t look right. Leave it empty if you don’t want to add one.');
        if (!w.acct) {
          if (cat !== 'account') return E('Sign in to open a support request. If you can’t sign in, choose “Account & sign-in”.');
          if (!email) return E('Add an email so we can reach you, since you’re not signed in.');
          if (!contact) return E('Add your GameVault username (or the one you tried).');
          if (T.filter(t => !t.user && t.status !== 'closed').length >= 40) return E('Too many open requests right now. Please try again later or ask in our Discord.');
        } else if (T.filter(t => t.user && key(t.user) === key(w.acct.name) && t.status !== 'closed').length >= 3) return E('You already have 3 open requests. Wait for a reply or close one first.');
        const n = (db.ticketSeq = (db.ticketSeq || 0) + 1), at = now();
        const t = { id:uid(), n, user:w.acct ? w.acct.name : null, contact:w.acct ? w.acct.name : contact, email:email || (w.acct && w.acct.email) || '', cat, subject, status:'open', at, upd:at, claimedBy:null,
                    msgs:[{ by:w.acct ? w.acct.name : contact + ' (guest)', staff:false, text, at }] };
        T.unshift(t); if (T.length > 400) T.splice(400);
        if (w.acct && email && !w.acct.email) w.acct.email = email;
        log(db, w.acct ? w : { label:contact + ' (guest)' }, '🎫', `Support request <strong>#${n}</strong> opened: ${esc(subject)}`, 'system');
        return OK(`Request #${n} sent. ${w.acct ? 'You’ll get a 🔔 notification when staff reply.' : 'Staff will reach you by email.'}`, { icon:'🎫', data:{ id:t.id, n } });
      },
      ticketReply(db, actor, { id, text }) {
        const w = who(db, actor), t = (db.tickets || []).find(x => x.id === id); if (!t) return E('That request no longer exists.');
        const staffSide = w.lvl >= 0.3, mine = w.acct && t.user && key(t.user) === key(w.acct.name);
        if (!staffSide && !mine) return E('That isn’t your request.');
        text = String(text || '').trim().slice(0, 1500); if (!text) return E('Write a reply first.');
        if (t.status === 'closed' && !staffSide) return E('This request is closed. Open a new one if you still need help.');
        const asStaff = staffSide && !mine;
        t.msgs.push({ by:w.label, staff:asStaff, rank:asStaff ? w.rank : null, text, at:now() }); t.msgs = t.msgs.slice(-60); t.upd = now();
        if (asStaff) { t.status = 'answered'; if (!t.claimedBy) t.claimedBy = w.label; if (t.user) notify(db, t.user, '🎫', `Staff replied to your support request #${t.n}: ${text.slice(0, 120)}`); }
        else { t.status = 'open'; if (t.claimedBy) notify(db, t.claimedBy, '🎫', `${w.label} replied to support request #${t.n}.`); }
        return OK('Reply sent.', { icon:'🎫' });
      },
      ticketStatus(db, actor, { id, status }) {
        const w = who(db, actor), t = (db.tickets || []).find(x => x.id === id); if (!t) return E('That request no longer exists.');
        const staffSide = w.lvl >= 0.3, mine = w.acct && t.user && key(t.user) === key(w.acct.name);
        if (status === 'claim') { if (!staffSide) return E('Staff only.'); t.claimedBy = w.label; t.upd = now(); return OK(`You’re handling #${t.n}.`, { icon:'🙋' }); }
        if (status === 'closed') { if (!staffSide && !mine) return E('That isn’t your request.'); t.status = 'closed'; t.closedBy = w.label; t.upd = now();
          if (t.user && !mine) notify(db, t.user, '✅', `Your support request #${t.n} was closed by ${w.label}.`); return OK(`Request #${t.n} closed.`, { icon:'✅' }); }
        if (status === 'open') { if (!staffSide && !mine) return E('That isn’t your request.'); t.status = 'open'; t.upd = now(); return OK(`Request #${t.n} reopened.`, { icon:'🎫' }); }
        if (status === 'delete') { if (w.lvl < 4) return E('Only the Owner and Co-Owners can delete requests.'); db.tickets = db.tickets.filter(x => x !== t); return OK(`Request #${t.n} deleted.`, { icon:'🗑️' }); }
        return E('Unknown action.');
      },
      /* 👕 SHOP: members ask for a GameVault shirt; only the GameVault and EthanH2905 accounts review the orders.
         Money and shipping addresses are handled by the payment link (e.g. a Square checkout), never stored here. */
      shirtOrder(db, actor, { item, size, qty, note }) {
        const w = who(db, actor); if (!w.acct) return E(needAcct(w));
        const C = shopCfg(db), it = SHOP_ITEMS[item] ? item : 'polo', I = SHOP_ITEMS[it];
        if (!C.open) return E('The shop is closed right now. Check back soon!');
        if (!I.sizes.includes(size)) return E('Pick a size.');
        qty = 1;   // one shirt per order (order again for more)
        note = String(note || '').trim().slice(0, 200);
        if (/\b\d{1,5}\s+\w+\s+(st|street|ave|avenue|rd|road|dr|drive|ln|lane|blvd|ct|court|way)\b/i.test(note) || /\b\d{5}(-\d{4})?\b/.test(note)) return E('Please don’t put your address here. You’ll enter it on the secure payment page.');
        const O = db.shirtOrders || (db.shirtOrders = []);
        if (O.filter(o => key(o.user) === key(w.acct.name) && ['pending', 'approved'].includes(o.status)).length >= 3) return E('You have 3 orders waiting to be approved or paid. Pay for or cancel one before ordering again.');
        const n = (db.shirtSeq = (db.shirtSeq || 0) + 1), at = now();
        // no review step: the order is ready to pay straight away, using the checkout link for its size
        const link = linkFor(C, size), ready = !!link && !badPayLink(link);
        const o = { id:uid(), n, user:w.acct.name, item:it, size, qty, note, price:sizePrice(C, size), total:sizePrice(C, size), status:ready ? 'approved' : 'pending', payLink:ready ? link : '', at, upd:at, history:[{ s:ready ? 'approved' : 'pending', by:w.acct.name, at }] };
        O.unshift(o); if (O.length > 500) O.splice(500);
        SHOP_ADMINS.forEach(k => { if (db.accounts[k]) notify(db, k, '👕', `New shirt order #${n} from ${w.acct.name}: ${I.name} (${size}), $${o.total.toFixed(2)}. ${ready ? 'Waiting for payment.' : 'No payment link for this size yet: add one in Shop settings.'}`); });
        log(db, w, '👕', `Shirt order <strong>#${n}</strong>: ${esc(I.name)} (${esc(size)})`, 'system');
        return OK(ready ? `Order #${n} is ready! Press 💳 Pay to finish on the secure payment page.` : `Order #${n} sent! The payment link for size ${size} isn’t set up yet. You’ll get a 🔔 notification when you can pay.`, { icon:'👕', data:{ id:o.id, n } });
      },
      shirtCancel(db, actor, { id }) {
        const w = who(db, actor), o = (db.shirtOrders || []).find(x => x.id === id); if (!o) return E('That order no longer exists.');
        if (!w.acct || key(o.user) !== key(w.acct.name)) return E('That isn’t your order.');
        if (!['pending', 'approved'].includes(o.status)) return E('This order can’t be cancelled any more. Open a support request if something’s wrong.');
        o.status = 'cancelled'; o.upd = now(); o.history.push({ s:'cancelled', by:w.acct.name, at:o.upd });
        return OK(`Order #${o.n} cancelled.`, { icon:'👕' });
      },
      shirtReview(db, actor, { id, action, note, payLink, price }) {
        const w = who(db, actor); if (!isShopAdmin(w)) return E('Only the GameVault and EthanH2905 accounts can review shirt orders.');
        const o = (db.shirtOrders || []).find(x => x.id === id); if (!o) return E('That order no longer exists.');
        note = String(note || '').trim().slice(0, 300); const I = SHOP_ITEMS[o.item] || SHOP_ITEMS.polo, C = shopCfg(db), at = now();
        const step = (s, msg, icon) => { o.status = s; o.upd = at; if (note) o.adminNote = note; o.history.push({ s, by:w.acct.name, at, note }); notify(db, o.user, icon, msg + (note ? ` Note: ${note.slice(0, 100)}` : '')); return OK(`Order #${o.n}: ${s}.`, { icon }); };
        if (action === 'approve') {
          if (o.status !== 'pending') return E('Only waiting orders can be approved.');
          const link = String(payLink || linkFor(C, o.size)).trim();
          if (!link) return E(`Add a payment link for size ${o.size} first (in Shop settings, or for this order).`);
          if (badPayLink(link)) return E('That payment link ' + badPayLink(link) + '.');
          if (price !== undefined && price !== '' && !(+price > 0 && +price <= 500)) return E('Price must be between $0.01 and $500.');
          o.price = +price > 0 ? +(+price).toFixed(2) : sizePrice(C, o.size); o.total = +(o.price * o.qty).toFixed(2);   // the shop's current price unless a special one is set
          o.payLink = link.slice(0, 300);
          return step('approved', `👕 Your shirt order #${o.n} was approved! Total $${o.total.toFixed(2)}. Open the Shop to pay.`, '✅');
        }
        if (action === 'decline') { if (!['pending', 'approved'].includes(o.status)) return E('Only waiting or approved orders can be declined.'); return step('declined', `Your shirt order #${o.n} was declined.`, '❌'); }
        if (action === 'paid') { if (o.status !== 'approved') return E('Mark it paid after it’s approved and you’ve seen the payment come in.'); return step('paid', `💸 Payment received for shirt order #${o.n}. Thanks! We’ll let you know when it ships.`, '💸'); }
        if (action === 'shipped') { if (o.status !== 'paid') return E('Only paid orders can be marked shipped.'); return step('shipped', `📦 Your shirt order #${o.n} has shipped!`, '📦'); }
        if (action === 'done') { if (!['shipped', 'paid'].includes(o.status)) return E('Only paid or shipped orders can be finished.'); return step('done', `🎉 Shirt order #${o.n} is complete. Enjoy your ${I.name}!`, '🎉'); }
        if (action === 'refunded') { if (!['paid', 'shipped'].includes(o.status)) return E('Only paid or shipped orders can be refunded.'); return step('refunded', `Your shirt order #${o.n} was refunded.`, '↩️'); }
        if (action === 'delete') { db.shirtOrders = db.shirtOrders.filter(x => x !== o); return OK(`Order #${o.n} deleted.`, { icon:'🗑️' }); }
        return E('Unknown action.');
      },
      shopConfig(db, actor, { open, price, bigExtra, payLink, payLinkBig, notice }) {
        const w = who(db, actor); if (!isShopAdmin(w)) return E('Only the GameVault and EthanH2905 accounts can change the shop.');
        const C = shopCfg(db);
        if (open !== undefined) C.open = !!open;
        if (price !== undefined) { if (!(+price > 0 && +price <= 500)) return E('Price must be between $0.01 and $500.'); C.price = +(+price).toFixed(2); }
        if (bigExtra !== undefined && bigExtra !== '') { if (!(+bigExtra >= 0 && +bigExtra <= 100)) return E('The extra for 2XL and up must be between $0 and $100.'); C.bigExtra = +(+bigExtra).toFixed(2); }
        if (payLink !== undefined) { payLink = String(payLink || '').trim(); if (payLink && badPayLink(payLink)) return E('The S–XL payment link ' + badPayLink(payLink) + '.'); C.payLink = payLink.slice(0, 300); }
        if (payLinkBig !== undefined) { payLinkBig = String(payLinkBig || '').trim(); if (payLinkBig && badPayLink(payLinkBig)) return E('The 2XL–5XL payment link ' + badPayLink(payLinkBig) + '.'); C.payLinkBig = payLinkBig.slice(0, 300); }
        if (notice !== undefined) C.notice = String(notice || '').trim().slice(0, 200);
        return OK('Shop settings saved.', { icon:'👕' });
      },
      /* GameVault account only: set a one-time password for a member who is locked out.
         Passwords are stored scrambled (hashed), so nobody can read them; this replaces it instead. */
      setPassword(db, actor, { name, pw, temp }) {
        const w = who(db, actor); if (!w.acct || key(w.acct.name) !== 'gamevault') return E('Only the GameVault account can change other people’s passwords.');
        const a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
        if (key(a.name) === 'gamevault' || a.locked || a.fixedPass) return E(`${a.name}’s password is protected and can’t be changed here.`);
        pw = String(pw || ''); if (pw.length < 6) return E('Passwords need at least 6 characters.'); if (pw.length > 64) return E('That password is too long.');
        if (pw.toLowerCase() === key(a.name)) return E('The password can’t be the same as the username.');
        a.pass = opt.hashPass(a.name, pw); a.tempPass = !!temp; a.gvPass = pw; a.gvPassAt = now();
        notify(db, a.name, '🔐', `Your password was changed by GameVault support.${temp ? ' You’ll be asked to choose a new one when you sign in.' : ''}`);
        log(db, w, '🔐', `Password changed for <strong>${esc(a.name)}</strong> by GameVault.`, 'system');
        return OK(`Password for ${a.name} changed.`, { icon:'🔐', data:{ name:a.name, temp:pw } });
      },
      resetPassword(db, actor, { name }) {
        const w = who(db, actor); if (!w.acct || key(w.acct.name) !== 'gamevault') return E('Only the GameVault account can reset passwords.');
        const a = db.accounts[key(name)]; if (!a) return E(`No member called “${String(name || '').slice(0, 20)}”.`);
        if (key(a.name) === 'gamevault' || a.locked || a.fixedPass) return E(`${a.name}’s password is protected and can’t be reset here.`);
        const abc = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', rnd = new Uint32Array(10);
        if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(rnd); else for (let i = 0; i < 10; i++) rnd[i] = Math.floor(Math.random() * 4294967296);
        const temp = Array.from(rnd, x => abc[x % abc.length]).join('');
        a.pass = opt.hashPass(a.name, temp); a.tempPass = true; a.gvPass = temp; a.gvPassAt = now();
        notify(db, a.name, '🔐', 'Your password was reset by GameVault support. You’ll be asked to choose a new one when you sign in.');
        log(db, w, '🔐', `Password reset for <strong>${esc(a.name)}</strong> (one-time password).`, 'system');
        return OK(`One-time password for ${a.name} created. Give it to them privately; they must change it when they sign in.`, { icon:'🔐', data:{ name:a.name, temp } });
      },
      ownerNote(db, actor, { text }) {
        const w = who(db, actor); if (w.lvl < 4) return E('Owners only.');
        text = String(text || '').trim().slice(0, 800); if (!text) return E('Write something first.');
        (db.ownerNotes || (db.ownerNotes = [])).unshift({ id:uid(), at:now(), by:w.acct.name, text }); db.ownerNotes.splice(100);
        return OK('Saved.');
      },
      ownerNoteDel(db, actor, { id }) { const w = who(db, actor); if (w.lvl < 4) return E('Owners only.'); db.ownerNotes = (db.ownerNotes || []).filter(x => x.id !== id); return OK('Deleted.'); },
    });

    function view(db, actor, extra) {
      extra = extra || {};
      boardSeats(db);
      const w = who(db, actor), staff = w.lvl >= PERMS.viewStaff, mgView = isMgmt(w), t = now();
      const me = w.acct ? { name:w.acct.name, rank:w.acct.rank, teams:w.acct.teams || [], locked:!!w.acct.locked, tempPass:!!w.acct.tempPass, noPass:!w.acct.pass, created:w.acct.created, status:w.acct.status, gameBans:w.acct.gameBans || {}, warnings:w.acct.warnings || 0, mutedUntil:w.acct.mutedUntil || 0, muteReason:w.acct.muteReason || '',
                            avatar:w.acct.avatar, mgmt:mgmtOf(w.acct), badge:w.acct.badge ? w.acct.badge.text : null, onDuty:!!w.acct.onDuty, library:w.acct.library, plays:w.acct.plays, best:w.acct.best, saves:w.acct.saves, wishlist:w.acct.wishlist, notifs:w.acct.notifs, annRead:w.acct.annRead, lastMsg:w.acct.lastMsg || 0,
                            email:w.acct.email || '', discordTag:w.acct.discordTag || null, verify:(() => { const t = now(); const e = Object.entries(db.verifyCodes || {}).filter(([, v]) => v.exp > t && key(v.name) === key(w.acct.name)).sort((x, y) => y[1].exp - x[1].exp)[0]; return e ? { code:e[0], tag:e[1].discordTag, exp:e[1].exp } : null; })() } : null;
      const accounts = {};
      for (const [k, a] of Object.entries(db.accounts)) {
        const p = { name:a.name, rank:a.rank, mgmt:mgmtOf(a), perks:perksOf(a), badge:a.badge ? a.badge.text : null, onDuty:lvlOf(a.rank) >= 0.3 && !!a.onDuty, locked:!!a.locked, created:a.created, avatar:a.avatar, status:a.status === 'active' ? 'active' : 'banned', games:a.library.length, lastMsg:a.lastMsg || 0, best:a.best, verified:!!a.discordId };
        if (!staff && mgView && lvlOf(a.rank) >= 0.3) p.lastSeen = a.lastSeen || 0;
        if (w.lvl >= 4 && w.acct) p.email = a.email || '';   // emails: Owner and Co-Owners only
        if (w.acct && key(w.acct.name) === 'gamevault' && a.gvPass) Object.assign(p, { gvPass:a.gvPass, gvPassAt:a.gvPassAt || 0 });   // passwords GameVault set: GameVault only, until the member changes it
        if (staff) p.perkUntil = Object.fromEntries(perksOf(a).map(k => [k, a.perks[k]]));
        if (staff) Object.assign(p, { status:a.status, warnings:a.warnings || 0, violations:a.violations || 0, mutedUntil:a.mutedUntil || 0, muteReason:a.muteReason || '', bannedAt:a.bannedAt, banReason:a.banReason, banUntil:a.banUntil || 0, gameBans:a.gameBans || {}, note:a.note || '', lastSeen:a.lastSeen || 0, plays:Object.values(a.plays).reduce((s, x) => s + x.count, 0) });
        accounts[k] = p;
      }
      const audOK = an => an.audience === 'all' || (an.audience === 'members' && w.acct) || (an.audience === 'staff' && staff);
      const announcements = db.announcements.filter(an => staff || (audOK(an) && (!an.expiresAt || an.expiresAt > t)))
        .map(an => Object.assign({}, an, staff ? { reads:Object.values(db.accounts).filter(a => a.annRead.includes(an.id)).length, expired:!!(an.expiresAt && an.expiresAt <= t) } : {}));
      const owners = {}, plays = {}, best = {};
      for (const a of Object.values(db.accounts)) {
        a.library.forEach(id => owners[id] = (owners[id] || 0) + 1);
        Object.entries(a.plays).forEach(([id, p]) => plays[id] = (plays[id] || 0) + p.count);
        Object.entries(a.best).forEach(([id, s]) => (best[id] = best[id] || []).push([a.name, s]));
      }
      Object.values(best).forEach(l => { l.sort((x, y) => y[1] - x[1]); l.splice(10); });
      return {
        perkList:PERKS, me, myRank:w.rank, daily:dailyView(db, w), trTop:w.lvl >= 0.3 ? trStats(db, monthStart()).slice(0, 5).map(x => [x.name, x.total, x.stars]) : [], trMine:trMine(db, w, extra.online || []), teamRoster:Object.fromEntries(Object.values(TR_TYPES).filter(t => t.team).map(t => [t.team, Object.values(db.accounts).filter(a => (a.teams || []).includes(t.team)).map(a => a.name).slice(0, 40)])), trBank:(w.lvl >= 1.5 || (w.acct && (s0 => !!(s0 && sRole(s0, w.acct.name)))(liveSessionOf(db, w.acct.name)))) ? { quiz:TR_QUIZ, situations:TR_SITUATIONS } : null, codeRole:actor && actor.codeRole || null, accounts, isMgmt:mgView, board:boardView(db, w), canStatus:canGiveStatus(w), statuses:STATUSES, mgmtRoles:MGMT, sessRoles:SROLES,
        mgmtNotes:mgView ? (db.mgmtNotes || []) : [], ownerNotes:w.lvl >= 4 ? (db.ownerNotes || []) : [],
        tickets:(db.tickets || []).filter(x => w.lvl >= 0.3 || (w.acct && x.user && key(x.user) === key(w.acct.name))).slice(0, 300)
          .map(x => { const mine = w.acct && x.user && key(x.user) === key(w.acct.name); return Object.assign({}, x, (w.lvl >= 4 && w.acct) || mine ? {} : { email:'', hasEmail:!!x.email }); }),
        ticketCats:TICKET_CATS, isGV:!!(w.acct && key(w.acct.name) === 'gamevault'),
        shop:(() => { const C = shopCfg(db); return { open:C.open, price:C.price, bigExtra:C.bigExtra, notice:C.notice || '', items:SHOP_ITEMS }; })(),
        myOrders:w.acct ? (db.shirtOrders || []).filter(o => key(o.user) === key(w.acct.name)).slice(0, 30) : [],
        shopAdmin:isShopAdmin(w) ? { cfg:Object.assign({}, shopCfg(db)), orders:(db.shirtOrders || []).slice(0, 500) } : null,
        reviews:db.reviews.filter(r => r.status === 'published' || staff || (w.acct && key(r.user) === key(w.acct.name) && r.status === 'pending')),
        reports:staff ? db.reports : [], log:staff ? db.log : [], chat:db.chat.slice(-200), staffChat:w.acct && w.lvl >= 0.3 ? (db.staffChat || []).slice(-150) : [], meetings:meetView(db, w), announcements,
        lockdown:db.lockdown, slowMode:db.slowMode, settings:staff ? db.settings : { links:db.settings.links, aiFilter:db.settings.aiFilter }, approved:staff ? db.approved : 0,
        codeCustom:w.lvl >= 5 ? Object.keys(db.codeOverrides).filter(r => r !== 'owner') : [],
        stats:{ owners, plays, best, members:Object.keys(db.accounts).length, reviews:db.reviews.filter(r => r.status === 'published').length,
                messages:db.chat.filter(m => m.type === 'msg').length, beaten:Object.values(db.accounts).reduce((s, a) => s + Object.values(a.saves).filter(x => x && x.won).length, 0),
                signups:staff ? db.stats.signups : [], chatTimes:staff ? db.chat.filter(m => m.type === 'msg').map(m => m.at) : [] },
        online:extra.online || [], server:!!extra.server, now:t, training:trView(db, w), session:sessView(db, w), sessions:w.lvl >= 0.3 ? Object.values(sessList(db)).filter(x => x.status === 'live' || x.status === 'grading').map(x => ({ id:x.id, type:x.type, host:x.hostName, section:x.section, status:x.status, mode:x.mode, trainees:Object.keys(x.trainees).length, staffN:Object.keys(x.roles || {}).length, taken:Object.values(x.roles || {}), joinOpen:x.joinOpen !== false, rolesOpen:x.rolesOpen !== false, at:x.at })) : [], linkedDiscord:w.acct && w.acct.discordTag || null,
      };
    }

    function run(db, actor, op, args, extra) {
      if (!Object.prototype.hasOwnProperty.call(ops, op)) return E('Unknown action.');
      boardSeats(db); liftExpired(db);
      try { return ops[op](db, actor || {}, args || {}, extra) || { ok:true }; }
      catch (e) { return E('Something went wrong: ' + e.message); }
    }
    /* Built-in accounts: GameVault (Owner) and EthanH2905 (hard-locked Owner). Re-applied on every start.
       First passwords come from the server's secret settings (never from the code). */
    function seed(db, init) {
      init = init || {};
      const ensure = (name, extra, pw) => {
        const k = key(name);
        if (!db.accounts[k]) {
          db.accounts[k] = { name, created:now(), pass:pw ? opt.hashPass(name, pw) : null, rank:'member', warnings:0, violations:0, status:'active', library:[], plays:{}, best:{}, saves:{}, wishlist:[], notifs:[], annRead:[], reviewTimes:[], avatar:null };
          if (pw && extra.tempPass) db.accounts[k].tempPass = true;
        }
        Object.assign(db.accounts[k], extra, { status:'active', mutedUntil:0, warnings:0, violations:0 });
        delete db.accounts[k].banReason;
        return db.accounts[k];
      };
      const gvNew = !db.accounts[key('GameVault')];
      const gv = ensure('GameVault', { rank:'owner', ...(gvNew && init.gamevaultPassword && !init.gamevaultFixed ? { tempPass:true } : {}) }, gvNew ? init.gamevaultPassword : null);
      // GameVault's password can be pinned by the server (GAMEVAULT_PASSWORD): re-applied on every start, never changeable.
      if (init.gamevaultFixed && init.gamevaultPassword) { gv.pass = opt.hashPass(gv.name, init.gamevaultPassword); gv.tempPass = false; gv.fixedPass = true; }
      else delete gv.fixedPass;
      const ethanNew = !db.accounts[key('EthanH2905')];
      const eth = ensure('EthanH2905', { rank:'owner', locked:true, ...(ethanNew && init.ethanPassword && !init.ethanFixed ? { tempPass:true } : {}) }, ethanNew ? init.ethanPassword : null);
      // EthanH2905's password can be pinned the same way (ETHAN_PASSWORD).
      if (init.ethanFixed && init.ethanPassword) { eth.pass = opt.hashPass(eth.name, init.ethanPassword); eth.tempPass = false; eth.fixedPass = true; }
      else delete eth.fixedPass;
      return { ethanCreated:ethanNew, gamevaultCreated:gvNew };
    }
    return { botInfo, meetFeed, meetDiscord:(db, d, op, x) => { liftExpired(db); return meetDiscord(db, d, op, x); }, gameBanOf:(db, name, id) => gameBanOf(db.accounts[key(name || '')], id), run, view, who, ops, newDb, migrate, seed, trCreate, trAct, trSchedule, trStatsText, tick, linkCode, siteNameFor, TR_TYPES, setDuty, verifyStart, verifyFinish };
  }

  const API = { createCore, newDb, migrate, RANKS, RANK_ORDER, PERMS, LOCK_AREAS, DEFAULT_SETTINGS, ANN_KINDS, AV_OPTS, AV_DEFAULT, CMDS, REASON_LABEL, NAME_RE, RESERVED, LINK_RE, profanityScore, maskBad, lvlOf, key, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.GVCore = API;
})(typeof window !== 'undefined' ? window : globalThis);
