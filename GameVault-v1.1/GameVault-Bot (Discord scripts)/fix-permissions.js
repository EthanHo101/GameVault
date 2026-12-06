// GameVault: fix permissions ONLY.
// Changes role permissions and channel permission overwrites to match the GameVault design.
// It does NOT create, delete, rename or move any role, channel or message.
// Run:  cd ~/Downloads/GameVault-Bot && node fix-permissions.js
const fs = require('fs'), path = require('path'), readline = require('readline');
const GUILD = '1578529737532383253';
const API = 'https://discord.com/api/v10';
/* ── permission bits ── */
const P = {
  KICK:1n<<1n, BAN:1n<<2n, ADMIN:1n<<3n, MANAGE_CHANNELS:1n<<4n, MANAGE_GUILD:1n<<5n,
  ADD_REACTIONS:1n<<6n, AUDIT_LOG:1n<<7n, PRIORITY:1n<<8n, VIEW:1n<<10n, SEND:1n<<11n,
  MANAGE_MESSAGES:1n<<13n, EMBED:1n<<14n, ATTACH:1n<<15n, HISTORY:1n<<16n, MENTION_EVERYONE:1n<<17n,
  CONNECT:1n<<20n, SPEAK:1n<<21n, MUTE:1n<<22n, DEAFEN:1n<<23n, MOVE:1n<<24n,
  NICKNAMES:1n<<27n, MANAGE_ROLES:1n<<28n, MANAGE_WEBHOOKS:1n<<29n, MANAGE_EXPRESSIONS:1n<<30n,
  MANAGE_EVENTS:1n<<33n, MANAGE_THREADS:1n<<34n, CREATE_THREADS:1n<<35n, SEND_IN_THREADS:1n<<38n,
  TIMEOUT:1n<<40n,
};
const bits = (...k) => k.reduce((a, x) => a | P[x], 0n).toString();

/* ── roles, top to bottom ──
   lvl = staff level used for channel access (higher = more senior). 0 = not staff. */
