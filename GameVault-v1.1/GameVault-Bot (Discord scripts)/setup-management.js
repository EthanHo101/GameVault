// GameVault: set up the MANAGEMENT roles and the management channels' permissions.
//  1. Creates any management role that's missing (it never deletes or renames anything).
//  2. Gives every management role the right permissions and puts them in the right place
//     (between 🛡️ Admin and 🗡️ Head Moderator).
//  3. Sets the permissions on the 👔 MANAGEMENT category and its channels
//     (and creates a missing management channel if one isn't there).
//  4. Lets the management roles into 🛠️ STAFF HQ and ⚖️ MODERATION (adds them, keeps everything else).
// Run:  cd ~/Downloads/GameVault-Bot && node setup-management.js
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
  TIMEOUT:1n<<40n, CREATE_EVENTS:1n<<44n,
};
const bits = (...k) => k.reduce((a, x) => a | P[x], 0n).toString();

/* ── the management roles (top to bottom, all placed just under 🛡️ Admin) ── */
const MOD_BASE = ['MANAGE_MESSAGES', 'MANAGE_THREADS', 'TIMEOUT', 'AUDIT_LOG', 'MOVE', 'MUTE', 'DEAFEN', 'NICKNAMES', 'PRIORITY'];
const MGMT = [
  { key:'hos', name:'🧭 Head of Staff',     color:0xC0392B, hoist:true,  mentionable:false,
    why:'Runs the whole staff team: promotions, demotions, discipline.',
    perms:bits(...MOD_BASE, 'KICK', 'BAN', 'MANAGE_ROLES', 'MANAGE_EVENTS', 'CREATE_EVENTS', 'MENTION_EVERYONE') },
  { key:'sm',  name:'📋 Staff Manager',     color:0x8E44AD, hoist:true,  mentionable:false,
    why:'Handles applications, training, activity checks and gives staff roles.',
    perms:bits('MANAGE_MESSAGES', 'MANAGE_THREADS', 'AUDIT_LOG', 'NICKNAMES', 'MANAGE_ROLES', 'TIMEOUT', 'MOVE') },
  { key:'cm',  name:'🌐 Community Manager', color:0x16A085, hoist:true,  mentionable:true,
    why:'Runs events, announcements, giveaways and community feedback.',
    perms:bits('MANAGE_MESSAGES', 'MANAGE_THREADS', 'MANAGE_EVENTS', 'CREATE_EVENTS', 'MENTION_EVERYONE', 'MANAGE_EXPRESSIONS', 'TIMEOUT') },
  { key:'mt',  name:'👔 Management Team',   color:0x2C3E50, hoist:false, mentionable:true,
    why:'Give this to everyone in management: it unlocks the 👔 MANAGEMENT channels.',
    perms:'0' },
];

/* existing ranks (matched by name) */
const RANKS = [
  { key:'owner', name:'👑 Owner', lvl:9 }, { key:'coowner', name:'💎 Co-Owner', lvl:8 }, { key:'superadmin', name:'🔱 Superadmin', lvl:7 },
  { key:'admin', name:'🛡️ Admin', lvl:6 }, { key:'headmod', name:'🗡️ Head Moderator', lvl:5 }, { key:'mod', name:'⚔️ Moderator', lvl:4 },
  { key:'trialmod', name:'🔰 Trial Moderator', lvl:3 }, { key:'helper', name:'🤝 Helper', lvl:2 }, { key:'staff', name:'🛠️ Staff Team', lvl:1 },
  { key:'recruiter', name:'📥 Recruiter' }, { key:'mentor', name:'🎓 Staff Mentor' }, { key:'bots', name:'🤖 Bots' },
];

/* ── the 👔 MANAGEMENT channels ──
   who: 'all'  = every management role + Head Moderator and up can read and post
        'lead' = everyone in management can read; only Head of Staff, Staff Manager and Admin+ can post
   extra: other roles that can read + post there */
const CHANNELS = [
  ['t', '👔・management-chat',     'Management and Head Moderator+: plans, problems, decisions.', 'all'],
  ['t', '📥・applications-review', 'Review staff applications. Vote ✅ / ❌ and give reasons.',     'all',  ['recruiter']],
  ['t', '📈・promotions',          'Promotion and demotion decisions with reasons. Head of Staff / Staff Manager / Admin+ post.', 'lead'],
  ['t', '📊・staff-activity',      'Weekly activity check-ins for each staff member.',            'all',  ['mentor']],
  ['t', '🗓️・meeting-notes',       'Agenda and notes from staff meetings.',                       'lead'],
  ['t', '🎉・events-planning',     'Plan events, giveaways and announcements before they go out.', 'all'],
  ['v', '👔 Management Room'],
];
const CAT_NAME = '👔 MANAGEMENT';

