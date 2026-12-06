// GameVault: give @ethanh2905 every "good" role on the server,
// except 🔰 Trial Moderator and 🤝 Helper.
// Skips bad/utility roles (Muted, No Media, No Voice, Bots, On Leave, Former Staff, Newcomer),
// fake booster, bot-managed roles, and the pick-your-own roles (games, platform, region, pings).
// It only ADDS roles. It never removes anything.
// Run:  cd ~/Downloads/GameVault-Bot && node give-ethan-roles.js
const fs = require('fs'), path = require('path'), readline = require('readline');
const GUILD = '1578529737532383253';
const API = 'https://discord.com/api/v10';
const USERNAME = 'ethanh2905';

const norm = s => String(s).replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
// roles NOT to give (matched by name, ignoring emojis)
const SKIP = [
  // asked to leave out
  '🔰 Trial Moderator', '🤝 Helper',
  // bad / utility
  '🔇 Muted', '🚫 No Media', '🔕 No Voice', '🤖 Bots', '🌙 On Leave', '🎖️ Former Staff', '🆕 Newcomer', '💖 Server Booster',
  // pick-your-own roles
  '⚔️ Adventurer', '🏎️ Racer', '🧩 Puzzler', '🎯 Shooter', '🏗️ Builder',
  '💻 PC', '🍎 Mac', '📱 Mobile', '🎮 Console',
  '🌎 North America', '🌍 Europe', '🌏 Asia / Oceania',
  '📢 Announcement Ping', '🎊 Event Ping', '🕹️ Game Night Ping', '🛠️ Update Ping', '🎁 Giveaway Ping', '🤝 Looking to Play',
].map(norm);

/* ── helpers ── */
let token = process.env.DISCORD_TOKEN;
if (!token) { try { const m = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').match(/DISCORD_TOKEN=(.+)/); if (m) token = m[1].trim(); } catch (_) {} }
if (!token) { console.log('❌ No token found. Put this file in the GameVault-Bot folder (next to .env).'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, route, body) {
  for (;;) {
    const res = await fetch(API + route, { method, headers:{ Authorization:'Bot ' + token, 'Content-Type':'application/json', 'X-Audit-Log-Reason':'GameVault: roles for ethanh2905' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) { const j = await res.json().catch(() => ({})); await sleep(Math.ceil((j.retry_after || 1) * 1000) + 250); continue; }
    const data = res.status === 204 ? {} : await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${res.status} ${data && data.message || ''}`);
    return data;
  }
}
const ask = q => new Promise(r => { const rl = readline.createInterface({ input:process.stdin, output:process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });

(async () => {
  console.log(`\n🎖️  Give roles to @${USERNAME}\n`);
  const me = await api('GET', '/users/@me');
  const [roles, botMember, found] = await Promise.all([
    api('GET', `/guilds/${GUILD}/roles`),
    api('GET', `/guilds/${GUILD}/members/${me.id}`),
    api('GET', `/guilds/${GUILD}/members/search?query=${encodeURIComponent(USERNAME)}&limit=10`),
  ]);
  const target = found.find(m => m.user.username.toLowerCase() === USERNAME) || found.find(m => (m.user.global_name || '').toLowerCase() === USERNAME || (m.nick || '').toLowerCase() === USERNAME);
  if (!target) { console.log(`❌ Couldn't find @${USERNAME} in the server. Are they in it? Check the username.`); return; }
  const myTop = Math.max(0, ...roles.filter(r => botMember.roles.includes(r.id)).map(r => r.position));

  const give = [], above = [];
  for (const r of roles.sort((a, b) => b.position - a.position)) {
    if (r.id === GUILD || r.managed || SKIP.includes(norm(r.name)) || target.roles.includes(r.id)) continue;
    if (r.position >= myTop) above.push(r.name); else give.push(r);
  }
  console.log(`Found @${target.user.username}${target.nick ? ` (${target.nick})` : ''}. They already have ${target.roles.length} role(s).`);
  if (!give.length) { console.log('\nNothing new to give.' + (above.length ? ` (Can't give these, they're above the bot: ${above.join(', ')})` : '')); return; }
  console.log(`\nWill give ${give.length} role(s):\n  ` + give.map(r => r.name).join('\n  '));
  if (above.length) console.log(`\n⚠️  Can't give these (they're above the bot's role): ${above.join(', ')}\n   To include them: Server Settings → Roles → drag "GameVault Assistant" to the top, then run this again.`);
  if ((await ask('\nType yes to give these roles: ')).toLowerCase() !== 'yes') { console.log('Cancelled. Nothing changed.'); return; }

  let ok = 0, fail = 0;
  for (const r of give) {
    try { await api('PUT', `/guilds/${GUILD}/members/${target.user.id}/roles/${r.id}`); console.log('  ✅ ' + r.name); ok++; }
    catch (e) { console.log(`  ⚠️  ${r.name}: ${e.message}`); fail++; }
  }
  console.log(`\n🎉 Done. Gave ${ok} role(s)${fail ? `, ${fail} failed` : ''}.`);
})().catch(e => { console.log('\n❌ ' + e.message + '\nSend this to Claude.'); process.exit(1); });