const HELPER_P = ['MANAGE_MESSAGES', 'MANAGE_THREADS'];
const TRIAL_P  = [...HELPER_P, 'TIMEOUT', 'AUDIT_LOG'];
const MOD_P    = [...TRIAL_P, 'MOVE', 'MUTE', 'DEAFEN', 'NICKNAMES', 'PRIORITY'];
const HEAD_P   = [...MOD_P, 'KICK', 'MANAGE_EVENTS', 'MENTION_EVERYONE'];
const ADMIN_P  = [...HEAD_P, 'BAN', 'MANAGE_CHANNELS', 'MANAGE_EXPRESSIONS', 'MANAGE_WEBHOOKS'];
const SUPER_P  = [...ADMIN_P, 'MANAGE_GUILD', 'MANAGE_ROLES'];
const ROLES = [
  { key:'owner',      name:'👑 Owner',            color:0xF5B300, hoist:true,  lvl:9, perms:bits('ADMIN') },
  { key:'coowner',    name:'💎 Co-Owner',         color:0x9B59FF, hoist:true,  lvl:8, perms:bits('ADMIN') },
  { key:'superadmin', name:'🔱 Superadmin',       color:0xE53935, hoist:true,  lvl:7, perms:bits(...SUPER_P) },
  { key:'admin',      name:'🛡️ Admin',            color:0xFF8C1A, hoist:true,  lvl:6, perms:bits(...ADMIN_P) },
  { key:'headmod',    name:'🗡️ Head Moderator',   color:0x1E5BD8, hoist:true,  lvl:5, perms:bits(...HEAD_P) },
  { key:'mod',        name:'⚔️ Moderator',        color:0x2F80ED, hoist:true,  lvl:4, perms:bits(...MOD_P) },
  { key:'trialmod',   name:'🔰 Trial Moderator',  color:0x6FA8F5, hoist:true,  lvl:3, perms:bits(...TRIAL_P) },
  { key:'helper',     name:'🤝 Helper',           color:0x56CCF2, hoist:true,  lvl:2, perms:bits(...HELPER_P) },
  { key:'staff',      name:'🛠️ Staff Team',       color:0x34495E, hoist:false, lvl:1, perms:'0' },
  { key:'onduty',     name:'🟢 On Duty',          color:0x2ECC71, hoist:false, perms:'0', mentionable:true },
  { key:'onleave',    name:'🌙 On Leave',         color:0x7F8C8D, hoist:false, perms:'0' },
  /* staff teams: give these on top of a rank */
  { key:'tDev',       name:'💻 Developer',          color:0x00C2FF, hoist:true,  perms:'0' },
  { key:'tSite',      name:'🌐 Site Moderator',     color:0x5DADE2, hoist:false, perms:'0' },
  { key:'tSupport',   name:'🎫 Support Team',       color:0x48C9B0, hoist:false, perms:'0', mentionable:true },
  { key:'tAppeals',   name:'⚖️ Appeals Team',       color:0x85929E, hoist:false, perms:'0' },
  { key:'tEvents',    name:'🎪 Events Team',        color:0xF06292, hoist:false, perms:bits('MANAGE_EVENTS', 'MENTION_EVERYONE') },
  { key:'tMedia',     name:'🎬 Media Team',         color:0xAF7AC5, hoist:false, perms:'0' },
  { key:'tDesign',    name:'🎨 Design Team',        color:0xE59866, hoist:false, perms:bits('MANAGE_EXPRESSIONS') },
  { key:'tBots',      name:'🤖 Bot Manager',        color:0x7FB3D5, hoist:false, perms:bits('MANAGE_WEBHOOKS') },
  { key:'tRecruit',   name:'📥 Recruiter',          color:0x73C6B6, hoist:false, perms:'0' },
  { key:'tMentor',    name:'🎓 Staff Mentor',       color:0x76D7C4, hoist:false, perms:'0' },
  { key:'formerStaff',name:'🎖️ Former Staff',       color:0x99A3A4, hoist:false, perms:'0' },
  /* special */
  { key:'host',       name:'🎉 Event Host',       color:0xFF5CA8, hoist:true,  perms:bits('MANAGE_EVENTS', 'MENTION_EVERYONE') },
  { key:'partner',    name:'🤝 Partner',          color:0x5865F2, hoist:true,  perms:'0' },
  { key:'tester',     name:'🧪 Beta Tester',      color:0x00BFA5, hoist:false, perms:'0' },
  { key:'creator',    name:'🎥 Content Creator',  color:0x1ABC9C, hoist:true,  perms:'0' },
  { key:'artist',     name:'🖌️ Artist',           color:0xEC7063, hoist:false, perms:'0' },
  { key:'booster',    name:'💖 Server Booster',   color:0xF47FFF, hoist:true,  perms:'0' },
  { key:'supporter',  name:'💜 Supporter',        color:0xA569BD, hoist:false, perms:'0' },
  { key:'vip',        name:'⭐ VIP',              color:0xFFD400, hoist:true,  perms:'0' },
  /* achievements */
  { key:'champion',   name:'🏆 Tournament Champion', color:0xE5A00D, hoist:false, perms:'0' },
  { key:'speedrun',   name:'⏱️ Speedrunner',      color:0xF5B041, hoist:false, perms:'0' },
  { key:'bossSlayer', name:'🐉 Boss Slayer',      color:0xCB4335, hoist:false, perms:'0' },
  { key:'giveawayW',  name:'🎁 Giveaway Winner',  color:0xF8C471, hoist:false, perms:'0' },
  { key:'bugHunter',  name:'🐛 Bug Hunter',       color:0x58D68D, hoist:false, perms:'0' },
  /* levels */
  { key:'lv100',      name:'💠 Level 100',        color:0x00E5FF, hoist:false, perms:'0' },
  { key:'lv50',       name:'🔷 Level 50',         color:0x3498DB, hoist:false, perms:'0' },
  { key:'legend',     name:'🏅 Legend (Lv 30)',   color:0xC9A227, hoist:false, perms:'0' },
  { key:'veteran',    name:'🌟 Veteran (Lv 15)',  color:0xB7950B, hoist:false, perms:'0' },
  { key:'lv10',       name:'🔹 Level 10',         color:0x85C1E9, hoist:false, perms:'0' },
  { key:'active',     name:'🔥 Active Player (Lv 5)', color:0x7CE07C, hoist:false, perms:'0' },
  { key:'member',     name:'🎮 Member',           color:0x2ECC71, hoist:false, perms:'0' },
  { key:'newbie',     name:'🆕 Newcomer',         color:0xABEBC6, hoist:false, perms:'0' },
  /* restrictions + bots */
  { key:'muted',      name:'🔇 Muted',            color:0x4A4F57, hoist:false, perms:'0' },
  { key:'noMedia',    name:'🚫 No Media',         color:0x566573, hoist:false, perms:'0' },
  { key:'noVoice',    name:'🔕 No Voice',         color:0x566573, hoist:false, perms:'0' },
  { key:'bots',       name:'🤖 Bots',             color:0x95A5A6, hoist:false, perms:'0' },
  /* self-roles: game type */
  { key:'gAdv',       name:'⚔️ Adventurer',       color:0, hoist:false, perms:'0' },
  { key:'gRace',      name:'🏎️ Racer',            color:0, hoist:false, perms:'0' },
  { key:'gPuzzle',    name:'🧩 Puzzler',          color:0, hoist:false, perms:'0' },
  { key:'gShoot',     name:'🎯 Shooter',          color:0, hoist:false, perms:'0' },
  { key:'gBuild',     name:'🏗️ Builder',          color:0, hoist:false, perms:'0' },
  /* self-roles: platform */
  { key:'pPC',        name:'💻 PC',               color:0, hoist:false, perms:'0' },
  { key:'pMac',       name:'🍎 Mac',              color:0, hoist:false, perms:'0' },
  { key:'pMobile',    name:'📱 Mobile',           color:0, hoist:false, perms:'0' },
  { key:'pConsole',   name:'🎮 Console',          color:0, hoist:false, perms:'0' },
  /* self-roles: region */
  { key:'rNA',        name:'🌎 North America',    color:0, hoist:false, perms:'0' },
  { key:'rEU',        name:'🌍 Europe',           color:0, hoist:false, perms:'0' },
  { key:'rAsia',      name:'🌏 Asia / Oceania',   color:0, hoist:false, perms:'0' },
  /* ping roles */
  { key:'pingAnn',    name:'📢 Announcement Ping', color:0, hoist:false, perms:'0', mentionable:true },
  { key:'pingEvent',  name:'🎊 Event Ping',        color:0, hoist:false, perms:'0', mentionable:true },
  { key:'pingNight',  name:'🕹️ Game Night Ping',   color:0, hoist:false, perms:'0', mentionable:true },
  { key:'pingUpd',    name:'🛠️ Update Ping',       color:0, hoist:false, perms:'0', mentionable:true },
  { key:'pingGive',   name:'🎁 Giveaway Ping',     color:0, hoist:false, perms:'0', mentionable:true },
  { key:'pingLFG',    name:'🤝 Looking to Play',   color:0, hoist:false, perms:'0', mentionable:true },
];
const atLeast = lvl => ROLES.filter(r => r.lvl >= lvl).map(r => r.key);