/* ── helpers ── */
let token = process.env.DISCORD_TOKEN;
if (!token) { try { const m = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').match(/DISCORD_TOKEN=(.+)/); if (m) token = m[1].trim(); } catch (_) {} }
if (!token) { console.log('❌ No token found. Put this file in the GameVault-Bot folder (next to .env).'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, route, body) {
  for (;;) {
    const res = await fetch(API + route, { method, headers:{ Authorization:'Bot ' + token, 'Content-Type':'application/json', 'X-Audit-Log-Reason':'GameVault management setup' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) { const j = await res.json().catch(() => ({})); await sleep(Math.ceil((j.retry_after || 1) * 1000) + 250); continue; }
    const data = res.status === 204 ? {} : await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${res.status} ${data && data.message || ''}`);
    return data;
  }
}
const ask = q => new Promise(r => { const rl = readline.createInterface({ input:process.stdin, output:process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });
const norm = s => String(s).replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ow = (id, allow, deny = '0') => ({ id, type:0, allow, deny });

(async () => {
  console.log('\n👔 GameVault management setup\n');
  const me = await api('GET', '/users/@me');
  let [roles, channels, member] = await Promise.all([
    api('GET', `/guilds/${GUILD}/roles`), api('GET', `/guilds/${GUILD}/channels`), api('GET', `/guilds/${GUILD}/members/${me.id}`),
  ]);
  const myRoles = roles.filter(r => member.roles.includes(r.id));
  const myTop = Math.max(0, ...myRoles.map(r => r.position));
  const iAmAdmin = myRoles.some(r => (BigInt(r.permissions) & P.ADMIN) !== 0n);
  const find = name => roles.find(r => !r.managed && norm(r.name) === norm(name));

  const toCreate = MGMT.filter(d => !find(d.name));
  const cat0 = channels.find(c => c.type === 4 && norm(c.name) === norm(CAT_NAME));
  const chToCreate = CHANNELS.filter(([t, name]) => !(cat0 && channels.some(c => c.parent_id === cat0.id && norm(c.name) === norm(name))));

  console.log('Management roles:');
  for (const d of MGMT) console.log(`  ${find(d.name) ? '✔︎ exists ' : '➕ create '} ${d.name}  ·  ${d.why}`);
  console.log(`\n${CAT_NAME}: ${cat0 ? 'found' : 'will be created'}${chToCreate.length ? ` · will create: ${chToCreate.map(c => c[1]).join(', ')}` : ''}`);
  if (!iAmAdmin) console.log('\n⚠️  The bot does not have Administrator, so some steps may fail.\n   Fix: Server Settings → Roles → GameVault Assistant → turn on Administrator and drag it near the top.');
  console.log('\nNothing gets deleted or renamed.');
  if ((await ask('Type yes to continue: ')).toLowerCase() !== 'yes') { console.log('Cancelled. Nothing changed.'); return; }

  let ok = 0, fail = 0;
  const step = async (label, fn) => { try { await fn(); console.log('  ✅ ' + label); ok++; } catch (e) { console.log(`  ⚠️  ${label}: ${e.message}`); fail++; } };

  /* 1. create + update roles */
  console.log('\n1/4 Roles…');
  for (const d of MGMT) {
    const hit = find(d.name), body = { name:d.name, permissions:d.perms, color:d.color, hoist:d.hoist, mentionable:d.mentionable };
    if (!hit) await step('created ' + d.name, async () => { roles.push(await api('POST', `/guilds/${GUILD}/roles`, body)); });
    else if (hit.position >= myTop) { console.log(`  ⏭️  ${d.name} is above the bot's role, skipped`); fail++; }
    else await step('updated ' + d.name, () => api('PATCH', `/guilds/${GUILD}/roles/${hit.id}`, { permissions:d.perms, color:d.color, hoist:d.hoist, mentionable:d.mentionable }));
  }
  roles = await api('GET', `/guilds/${GUILD}/roles`);

  /* 2. order: right under 🛡️ Admin, above 🗡️ Head Moderator */
  console.log('2/4 Role order…');
  const R = {}; for (const d of [...MGMT, ...RANKS]) { const h = find(d.name); if (h) R[d.key] = h; }
  const anchor = R.headmod;
  if (!anchor) console.log('  ⏭️  🗡️ Head Moderator not found, order left as is');
  else {
    const mg = MGMT.map(d => R[d.key]).filter(Boolean);
    const sorted = roles.filter(r => r.id !== GUILD).sort((a, b) => b.position - a.position).filter(r => !mg.includes(r));
    const i = sorted.indexOf(anchor); sorted.splice(i, 0, ...mg);
    const n = sorted.length, moves = [];
    sorted.forEach((r, k) => { const pos = n - k; if (r.position !== pos && pos < myTop && r.position < myTop) moves.push({ id:r.id, position:pos }); });
    if (mg.some(r => r.position >= myTop) || (anchor.position + mg.length) >= myTop) console.log('  ⚠️  The bot\'s role is too low to place them under Admin. Drag "GameVault Assistant" near the top, then run this again.');
    if (moves.length) await step(`placed ${mg.length} management roles between Admin and Head Moderator`, () => api('PATCH', `/guilds/${GUILD}/roles`, moves));
    else { console.log('  ✔︎ already in place'); }
  }
  roles = await api('GET', `/guilds/${GUILD}/roles`);
  for (const d of [...MGMT, ...RANKS]) { const h = find(d.name); if (h) R[d.key] = h; }

  /* who's who */
  const id = k => R[k] && R[k].id;
  const ranksFrom = lvl => RANKS.filter(r => r.lvl >= lvl).map(r => id(r.key)).filter(Boolean);
  const mgmtAll = ['hos', 'sm', 'cm', 'mt'].map(id).filter(Boolean);
  const leads = [id('hos'), id('sm')].filter(Boolean);
  const botRoles = [...roles.filter(r => r.managed && r.tags && r.tags.bot_id).map(r => r.id), id('bots')].filter(Boolean);
  const FULL = bits('VIEW', 'SEND', 'HISTORY', 'CONNECT', 'SPEAK', 'ATTACH', 'EMBED', 'ADD_REACTIONS', 'CREATE_THREADS', 'SEND_IN_THREADS');
  const READ = bits('VIEW', 'HISTORY', 'ADD_REACTIONS', 'CONNECT', 'SPEAK');
  const NOPOST = bits('SEND', 'CREATE_THREADS');
  const MANAGE = bits('MANAGE_MESSAGES', 'MANAGE_THREADS');
  function mgmtOverwrites(who = 'all', extra = []) {
    const list = [ow(GUILD, '0', bits('VIEW', 'CONNECT'))];
    const posters = who === 'lead' ? [...leads, ...ranksFrom(6)] : [...mgmtAll, ...ranksFrom(5)];
    const readers = [...mgmtAll, ...ranksFrom(5)];
    for (const r of new Set([...readers, ...posters])) {
      const lead = leads.includes(r) || ranksFrom(6).includes(r);
      if (posters.includes(r)) list.push(ow(r, (BigInt(FULL) | (lead ? BigInt(MANAGE) : 0n)).toString()));
      else list.push(ow(r, READ, NOPOST));
    }
    for (const k of extra) if (id(k)) list.push(ow(id(k), FULL));
    for (const b of botRoles) list.push(ow(b, bits('VIEW', 'SEND', 'HISTORY', 'EMBED', 'ATTACH', 'ADD_REACTIONS', 'CONNECT')));
    return list;
  }

  /* 3. management category + channels */
  console.log('3/4 👔 MANAGEMENT channels…');
  channels = await api('GET', `/guilds/${GUILD}/channels`);
  let cat = channels.find(c => c.type === 4 && norm(c.name) === norm(CAT_NAME));
  if (!cat) await step('created ' + CAT_NAME, async () => { cat = await api('POST', `/guilds/${GUILD}/channels`, { name:CAT_NAME, type:4, permission_overwrites:mgmtOverwrites('all') }); });
  else await step('📁 ' + cat.name, () => api('PATCH', `/channels/${cat.id}`, { permission_overwrites:mgmtOverwrites('all') }));
  if (cat) for (const [t, name, topic, who, extra] of CHANNELS) {
    const type = t === 'v' ? 2 : 0, o = mgmtOverwrites(who || 'all', extra || []);
    const x = channels.find(c => norm(c.name) === norm(name) && (type === 2 ? c.type === 2 || c.type === 13 : c.type !== 2 && c.type !== 13 && c.type !== 4));
    if (!x) await step('created ' + name, () => api('POST', `/guilds/${GUILD}/channels`, { name, type, parent_id:cat.id, topic:type === 0 ? topic : undefined, permission_overwrites:o }));
    else await step((t === 'v' ? '   🔊 ' : '   # ') + x.name, () => api('PATCH', `/channels/${x.id}`, { permission_overwrites:o, ...(x.parent_id !== cat.id ? { parent_id:cat.id } : {}) }));
  }

  /* 4. let management into STAFF HQ + MODERATION (only adds their own overwrites) */
  console.log('4/4 Staff HQ + Moderation access for management…');
  channels = await api('GET', `/guilds/${GUILD}/channels`);
  for (const area of ['🛠️ STAFF HQ', '⚖️ MODERATION']) {
    const c = channels.find(x => x.type === 4 && norm(x.name) === norm(area));
    if (!c) { console.log(`  ⏭️  ${area} not found`); continue; }
    for (const ch of [c, ...channels.filter(x => x.parent_id === c.id)]) {
      const keep = (ch.permission_overwrites || []).filter(o => !mgmtAll.includes(o.id));
      // copy what Head Moderators get in that channel, so management can read/post the same
      const hm = (ch.permission_overwrites || []).find(o => o.id === id('headmod'));
      const add = mgmtAll.map(r => ow(r, hm ? hm.allow : FULL, hm ? hm.deny : '0'));
      await step((ch.type === 4 ? '📁 ' : ch.type === 2 ? '   🔊 ' : '   # ') + ch.name, () => api('PATCH', `/channels/${ch.id}`, { permission_overwrites:[...keep, ...add] }));
    }
  }

  console.log(`\n🎉 Done. ${ok} done, ${fail} skipped.` + (fail ? ' Send the ⚠️ lines to Claude if you want them fixed.' : ''));
  console.log('\nNext: give people their role in Server Settings → Members:');
  for (const d of MGMT) console.log(`  ${d.name}: ${d.why}`);
})().catch(e => { console.log('\n❌ ' + e.message + '\nSend this to Claude.'); process.exit(1); });