/* ── categories and channels ──
   access: 'public' | 'readonly' (Mod+ post) | {min:lvl} hidden below that staff level | {min:lvl, post:lvl} visible from min, post from post
   ch: [type, name, topic?, slowmode?]   t = text, v = voice */
const LAYOUT = [
  { name:'📌 START HERE', access:'readonly', ch:[
    ['t', '👋・welcome',       'Start here: what GameVault is and how to join.'],
    ['t', '📜・rules',         'Server rules. Read before chatting.'],
    ['t', '📢・announcements', 'Official GameVault news from staff.'],
    ['t', '🛠️・updates',       'Changelog: new games, worlds and fixes.'],
    ['t', 'ℹ️・server-info',   'Roles, ranks and how the server works.'],
    ['t', '👥・meet-the-staff', 'Who the staff are and how to reach them.'],
    ['t', '🎭・get-roles',     'Pick your ping roles here.'],
  ]},
  { name:'💬 COMMUNITY', access:'public', ch:[
    ['t', '💬・general',       'Chat about anything.', 5],
    ['t', '🙋・introductions', 'Say hi and tell us your GameVault name.'],
    ['t', '😂・memes',         'Memes and funny clips.', 5],
    ['t', '📸・media',         'Pictures, videos and art.'],
    ['t', '🗳️・polls',         'Community polls.'],
    ['t', '🔢・counting',      'Count up one number at a time. No double posts.'],
    ['t', '🤖・bot-commands',  'Use bot commands here.'],
  ]},
  { name:'🎮 GAMEVAULT', access:'public', ch:[
    ['t', '🤝・play-together',   'Find people to play with. Post your world and when.'],
    ['t', '🏆・high-scores',     'Show off your best scores.'],
    ['t', '⏱️・speedruns',       'Fastest clears and boss runs.'],
    ['t', '🖼️・screenshots',     'Screenshots from your worlds.'],
    ['t', '🧍・avatar-showcase', 'Show your custom avatar.'],
    ['t', '💡・game-ideas',      'Ideas for new games, worlds and items.'],
    ['t', '📘・tips-and-tricks', 'Guides, tips and secrets.'],
  ]},
  { name:'🎉 EVENTS', access:'public', ch:[
    ['t', '📅・events',      'Upcoming events.'],
    ['t', '🕹️・game-night',  'Game night chat and sign-ups.'],
    ['t', '⚔️・tournaments', 'Tournament brackets and results.'],
    ['t', '🎁・giveaways',   'Giveaways.'],
    ['t', '🥇・winners',     'Event and giveaway winners.'],
  ]},
  { name:'🆘 SUPPORT', access:'public', ch:[
    ['t', '❓・help',          'Ask for help with GameVault or the server. Helpers answer here.'],
    ['t', '🐛・bug-reports',   'Found a bug? Say what happened, which game, and your device.'],
    ['t', '🎫・open-a-ticket',  'Open a private ticket with staff (Tickety): reports, appeals, help.', 0, 'info'],
    ['t', '🚩・report-a-player', 'How to report a player. Reports are made through a ticket.', 0, 'info'],
    ['t', '💭・suggestions',   'Suggestions for the site or server.'],
    ['t', '⚖️・appeals',       'How to appeal a warning, mute or ban. Appeals are made through a ticket.', 0, 'info'],
    ['t', '📝・staff-applications', 'Want to join the staff team? Apply here with Appy.', 0, 'info'],
  ]},
  { name:'🔊 VOICE', access:'public', ch:[
    ['v', '🛋️ Lounge'], ['v', '🎮 Gaming 1'], ['v', '🎮 Gaming 2'], ['v', '🎮 Gaming 3'],
    ['v', '🎤 Game Night Stage'], ['v', '🎵 Music'], ['v', '💤 AFK'],
  ]},
  /* ──────────── STAFF AREAS ──────────── */
  { name:'🛠️ STAFF HQ', access:{ min:1 }, ch:[
    ['t', '📣・staff-announcements', 'Important notices for the whole staff team. Head Moderator+ post here.', 0, { min:1, post:5 }],
    ['t', '📖・staff-handbook',      'How we run GameVault. Read it all before your first shift.', 0, { min:1, post:6 }],
    ['t', '⚖️・punishment-guide',    'Which action fits which rule break. Follow it so we stay fair.', 0, { min:1, post:6 }],
    ['t', '💼・staff-chat',          'General staff talk.'],
    ['t', '🧰・staff-commands',      'Run bot / moderation commands here, not in public.'],
    ['t', '🙋・help-queue',          'Questions from #help that need a staff answer. Claim with ✋.'],
    ['t', '🟢・on-duty',             'Say when you start and end a shift. Grab the 🟢 On Duty role.'],
    ['t', '🌙・leave-of-absence',    'Going away? Post using the pinned template.'],
    ['t', '💡・staff-ideas',         'Ideas to improve the server or the site.'],
    ['v', '🛠️ Staff Lounge'], ['v', '📋 Staff Meeting'],
  ]},
  { name:'⚖️ MODERATION', access:{ min:3 }, ch:[
    ['t', '🚨・reports',         'Player reports to handle. React 👀 when you take one, ✅ when done.'],
    ['t', '📝・mod-log',         'Every warn, timeout, kick and ban, using the pinned format.'],
    ['t', '⚠️・warnings-log',    'Warnings only, so repeat offenders are easy to spot.'],
    ['t', '🔨・ban-log',         'Bans and unbans, with reason and evidence link.'],
    ['t', '🤖・automod-log',     'Discord AutoMod and Dyno automod alerts land here.'],
    ['t', '🗂️・evidence',        'Screenshots and proof. One message per case, with the case number.'],
    ['t', '⚖️・appeals-review',  'Discuss appeals. Never the staff member who punished decides alone.'],
    ['t', '🧑‍🏫・trial-training', 'Training and questions for Trial Moderators.'],
    ['v', '🎙️ Interview Room 1'], ['v', '🎙️ Interview Room 2'],
  ]},
  { name:'👔 MANAGEMENT', access:{ min:5 }, ch:[
    ['t', '👔・management-chat',   'Head Moderator and above.'],
    ['t', '📥・applications-review', 'Review staff applications. Vote ✅ / ❌ and give reasons.'],
    ['t', '📈・promotions',        'Promotion and demotion decisions with reasons.'],
    ['t', '📊・staff-activity',    'Weekly activity check-ins for each staff member.'],
    ['t', '🗓️・meeting-notes',     'Agenda and notes from staff meetings.'],
    ['v', '👔 Management Room'],
  ]},
  { name:'🔒 ADMIN', access:{ min:6 }, ch:[
    ['t', '🗝️・admin-chat',  'Admins and above.'],
    ['t', '📊・server-logs', 'Server and bot logs.'],
    ['t', '⚙️・bot-config',  'Bot settings and testing.'],
    ['t', '🌐・site-admin',  'GameVault website: Render, GitHub, database and access issues.'],
    ['v', '🔒 Admin Voice'],
  ]},
  { name:'👑 OWNERS', access:{ min:8 }, ch:[
    ['t', '👑・owner-chat', 'Owner and Co-Owner only.'],
    ['v', '👑 Owner Voice'],
  ]},
];

/* ── helpers ── */
let token = process.env.DISCORD_TOKEN;
if (!token) { try { const m = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').match(/DISCORD_TOKEN=(.+)/); if (m) token = m[1].trim(); } catch (_) {} }
if (!token) { console.log('❌ No token found. Put this file in the GameVault-Bot folder (next to .env).'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, route, body) {
  for (;;) {
    const res = await fetch(API + route, { method, headers:{ Authorization:'Bot ' + token, 'Content-Type':'application/json', 'X-Audit-Log-Reason':'GameVault permission fix' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) { const j = await res.json().catch(() => ({})); await sleep(Math.ceil((j.retry_after || 1) * 1000) + 250); continue; }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${res.status} ${data && data.message || ''}`);
    return data;
  }
}
const ask = q => new Promise(r => { const rl = readline.createInterface({ input:process.stdin, output:process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });
// "🏅 Legend (Lv 30)" → "legend",  "👥・meet-the-staff" → "meetthestaff"
const norm = s => s.replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

(async () => {
  console.log('\n🔧 GameVault permission fix (roles + channels only)\n');
  const me = await api('GET', '/users/@me');
  const [roles, channels, member] = await Promise.all([
    api('GET', `/guilds/${GUILD}/roles`), api('GET', `/guilds/${GUILD}/channels`), api('GET', `/guilds/${GUILD}/members/${me.id}`),
  ]);
  const myRoles = roles.filter(r => member.roles.includes(r.id));
  const myTop = Math.max(0, ...myRoles.map(r => r.position));
  const iAmAdmin = myRoles.some(r => (BigInt(r.permissions) & P.ADMIN) !== 0n);

  /* match roles by name */
  const R = {}, missingRoles = [];
  for (const def of ROLES) {
    const hit = roles.find(r => !r.managed && norm(r.name) === norm(def.name));
    if (hit) R[def.key] = hit; else missingRoles.push(def.name);
  }
  // other bots' own roles (Dyno, Tickety, Appy…) so they can still see and post in log/panel channels
  const botRoles = roles.filter(r => r.managed && r.tags && r.tags.bot_id).map(r => r.id);
  if (R.bots) botRoles.push(R.bots.id);

  /* match channels by name */
  const cats = channels.filter(c => c.type === 4), chans = channels.filter(c => c.type !== 4);
  const plan = [], missingCh = [];
  const EVERY = GUILD, id = k => R[k] && R[k].id;
  const ow = (rid, allow, deny = '0') => ({ id:rid, type:0, allow, deny });
  const botOw = () => botRoles.map(b => ow(b, bits('VIEW', 'SEND', 'HISTORY', 'EMBED', 'ATTACH', 'ADD_REACTIONS', 'CONNECT')));
  const MODS = atLeast(4);
  function overwrites(access) {
    let list;
    if (access === 'public') list = [
      id('muted') && ow(id('muted'), '0', bits('SEND', 'ADD_REACTIONS', 'SPEAK', 'CREATE_THREADS', 'SEND_IN_THREADS')),
      id('noMedia') && ow(id('noMedia'), '0', bits('ATTACH', 'EMBED')),
      id('noVoice') && ow(id('noVoice'), '0', bits('CONNECT', 'SPEAK')),
    ];
    else if (access === 'readonly' || access === 'info') list = [
      ow(EVERY, bits('VIEW', 'HISTORY'), bits('SEND', 'CREATE_THREADS')),
      ...MODS.map(k => id(k) && ow(id(k), bits('VIEW', 'SEND', 'ADD_REACTIONS'))),
    ];
    else {
      const see = atLeast(access.min), post = access.post ? atLeast(access.post) : see;
      list = [ow(EVERY, '0', bits('VIEW')), ...see.map(k => id(k) && ow(id(k),
        post.includes(k) ? bits('VIEW', 'SEND', 'HISTORY', 'CONNECT', 'SPEAK', 'ATTACH', 'EMBED', 'ADD_REACTIONS') : bits('VIEW', 'HISTORY', 'ADD_REACTIONS', 'CONNECT'),
        post.includes(k) ? '0' : bits('SEND', 'CREATE_THREADS')))];
    }
    return [...list.filter(Boolean), ...(access === 'public' ? [] : botOw())];
  }
  for (const cat of LAYOUT) {
    const catOw = overwrites(cat.access);
    const c = cats.find(x => norm(x.name) === norm(cat.name));
    if (c) plan.push({ ch:c, ow:catOw, label:'📁 ' + c.name }); else missingCh.push('📁 ' + cat.name);
    for (const [t, name, , , access] of cat.ch) {
      const x = chans.find(y => norm(y.name) === norm(name) && (t === 'v' ? y.type === 2 || y.type === 13 : y.type !== 2 && y.type !== 13));
      if (x) plan.push({ ch:x, ow:access ? overwrites(access) : catOw, label:(t === 'v' ? '   🔊 ' : '   # ') + x.name });
      else missingCh.push((t === 'v' ? '🔊 ' : '# ') + name);
    }
  }

  console.log(`Found ${Object.keys(R).length}/${ROLES.length} roles and ${plan.length} channels/categories to fix.`);
  if (missingRoles.length) console.log(`Not found (skipped): ${missingRoles.join(', ')}`);
  if (missingCh.length) console.log(`Channels not found (skipped): ${missingCh.join(', ')}`);
  if (!iAmAdmin) console.log('\n⚠️  This bot does not have Administrator. Some changes may fail.\n   Fix: Server Settings → Roles → the GameVault Assistant role → turn on Administrator, and drag it near the top.');
  console.log('\nNothing will be created, deleted or renamed. Only permissions change.');
  if ((await ask('Type yes to continue: ')).toLowerCase() !== 'yes') { console.log('Cancelled. Nothing changed.'); return; }

  let ok = 0, fail = 0;
  console.log('\n1/2 Role permissions…');
  for (const def of ROLES) {
    const r = R[def.key]; if (!r) continue;
    if (r.position >= myTop) { console.log(`  ⏭️  ${r.name} (above the bot's role, skipped)`); fail++; continue; }
    if (r.permissions === def.perms) { ok++; continue; }
    try { await api('PATCH', `/guilds/${GUILD}/roles/${r.id}`, { permissions:def.perms }); console.log('  ✅ ' + r.name); ok++; }
    catch (e) { console.log(`  ⚠️  ${r.name}: ${e.message}`); fail++; }
  }
  console.log('2/2 Channel permissions…');
  for (const p of plan) {
    try { await api('PATCH', `/channels/${p.ch.id}`, { permission_overwrites:p.ow }); console.log('  ✅ ' + p.label); ok++; }
    catch (e) { console.log(`  ⚠️  ${p.label}: ${e.message}`); fail++; }
  }
  console.log(`\n🎉 Done. ${ok} fixed, ${fail} skipped.` + (fail ? ' Send the ⚠️ lines to Claude if you want them fixed.' : ''));
})().catch(e => { console.log('\n❌ ' + e.message + '\nSend this to Claude.'); process.exit(1); });
