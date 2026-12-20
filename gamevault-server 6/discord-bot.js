/* ════════════════════════════════════════════════════════════════
   GameVault Bot: staff tools and fun extras for the GameVault Discord.
   Moderation = Dyno, applications = Appy, tickets = Tickety.
   Works with the server made by build-gamevault-discord.js (finds roles
   and channels by name, so renaming the emoji parts is fine as long as
   the words stay the same).

   Start:  node bot.js     (first run asks for the bot token and saves it in .env)
   ════════════════════════════════════════════════════════════════ */
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline'), crypto = require('crypto');
const {
  Client, GatewayIntentBits, Partials, REST, Routes, SlashCommandBuilder, PermissionFlagsBits,
  EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder,
  TextInputStyle, StringSelectMenuBuilder, ChannelType, ActivityType,
} = require('discord.js');

const SITE = 'https://gamevault-z516.onrender.com';
const PURPLE = 0x7C3AED, GREEN = 0x2ECC71, RED = 0xE74C3C, ORANGE = 0xF39C12, BLUE = 0x3498DB, GREY = 0x95A5A6;

/* ── storage (data.json, safe writes) ── */
const DATA_FILE = path.join(process.env.DATA_DIR || __dirname, 'bot-data.json');
const blank = () => ({ cases:[], nextCase:1, notes:{}, duty:{}, loa:{}, reports:{}, apps:{}, xp:{}, lastXp:{} });
// HOOKS is set when the bot runs inside the GameVault website server (Render): then its data lives in the site's
// database (so the cloud save keeps it) and training / /link are shared with the website.
const HOOKS = global.GV_HOOKS || null;
let BOT_CLIENT = null;
let DB = blank();
if (HOOKS) DB = HOOKS.db.bot = Object.assign(blank(), HOOKS.db.bot || {});
else try { DB = Object.assign(blank(), JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (_) {}
let saveT = null;
const save = HOOKS ? () => HOOKS.persist() : () => { clearTimeout(saveT); saveT = setTimeout(() => { const t = DATA_FILE + '.tmp'; fs.writeFileSync(t, JSON.stringify(DB, null, 1)); fs.renameSync(t, DATA_FILE); }, 500); };
const flush = HOOKS ? () => HOOKS.persist() : () => { clearTimeout(saveT); fs.writeFileSync(DATA_FILE, JSON.stringify(DB, null, 1)); };

/* ── ranks (match the builder) ── */
const RANKS = [                     // low → high
  { key:'helper',     word:'Helper',          lvl:2 },
  { key:'trialmod',   word:'Trial Moderator', lvl:3 },
  { key:'mod',        word:'Moderator',       lvl:4 },
  { key:'headmod',    word:'Head Moderator',  lvl:5 },
  { key:'admin',      word:'Admin',           lvl:6 },
  { key:'superadmin', word:'Superadmin',      lvl:7 },
  { key:'coowner',    word:'Co-Owner',        lvl:8 },
  { key:'owner',      word:'Owner',           lvl:9 },
];
const LV = { helper:2, trial:3, mod:4, head:5, admin:6, super:7, co:8, owner:9 };
const MAX_TIMEOUT_MIN = { 3:60, 4:1440, 5:10080 };       // trial 1h, mod 1d, head 7d; admin+ = Discord max (28d)

const strip = s => s.replace(/[^\p{L}\p{N}\- ]/gu, '').trim().toLowerCase();
const roleByWord = (g, word) => g.roles.cache.find(r => strip(r.name) === word.toLowerCase())
                              || g.roles.cache.find(r => strip(r.name).startsWith(word.toLowerCase()));
const chanByWord = (g, word) => g.channels.cache.find(c => c.type === ChannelType.GuildText && strip(c.name) === word)
                              || g.channels.cache.find(c => c.type === ChannelType.GuildText && strip(c.name).endsWith(word));
function levelOf(member) {
  if (!member) return 0;
  if (member.id === member.guild.ownerId) return 10;
  let lvl = 0;
  for (const r of RANKS) { const role = roleByWord(member.guild, r.word); if (role && member.roles.cache.has(role.id)) lvl = Math.max(lvl, r.lvl); }
  if (lvl === 0 && member.permissions.has(PermissionFlagsBits.Administrator)) lvl = 6;
  return lvl;
}
const rankName = lvl => (RANKS.find(r => r.lvl === lvl) || {}).word || (lvl >= 10 ? 'Server Owner' : 'Member');

/* ── helpers ── */
const emb = (title, desc, color = PURPLE) => new EmbedBuilder().setTitle(title).setDescription(desc || null).setColor(color).setTimestamp();
const reply = (i, content, ephemeral = true) => (i.deferred || i.replied ? i.followUp : i.reply).call(i, typeof content === 'string' ? { content, ephemeral } : { ...content, ephemeral });
function parseDuration(s) {
  const m = String(s || '').trim().toLowerCase().match(/^(\d+)\s*(s|m|h|d|w)?$/);
  if (!m) return null;
  const n = +m[1], u = m[2] || 'm';
  return n * { s:1, m:60, h:3600, d:86400, w:604800 }[u] * 1000;
}
const fmtDur = ms => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${+(m / 60).toFixed(1)} h` : `${+(m / 1440).toFixed(1)} days`; };
const ts = (d = Date.now()) => `<t:${Math.floor(d / 1000)}:f>`;

async function logCase(g, c) {
  const color = { warn:ORANGE, timeout:ORANGE, untimeout:GREEN, kick:RED, ban:RED, unban:GREEN, unwarn:GREEN, note:GREY }[c.action] || PURPLE;
  const e = emb(`Case #${c.id} · ${c.action.toUpperCase()}`, null, color).addFields(
    { name:'User', value:`<@${c.user}> (${c.user})`, inline:true },
    { name:'By', value:`<@${c.by}>`, inline:true },
    ...(c.duration ? [{ name:'Length', value:fmtDur(c.duration), inline:true }] : []),
    { name:'Reason', value:c.reason || 'No reason given' },
  );
  const targets = ['mod-log'];
  if (c.action === 'warn' || c.action === 'unwarn') targets.push('warnings-log');
  if (c.action === 'ban' || c.action === 'unban') targets.push('ban-log');
  for (const w of targets) { const ch = chanByWord(g, w); if (ch) ch.send({ embeds:[e] }).catch(() => {}); }
}
function addCase(g, action, user, by, reason, extra = {}) {
  const c = { id:DB.nextCase++, action, user, by, reason, at:Date.now(), guild:g.id, ...extra };
  DB.cases.push(c); save(); logCase(g, c); return c;
}
const activeWarnings = uid => DB.cases.filter(c => c.user === uid && c.action === 'warn' && !c.removed && Date.now() - c.at < 60 * 864e5);
async function dm(user, embed) {
  try {
    const icon = user.client.user.displayAvatarURL();
    embed.setAuthor({ name:'GameVault', iconURL:icon, url:SITE }).setThumbnail(embed.data.thumbnail ? embed.data.thumbnail.url : icon);
    if (!embed.data.footer) embed.setFooter({ text:'GameVault staff will never ask for your password.', iconURL:icon });
    await user.send({ embeds:[embed] }); return true;
  } catch (_) { return false; }
}
function canActOn(i, target) {
  const me = levelOf(i.member), them = levelOf(target);
  if (target.id === i.user.id) return 'You can\'t do that to yourself.';
  if (target.user.bot) return 'That\'s a bot.';
  if (them >= me) return `You can't act on ${target} because their rank (${rankName(them)}) is the same as or above yours.`;
  if (!target.manageable && !target.moderatable) return 'My role is below theirs. Move the bot\'s role higher in Server Settings → Roles.';
  return null;
}

/* ════════════════ COMMANDS ════════════════
   need = minimum staff level (0 = everyone) */
const user = (o, d = 'The member') => o.setName('user').setDescription(d).setRequired(true);
const reason = (o, req = false) => o.setName('reason').setDescription('Why').setRequired(req).setMaxLength(400);
const C = [];
const cmd = (need, builder, run) => C.push({ need, data:builder, run });

/* ── moderation ── */
cmd(LV.trial, new SlashCommandBuilder().setName('warn').setDescription('Warn a member (logged)').addUserOption(user).addStringOption(o => reason(o, true)),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
  if (!m) return reply(i, 'They aren\'t in the server.');
  const why = i.options.getString('reason'), bad = canActOn(i, m); if (bad) return reply(i, bad);
  const c = addCase(i.guild, 'warn', m.id, i.user.id, why);
  const n = activeWarnings(m.id).length;
  const sent = await dm(m.user, emb('⚠️ You were warned in GameVault', `**Reason:** ${why}\nWarnings in the last 60 days: **${n}**\nAppeal in #appeals if you think this is wrong.`, ORANGE));
  let auto = '';
  if (n === 3 && m.moderatable) { await m.timeout(864e5, 'Auto: 3 warnings').catch(() => {}); addCase(i.guild, 'timeout', m.id, i.client.user.id, 'Automatic: reached 3 warnings', { duration:864e5 }); auto = '\n🔁 3 warnings → automatic **1 day timeout**.'; }
  if (n >= 5 && m.kickable) { await m.kick('Auto: 5 warnings').catch(() => {}); addCase(i.guild, 'kick', m.id, i.client.user.id, 'Automatic: reached 5 warnings'); auto = '\n🔁 5 warnings → automatic **kick**.'; }
  reply(i, { embeds:[emb(`⚠️ Warned ${m.user.tag}`, `Case #${c.id} · warning ${n} of 5${sent ? '' : '\n(Their DMs are closed, so they weren\'t told.)'}${auto}`, ORANGE)] });
});

cmd(LV.trial, new SlashCommandBuilder().setName('warnings').setDescription('List a member\'s warnings').addUserOption(user),
async i => {
  const u = i.options.getUser('user');
  const list = DB.cases.filter(c => c.user === u.id && c.action === 'warn' && !c.removed);
  if (!list.length) return reply(i, `${u.tag} has no warnings. ✅`);
  reply(i, { embeds:[emb(`⚠️ Warnings for ${u.tag}`, list.slice(-15).map(c => `**#${c.id}** · ${ts(c.at)} · by <@${c.by}>${Date.now() - c.at > 60 * 864e5 ? ' *(expired)*' : ''}\n> ${c.reason}`).join('\n'), ORANGE)
    .setFooter({ text:`${activeWarnings(u.id).length} active (last 60 days)` })] });
});

cmd(LV.mod, new SlashCommandBuilder().setName('unwarn').setDescription('Remove a warning').addIntegerOption(o => o.setName('case').setDescription('Case number').setRequired(true)).addStringOption(o => reason(o)),
async i => {
  const c = DB.cases.find(x => x.id === i.options.getInteger('case') && x.action === 'warn');
  if (!c || c.removed) return reply(i, 'No active warning with that case number.');
  c.removed = true; save();
  const n = addCase(i.guild, 'unwarn', c.user, i.user.id, `Removed case #${c.id}. ${i.options.getString('reason') || ''}`);
  reply(i, `✅ Removed warning #${c.id} (case #${n.id}).`);
});

cmd(LV.trial, new SlashCommandBuilder().setName('timeout').setDescription('Time out a member')
  .addUserOption(user).addStringOption(o => o.setName('length').setDescription('e.g. 10m, 1h, 1d').setRequired(true)).addStringOption(o => reason(o, true)),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
  if (!m) return reply(i, 'They aren\'t in the server.');
  const bad = canActOn(i, m); if (bad) return reply(i, bad);
  const ms = parseDuration(i.options.getString('length'));
  if (!ms || ms < 1000) return reply(i, 'Length should look like `10m`, `2h` or `1d`.');
  const lvl = levelOf(i.member), cap = (MAX_TIMEOUT_MIN[Math.min(lvl, 5)] || 40320) * 60000;
  if (lvl < 6 && ms > cap) return reply(i, `As ${rankName(lvl)} you can time out for up to ${fmtDur(cap)}. Ask someone higher for longer.`);
  if (ms > 28 * 864e5) return reply(i, 'Discord allows up to 28 days.');
  const why = i.options.getString('reason');
  await m.timeout(ms, `${i.user.tag}: ${why}`);
  const c = addCase(i.guild, 'timeout', m.id, i.user.id, why, { duration:ms });
  await dm(m.user, emb('⏳ You were timed out in GameVault', `**Length:** ${fmtDur(ms)}\n**Reason:** ${why}\nAppeal in #appeals.`, ORANGE));
  reply(i, `⏳ Timed out ${m} for ${fmtDur(ms)}. Case #${c.id}.`);
});

cmd(LV.trial, new SlashCommandBuilder().setName('untimeout').setDescription('Remove a timeout').addUserOption(user).addStringOption(o => reason(o)),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
  if (!m) return reply(i, 'They aren\'t in the server.');
  await m.timeout(null).catch(() => {});
  const c = addCase(i.guild, 'untimeout', m.id, i.user.id, i.options.getString('reason') || 'Timeout removed');
  reply(i, `✅ Removed ${m}'s timeout. Case #${c.id}.`);
});

cmd(LV.head, new SlashCommandBuilder().setName('kick').setDescription('Kick a member').addUserOption(user).addStringOption(o => reason(o, true)),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null);
  if (!m) return reply(i, 'They aren\'t in the server.');
  const bad = canActOn(i, m); if (bad) return reply(i, bad);
  const why = i.options.getString('reason');
  await dm(m.user, emb('👢 You were kicked from GameVault', `**Reason:** ${why}\nYou can rejoin, but further breaks may lead to a ban.`, RED));
  await m.kick(`${i.user.tag}: ${why}`);
  const c = addCase(i.guild, 'kick', m.id, i.user.id, why);
  reply(i, `👢 Kicked ${m.user.tag}. Case #${c.id}.`);
});

cmd(LV.admin, new SlashCommandBuilder().setName('ban').setDescription('Ban a member').addUserOption(user).addStringOption(o => reason(o, true))
  .addIntegerOption(o => o.setName('delete_days').setDescription('Delete their messages from the last N days (0-7)').setMinValue(0).setMaxValue(7)),
async i => {
  const u = i.options.getUser('user'), m = await i.guild.members.fetch(u.id).catch(() => null);
  if (m) { const bad = canActOn(i, m); if (bad) return reply(i, bad); }
  const why = i.options.getString('reason');
  await dm(u, emb('🔨 You were banned from GameVault', `**Reason:** ${why}`, RED));
  await i.guild.members.ban(u.id, { reason:`${i.user.tag}: ${why}`, deleteMessageSeconds:(i.options.getInteger('delete_days') || 0) * 86400 });
  const c = addCase(i.guild, 'ban', u.id, i.user.id, why);
  reply(i, `🔨 Banned ${u.tag}. Case #${c.id}.`);
});

cmd(LV.admin, new SlashCommandBuilder().setName('unban').setDescription('Unban someone').addStringOption(o => o.setName('user_id').setDescription('Their user ID').setRequired(true)).addStringOption(o => reason(o)),
async i => {
  const id = i.options.getString('user_id').replace(/\D/g, '');
  try { await i.guild.members.unban(id, i.options.getString('reason') || undefined); } catch (_) { return reply(i, 'That ID isn\'t banned.'); }
  const c = addCase(i.guild, 'unban', id, i.user.id, i.options.getString('reason') || 'Unbanned');
  reply(i, `✅ Unbanned <@${id}>. Case #${c.id}.`);
});

cmd(LV.mod, new SlashCommandBuilder().setName('purge').setDescription('Delete recent messages in this channel')
  .addIntegerOption(o => o.setName('amount').setDescription('1-100').setRequired(true).setMinValue(1).setMaxValue(100)).addUserOption(o => o.setName('user').setDescription('Only this person\'s messages')),
async i => {
  await i.deferReply({ ephemeral:true });
  const who = i.options.getUser('user');
  let msgs = await i.channel.messages.fetch({ limit:100 });
  if (who) msgs = msgs.filter(m => m.author.id === who.id);
  msgs = [...msgs.values()].slice(0, i.options.getInteger('amount'));
  const done = await i.channel.bulkDelete(msgs, true).catch(() => null);
  const n = done ? done.size : 0;
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb('🧹 Purge', `${i.user} deleted **${n}** messages in ${i.channel}${who ? ` from ${who}` : ''}.`, GREY)] }).catch(() => {});
  i.editReply(`🧹 Deleted ${n} messages.${n < msgs.length ? ' (Messages older than 14 days can\'t be bulk-deleted.)' : ''}`);
});

cmd(LV.mod, new SlashCommandBuilder().setName('slowmode').setDescription('Set slowmode here').addIntegerOption(o => o.setName('seconds').setDescription('0 to turn off, up to 21600').setRequired(true).setMinValue(0).setMaxValue(21600)),
async i => { await i.channel.setRateLimitPerUser(i.options.getInteger('seconds')); reply(i, `🐢 Slowmode set to ${i.options.getInteger('seconds')}s.`); });

const setLock = async (ch, locked) => ch.permissionOverwrites.edit(ch.guild.roles.everyone, { SendMessages:locked ? false : null });
cmd(LV.mod, new SlashCommandBuilder().setName('lock').setDescription('Stop members talking in this channel').addStringOption(o => reason(o)),
async i => { await setLock(i.channel, true); await i.channel.send({ embeds:[emb('🔒 Channel locked', i.options.getString('reason') || 'Staff have locked this channel for now.', RED)] }); reply(i, 'Locked.'); });
cmd(LV.mod, new SlashCommandBuilder().setName('unlock').setDescription('Let members talk here again'),
async i => { await setLock(i.channel, false); await i.channel.send({ embeds:[emb('🔓 Channel unlocked', 'You can chat again.', GREEN)] }); reply(i, 'Unlocked.'); });

cmd(LV.super, new SlashCommandBuilder().setName('lockdown').setDescription('Lock or unlock every public channel')
  .addStringOption(o => o.setName('mode').setDescription('on or off').setRequired(true).addChoices({ name:'on', value:'on' }, { name:'off', value:'off' })).addStringOption(o => reason(o)),
async i => {
  await i.deferReply({ ephemeral:true });
  const on = i.options.getString('mode') === 'on'; let n = 0;
  const publicCats = ['community', 'gamevault', 'events', 'support'];
  for (const ch of i.guild.channels.cache.values()) {
    if (ch.type !== ChannelType.GuildText || !ch.parent || !publicCats.some(w => strip(ch.parent.name).includes(w))) continue;
    await setLock(ch, on).catch(() => {}); n++;
  }
  const ann = chanByWord(i.guild, 'announcements');
  if (ann) ann.send({ embeds:[emb(on ? '🚨 Server lockdown' : '✅ Lockdown lifted', on ? (i.options.getString('reason') || 'Chat is paused while staff sort something out. Hang tight!') : 'Chat is open again. Thanks for your patience!', on ? RED : GREEN)] }).catch(() => {});
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb(on ? '🚨 Lockdown ON' : '✅ Lockdown OFF', `${i.user} · ${n} channels`, on ? RED : GREEN)] }).catch(() => {});
  i.editReply(`${on ? '🔒 Locked' : '🔓 Unlocked'} ${n} channels.`);
});

cmd(LV.trial, new SlashCommandBuilder().setName('note').setDescription('Add a private staff note about someone').addUserOption(user).addStringOption(o => o.setName('text').setDescription('The note').setRequired(true).setMaxLength(500)),
async i => { const u = i.options.getUser('user'); (DB.notes[u.id] ||= []).push({ by:i.user.id, text:i.options.getString('text'), at:Date.now() }); save(); reply(i, `📝 Note saved for ${u.tag}.`); });
cmd(LV.trial, new SlashCommandBuilder().setName('notes').setDescription('See staff notes about someone').addUserOption(user),
async i => { const u = i.options.getUser('user'), n = DB.notes[u.id] || []; reply(i, n.length ? { embeds:[emb(`📝 Notes on ${u.tag}`, n.slice(-15).map(x => `${ts(x.at)} · <@${x.by}>\n> ${x.text}`).join('\n'), GREY)] } : 'No notes.'); });

cmd(LV.trial, new SlashCommandBuilder().setName('history').setDescription('Full moderation history for someone').addUserOption(user),
async i => {
  const u = i.options.getUser('user'), list = DB.cases.filter(c => c.user === u.id);
  if (!list.length) return reply(i, `${u.tag} has a clean record. ✅`);
  const counts = list.reduce((a, c) => (a[c.action] = (a[c.action] || 0) + 1, a), {});
  reply(i, { embeds:[emb(`📂 History: ${u.tag}`, list.slice(-20).map(c => `**#${c.id}** ${c.action}${c.removed ? ' ~~(removed)~~' : ''} · ${ts(c.at)} · <@${c.by}>\n> ${c.reason || '-'}`).join('\n'))
    .setFooter({ text:Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · ') + ` · notes: ${(DB.notes[u.id] || []).length}` })] });
});
cmd(LV.trial, new SlashCommandBuilder().setName('case').setDescription('Look up a case').addIntegerOption(o => o.setName('number').setDescription('Case number').setRequired(true)),
async i => {
  const c = DB.cases.find(x => x.id === i.options.getInteger('number'));
  if (!c) return reply(i, 'No case with that number.');
  reply(i, { embeds:[emb(`Case #${c.id} · ${c.action}`, `**User:** <@${c.user}>\n**By:** <@${c.by}>\n**When:** ${ts(c.at)}${c.duration ? `\n**Length:** ${fmtDur(c.duration)}` : ''}\n**Reason:** ${c.reason || '-'}${c.removed ? '\n*This warning was removed.*' : ''}`)] });
});
cmd(LV.mod, new SlashCommandBuilder().setName('reason').setDescription('Change a case\'s reason').addIntegerOption(o => o.setName('case').setDescription('Case number').setRequired(true)).addStringOption(o => reason(o, true)),
async i => { const c = DB.cases.find(x => x.id === i.options.getInteger('case')); if (!c) return reply(i, 'No such case.'); c.reason = i.options.getString('reason'); save(); reply(i, `✏️ Updated case #${c.id}.`); });

cmd(LV.mod, new SlashCommandBuilder().setName('nick').setDescription('Change or reset someone\'s nickname').addUserOption(user).addStringOption(o => o.setName('nickname').setDescription('Leave empty to reset').setMaxLength(32)),
async i => { const m = await i.guild.members.fetch(i.options.getUser('user').id); const bad = canActOn(i, m); if (bad) return reply(i, bad); await m.setNickname(i.options.getString('nickname') || null); reply(i, '✅ Nickname updated.'); });

cmd(LV.mod, new SlashCommandBuilder().setName('restrict').setDescription('Give or remove No Media / No Voice / Muted')
  .addUserOption(user).addStringOption(o => o.setName('type').setDescription('Which restriction').setRequired(true).addChoices({ name:'No Media', value:'No Media' }, { name:'No Voice', value:'No Voice' }, { name:'Muted', value:'Muted' }))
  .addBooleanOption(o => o.setName('remove').setDescription('Remove it instead')).addStringOption(o => reason(o)),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id); const bad = canActOn(i, m); if (bad) return reply(i, bad);
  const role = roleByWord(i.guild, i.options.getString('type')); if (!role) return reply(i, 'That role doesn\'t exist. Run the server builder first.');
  const remove = i.options.getBoolean('remove');
  await (remove ? m.roles.remove(role) : m.roles.add(role));
  addCase(i.guild, 'note', m.id, i.user.id, `${remove ? 'Removed' : 'Added'} ${role.name}. ${i.options.getString('reason') || ''}`);
  reply(i, `${remove ? '✅ Removed' : '🚫 Added'} ${role.name} ${remove ? 'from' : 'to'} ${m}.`);
});

/* ── staff management ── */
cmd(LV.helper, new SlashCommandBuilder().setName('duty').setDescription('Start or end your staff shift'),
async i => {
  const role = roleByWord(i.guild, 'On Duty'), on = !DB.duty[i.user.id];
  if (role) await (on ? i.member.roles.add(role) : i.member.roles.remove(role)).catch(() => {});
  let msg;
  if (on) { DB.duty[i.user.id] = Date.now(); msg = `🟢 ${i.user} is **on duty**.`; }
  else { const mins = Math.round((Date.now() - DB.duty[i.user.id]) / 60000); delete DB.duty[i.user.id]; (DB.dutyTotal ||= {})[i.user.id] = (DB.dutyTotal[i.user.id] || 0) + mins; msg = `🔴 ${i.user} is **off duty** after ${mins} min.`; }
  save();
  // keep the website in sync (shows 🟢 On duty there and unlocks /tp)
  const site = siteAcct(i.user.id); let extra = '';
  if (HOOKS && site) { HOOKS.core.setDuty(HOOKS.db, site, on, 'discord'); HOOKS.persist(); extra = `\n🌐 Website status updated for **${site.name}**.`; }
  else if (HOOKS) extra = '\n🌐 Link your website account with `/verify` to sync your duty status there too.';
  const ch = chanByWord(i.guild, 'on-duty'); if (ch) ch.send(msg).catch(() => {});
  reply(i, msg + extra);
});

cmd(LV.helper, new SlashCommandBuilder().setName('loa').setDescription('Go on or come back from leave')
  .addStringOption(o => o.setName('until').setDescription('When you\'re back, e.g. "Dec 20" (leave empty to end your leave)')).addStringOption(o => o.setName('reason').setDescription('Optional')),
async i => {
  const role = roleByWord(i.guild, 'On Leave'), until = i.options.getString('until');
  const ch = chanByWord(i.guild, 'leave-of-absence');
  if (until) {
    DB.loa[i.user.id] = { until, reason:i.options.getString('reason') || '', at:Date.now() }; save();
    if (role) await i.member.roles.add(role).catch(() => {});
    if (ch) ch.send({ embeds:[emb('🌙 Leave of absence', `${i.user} is away until **${until}**.${DB.loa[i.user.id].reason ? `\n> ${DB.loa[i.user.id].reason}` : ''}`, GREY)] }).catch(() => {});
    reply(i, `🌙 Enjoy your break! Back: ${until}.`);
  } else {
    delete DB.loa[i.user.id]; save(); if (role) await i.member.roles.remove(role).catch(() => {});
    if (ch) ch.send(`👋 ${i.user} is back from leave.`).catch(() => {});
    reply(i, '👋 Welcome back!');
  }
});

cmd(LV.helper, new SlashCommandBuilder().setName('staff').setDescription('Show the staff team and who\'s on duty'),
async i => {
  await i.guild.members.fetch().catch(() => {});
  const lines = [];
  for (const r of [...RANKS].reverse()) {
    const role = roleByWord(i.guild, r.word); if (!role) continue;
    const ms = role.members.filter(m => levelOf(m) === r.lvl);
    if (ms.size) lines.push(`**${role.name}**\n` + ms.map(m => `${DB.duty[m.id] ? '🟢' : DB.loa[m.id] ? '🌙' : '⚪'} ${m}`).join('\n'));
  }
  reply(i, { embeds:[emb('🛠️ GameVault Staff', lines.join('\n\n') || 'No staff yet.').setFooter({ text:'🟢 on duty · 🌙 on leave · ⚪ off duty' })] });
});

async function changeRank(i, up) {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null); if (!m) return reply(i, 'They aren\'t in the server.');
  const mine = levelOf(i.member), cur = levelOf(m);
  const idx = RANKS.findIndex(r => r.lvl === cur);
  const next = up ? (idx === -1 ? RANKS[0] : RANKS[idx + 1]) : (idx <= 0 ? null : RANKS[idx - 1]);
  if (up && !next) return reply(i, 'They\'re already at the top.');
  if (up && next.lvl >= mine) return reply(i, `You can only promote people to below your own rank (${rankName(mine)}).`);
  if (!up && cur >= mine) return reply(i, 'You can only demote people below your own rank.');
  if (!up && idx === -1) return reply(i, 'They aren\'t staff.');
  for (const r of RANKS) { const role = roleByWord(i.guild, r.word); if (role && m.roles.cache.has(role.id)) await m.roles.remove(role).catch(() => {}); }
  const staffRole = roleByWord(i.guild, 'Staff Team'), former = roleByWord(i.guild, 'Former Staff');
  if (next) { const role = roleByWord(i.guild, next.word); if (role) await m.roles.add(role); if (staffRole) await m.roles.add(staffRole).catch(() => {}); if (former) await m.roles.remove(former).catch(() => {}); }
  else { if (staffRole) await m.roles.remove(staffRole).catch(() => {}); if (former) await m.roles.add(former).catch(() => {}); }
  const what = next ? `${up ? '📈 Promoted' : '📉 Demoted'} ${m} to **${next.word}**` : `📉 ${m} is no longer staff (now 🎖️ Former Staff)`;
  const why = i.options.getString('reason') || '';
  const ch = chanByWord(i.guild, 'promotions'); if (ch) ch.send({ embeds:[emb(up ? '📈 Promotion' : '📉 Demotion', `${what}\nBy ${i.user}${why ? `\n> ${why}` : ''}`, up ? GREEN : ORANGE)] }).catch(() => {});
  if (up) { const sa = chanByWord(i.guild, 'staff-announcements'); if (sa) sa.send(`🎉 Congrats ${m} on becoming **${next.word}**!`).catch(() => {}); dm(m.user, emb('🎉 You were promoted!', `You're now **${next.word}** in GameVault. Check #staff-handbook for your new duties.`, GREEN)); }
  else dm(m.user, emb(next ? '📉 Rank change' : '👋 You\'ve left the staff team', (next ? `You're now **${next.word}** in GameVault.` : `You're no longer on the GameVault staff team. Thanks for everything you did! You now have the 🎖️ **Former Staff** role.`) + (why ? `\n\n**Reason:** ${why}` : '') + `\n\nQuestions? Ask a Head Moderator or above.`, ORANGE));
  reply(i, what);
}
cmd(LV.head, new SlashCommandBuilder().setName('promote').setDescription('Move someone up one staff rank').addUserOption(user).addStringOption(o => reason(o)), i => changeRank(i, true));
cmd(LV.head, new SlashCommandBuilder().setName('demote').setDescription('Move someone down one staff rank').addUserOption(user).addStringOption(o => reason(o)), i => changeRank(i, false));

cmd(LV.head, new SlashCommandBuilder().setName('team').setDescription('Add or remove a staff team role')
  .addUserOption(user).addStringOption(o => o.setName('team').setDescription('Which team').setRequired(true).addChoices(
    ...['Developer', 'Site Moderator', 'Support Team', 'Appeals Team', 'Events Team', 'Media Team', 'Design Team', 'Bot Manager', 'Recruiter', 'Staff Mentor', 'Event Host', 'Beta Tester'].map(t => ({ name:t, value:t }))))
  .addBooleanOption(o => o.setName('remove').setDescription('Remove instead')),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id), role = roleByWord(i.guild, i.options.getString('team'));
  if (!role) return reply(i, 'That role doesn\'t exist.');
  const rm = i.options.getBoolean('remove'); await (rm ? m.roles.remove(role) : m.roles.add(role));
  reply(i, `${rm ? 'Removed' : 'Added'} ${role} ${rm ? 'from' : 'to'} ${m}.`);
});

cmd(LV.head, new SlashCommandBuilder().setName('activity').setDescription('Staff activity: shift minutes and leave'),
async i => {
  await i.guild.members.fetch().catch(() => {});
  const rows = [];
  for (const m of i.guild.members.cache.values()) {
    const lvl = levelOf(m); if (lvl < 2 || lvl >= 10) continue;
    rows.push({ lvl, t:`${DB.loa[m.id] ? '🌙' : DB.duty[m.id] ? '🟢' : '⚪'} ${m} · ${rankName(lvl)} · ${(DB.dutyTotal || {})[m.id] || 0} shift min total` });
  }
  rows.sort((a, b) => b.lvl - a.lvl);
  reply(i, { embeds:[emb('📊 Staff activity', rows.map(r => r.t).join('\n') || 'No staff found.')] });
});

cmd(LV.head, new SlashCommandBuilder().setName('staffannounce').setDescription('Post in #staff-announcements').addStringOption(o => o.setName('message').setDescription('What to say').setRequired(true)).addBooleanOption(o => o.setName('ping').setDescription('Ping Staff Team')),
async i => {
  const ch = chanByWord(i.guild, 'staff-announcements'), role = roleByWord(i.guild, 'Staff Team'); if (!ch) return reply(i, 'No #staff-announcements channel.');
  await ch.send({ content:i.options.getBoolean('ping') && role ? `${role}` : undefined, embeds:[emb('📣 Staff announcement', i.options.getString('message')).setFooter({ text:`From ${i.user.tag}` })] });
  reply(i, 'Posted.');
});

/* ── announcements (public) ── */
cmd(LV.admin, new SlashCommandBuilder().setName('announce').setDescription('Post an announcement').addStringOption(o => o.setName('title').setDescription('Title').setRequired(true))
  .addStringOption(o => o.setName('message').setDescription('Use \\n for new lines').setRequired(true)).addBooleanOption(o => o.setName('ping').setDescription('Ping Announcement Ping')),
async i => {
  const ch = chanByWord(i.guild, 'announcements'), role = roleByWord(i.guild, 'Announcement Ping'); if (!ch) return reply(i, 'No #announcements channel.');
  await ch.send({ content:i.options.getBoolean('ping') && role ? `${role}` : undefined, embeds:[emb('📢 ' + i.options.getString('title'), i.options.getString('message').replace(/\\n/g, '\n'))], allowedMentions:{ roles:role ? [role.id] : [] } });
  reply(i, 'Announced. ✅');
});
cmd(LV.admin, new SlashCommandBuilder().setName('update').setDescription('Post a Discord/server update in #discord-updates')
  .addStringOption(o => o.setName('changes').setDescription('What changed. Separate items with ;').setRequired(true))
  .addStringOption(o => o.setName('version').setDescription('e.g. 1.1 (optional)').setMaxLength(20))
  .addAttachmentOption(o => o.setName('image').setDescription('Screenshot of the update (optional)'))
  .addAttachmentOption(o => o.setName('image2').setDescription('A second screenshot (optional)'))
  .addBooleanOption(o => o.setName('ping').setDescription('Ping Update Ping? (default yes)')),
async i => {
  const ch = chanByWord(i.guild, 'discord-updates'); if (!ch) return reply(i, '❌ No #discord-updates channel found. Make a text channel called discord-updates (emoji in front is fine) and try again.');
  const ver = i.options.getString('version'), imgs = ['image', 'image2'].map(n => i.options.getAttachment(n)).filter(x => x && /^image\//.test(x.contentType || ''));
  const role = i.options.getBoolean('ping') === false ? null : roleByWord(i.guild, 'Update Ping');
  const e = emb(`🛠️ GameVault Discord${ver ? ` · v${ver.replace(/^v/i, '')}` : ' update'}`, i.options.getString('changes').split(';').map(x => x.trim()).filter(Boolean).map(x => `• ${x}`).join('\n') + `\n\n▶️ ${SITE}`, BLUE)
    .setFooter({ text:`Posted by ${i.user.tag}` });
  // 2 images: embeds that share a url show side by side as a gallery
  const embeds = [e];
  // images are re-uploaded with the post so they never expire
  const files = imgs.map((x, n) => ({ attachment:x.url, name:`update${n + 1}.${(x.name.split('.').pop() || 'png').toLowerCase()}` }));
  if (files[0]) { e.setURL(SITE).setImage(`attachment://${files[0].name}`); if (files[1]) embeds.push(new EmbedBuilder().setURL(SITE).setImage(`attachment://${files[1].name}`)); }
  const msg = await ch.send({ content:role ? `${role}` : undefined, embeds, files, allowedMentions:{ roles:role ? [role.id] : [] } });
  msg.react('🔥').catch(() => {});
  reply(i, `Posted in ${ch}. ✅ [Jump](${msg.url})`);
});
cmd(LV.admin, new SlashCommandBuilder().setName('gameupdate').setDescription('Post a game update in #game-updates')
  .addStringOption(o => o.setName('changes').setDescription('What changed. Separate items with ;').setRequired(true))
  .addStringOption(o => o.setName('version').setDescription('e.g. 1.2 (optional)').setMaxLength(20))
  .addAttachmentOption(o => o.setName('image').setDescription('Screenshot of the update (optional)'))
  .addAttachmentOption(o => o.setName('image2').setDescription('A second screenshot (optional)'))
  .addBooleanOption(o => o.setName('ping').setDescription('Ping Update Ping? (default yes)')),
async i => {
  const ch = chanByWord(i.guild, 'game-updates'); if (!ch) return reply(i, '❌ No #game-updates channel found. Make a text channel called game-updates (emoji in front is fine) and try again.');
  const ver = i.options.getString('version'), imgs = ['image', 'image2'].map(n => i.options.getAttachment(n)).filter(x => x && /^image\//.test(x.contentType || ''));
  const role = i.options.getBoolean('ping') === false ? null : roleByWord(i.guild, 'Update Ping');
  const e = emb(`🎮 GameVault game update${ver ? ` · v${ver.replace(/^v/i, '')}` : ''}`, i.options.getString('changes').split(';').map(x => x.trim()).filter(Boolean).map(x => `• ${x}`).join('\n') + `\n\n▶️ Play it now: ${SITE}`, GREEN)
    .setFooter({ text:`Posted by ${i.user.tag}` });
  // 2 images: embeds that share a url show side by side as a gallery
  const embeds = [e];
  // images are re-uploaded with the post so they never expire
  const files = imgs.map((x, n) => ({ attachment:x.url, name:`update${n + 1}.${(x.name.split('.').pop() || 'png').toLowerCase()}` }));
  if (files[0]) { e.setURL(SITE).setImage(`attachment://${files[0].name}`); if (files[1]) embeds.push(new EmbedBuilder().setURL(SITE).setImage(`attachment://${files[1].name}`)); }
  const msg = await ch.send({ content:role ? `${role}` : undefined, embeds, files, allowedMentions:{ roles:role ? [role.id] : [] } });
  msg.react('🔥').catch(() => {});
  reply(i, `Posted in ${ch}. ✅ [Jump](${msg.url})`);
});
const COLORS = { purple:PURPLE, green:GREEN, red:RED, orange:ORANGE, blue:BLUE, grey:GREY, gold:0xF5B300, pink:0xFF5CA8 };
cmd(LV.mod, new SlashCommandBuilder().setName('say').setDescription('Make the bot post a message (logged)')
  .addStringOption(o => o.setName('message').setDescription('Text. Use \\n for a new line').setRequired(true).setMaxLength(2000))
  .addChannelOption(o => o.setName('channel').setDescription('Where (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  .addStringOption(o => o.setName('title').setDescription('Add a title to post it as a fancy embed').setMaxLength(256))
  .addStringOption(o => o.setName('color').setDescription('Embed colour').addChoices(...Object.keys(COLORS).map(k => ({ name:k, value:k }))))
  .addStringOption(o => o.setName('image').setDescription('Image link to show in the embed'))
  .addStringOption(o => o.setName('reply_to').setDescription('Message ID to reply to'))
  .addRoleOption(o => o.setName('ping').setDescription('Role to ping (Admin+ only)'))
  .addBooleanOption(o => o.setName('pin').setDescription('Pin it')),
async i => {
  const ch = i.options.getChannel('channel') || i.channel;
  const text = i.options.getString('message').replace(/\\n/g, '\n');
  const title = i.options.getString('title'), img = i.options.getString('image'), role = i.options.getRole('ping');
  if (role && levelOf(i.member) < LV.admin) return reply(i, 'Only Admin+ can ping roles with /say.');
  if (img && !/^https?:\/\/\S+$/i.test(img)) return reply(i, 'The image needs to be a link starting with https://');
  if (!ch.permissionsFor(i.member).has(PermissionFlagsBits.SendMessages)) return reply(i, 'You can\'t post in that channel yourself.');
  const payload = { allowedMentions:{ parse:[], roles:role ? [role.id] : [] } };
  if (title || img || i.options.getString('color')) {
    const e = new EmbedBuilder().setColor(COLORS[i.options.getString('color')] || PURPLE).setDescription(text);
    if (title) e.setTitle(title); if (img) e.setImage(img);
    payload.embeds = [e]; if (role) payload.content = `${role}`;
  } else payload.content = (role ? `${role} ` : '') + text;
  const rid = (i.options.getString('reply_to') || '').replace(/\D/g, '');
  if (rid) payload.reply = { messageReference:rid, failIfNotExists:false };
  const sent = await ch.send(payload);
  if (i.options.getBoolean('pin')) await sent.pin().catch(() => {});
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb('🗣️ /say used', `${i.user} in ${ch} · [jump](${sent.url})\n> ${text.slice(0, 300)}`, GREY)] }).catch(() => {});
  reply(i, `✅ Posted in ${ch}. [Jump](${sent.url}) · ID \`${sent.id}\` (use it with /sayedit)`);
});
cmd(LV.mod, new SlashCommandBuilder().setName('sayedit').setDescription('Edit a message the bot posted')
  .addStringOption(o => o.setName('message_id').setDescription('ID of the bot\'s message').setRequired(true))
  .addStringOption(o => o.setName('text').setDescription('New text (\\n for new line)').setRequired(true).setMaxLength(2000))
  .addChannelOption(o => o.setName('channel').setDescription('Where it is (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
async i => {
  const ch = i.options.getChannel('channel') || i.channel;
  const msg = await ch.messages.fetch(i.options.getString('message_id').replace(/\D/g, '')).catch(() => null);
  if (!msg || msg.author.id !== i.client.user.id) return reply(i, 'I can only edit my own messages. Check the ID and channel.');
  const text = i.options.getString('text').replace(/\\n/g, '\n');
  if (msg.embeds.length) await msg.edit({ embeds:[EmbedBuilder.from(msg.embeds[0]).setDescription(text)] }); else await msg.edit({ content:text, allowedMentions:{ parse:[] } });
  reply(i, '✏️ Edited.');
});

/* ── /pingsay and /pingedit: like /say and /sayedit, but mentions really ping ── */
function pingAllowed(i, text, extraRoles = [], extraUsers = [], everyone = false) {
  const admin = levelOf(i.member) >= LV.admin;
  const roles = [...new Set([...[...text.matchAll(/<@&(\d+)>/g)].map(m => m[1]), ...extraRoles])];
  const users = [...new Set([...[...text.matchAll(/<@!?(\d+)>/g)].map(m => m[1]), ...extraUsers])];
  const wantsAll = everyone || /@(everyone|here)\b/.test(text);
  if ((roles.length || wantsAll) && !admin) return { err:'Only Admin+ can ping roles, @everyone or @here. You can still ping people.' };
  return { allowedMentions:{ parse:wantsAll ? ['everyone'] : [], roles, users } };
}
cmd(LV.mod, new SlashCommandBuilder().setName('pingsay').setDescription('Post a message as the bot that PINGS the people/roles in it (logged)')
  .addStringOption(o => o.setName('message').setDescription('Text. Type @someone or @role to ping them. \\n = new line').setRequired(true).setMaxLength(1900))
  .addChannelOption(o => o.setName('channel').setDescription('Where (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  .addRoleOption(o => o.setName('ping_role').setDescription('Also ping this role (Admin+)'))
  .addUserOption(o => o.setName('ping_user').setDescription('Also ping this person'))
  .addBooleanOption(o => o.setName('everyone').setDescription('Ping @everyone (Admin+)'))
  .addStringOption(o => o.setName('title').setDescription('Add a title to post it as a fancy embed (pings go above it)').setMaxLength(256))
  .addStringOption(o => o.setName('color').setDescription('Embed colour').addChoices(...Object.keys(COLORS).map(k => ({ name:k, value:k }))))
  .addBooleanOption(o => o.setName('pin').setDescription('Pin it')),
async i => {
  const ch = i.options.getChannel('channel') || i.channel;
  const text = i.options.getString('message').replace(/\\n/g, '\n');
  const role = i.options.getRole('ping_role'), usr = i.options.getUser('ping_user'), all = !!i.options.getBoolean('everyone');
  if (!ch.permissionsFor(i.member).has(PermissionFlagsBits.SendMessages)) return reply(i, 'You can\'t post in that channel yourself.');
  const ok = pingAllowed(i, text, role ? [role.id] : [], usr ? [usr.id] : [], all); if (ok.err) return reply(i, ok.err);
  const extra = [all ? '@everyone' : '', role ? `${role}` : '', usr ? `${usr}` : ''].filter(Boolean).join(' ');
  const title = i.options.getString('title'), color = i.options.getString('color');
  const payload = { allowedMentions:ok.allowedMentions };
  if (title || color) {
    const pings = [extra, ...text.match(/<@[!&]?\d+>|@everyone|@here/g) || []].filter(Boolean).join(' ');   // embeds can't ping, so pings go in the message above
    const e = new EmbedBuilder().setColor(COLORS[color] || PURPLE).setDescription(text); if (title) e.setTitle(title);
    payload.embeds = [e]; if (pings) payload.content = pings;
  } else payload.content = (extra ? extra + ' ' : '') + text;
  const sent = await ch.send(payload);
  if (i.options.getBoolean('pin')) await sent.pin().catch(() => {});
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb('📣 /pingsay used', `${i.user} in ${ch} · [jump](${sent.url})\n> ${(extra + ' ' + text).trim().slice(0, 300)}`, GREY)], allowedMentions:{ parse:[] } }).catch(() => {});
  reply(i, `✅ Posted in ${ch} with pings. [Jump](${sent.url}) · ID \`${sent.id}\` (use it with /pingedit)`);
});
cmd(LV.mod, new SlashCommandBuilder().setName('pingedit').setDescription('Edit a bot message; anyone newly @mentioned gets pinged')
  .addStringOption(o => o.setName('message_id').setDescription('ID of the bot\'s message').setRequired(true))
  .addStringOption(o => o.setName('text').setDescription('New text. Type @someone or @role to ping them. \\n = new line').setRequired(true).setMaxLength(1900))
  .addChannelOption(o => o.setName('channel').setDescription('Where it is (default: here)').addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)),
async i => {
  const ch = i.options.getChannel('channel') || i.channel;
  const msg = await ch.messages.fetch(i.options.getString('message_id').replace(/\D/g, '')).catch(() => null);
  if (!msg) return reply(i, 'Couldn\'t find that message in this channel. Pick the right channel.');
  if (msg.author.id !== i.client.user.id) return reply(i, 'I can only edit my own messages.');
  const text = i.options.getString('text').replace(/\\n/g, '\n');
  const ok = pingAllowed(i, text); if (ok.err) return reply(i, ok.err);
  const before = (msg.embeds[0] && msg.embeds[0].description || '') + ' ' + (msg.content || '');
  if (msg.embeds.length) await msg.edit({ embeds:[EmbedBuilder.from(msg.embeds[0]).setDescription(text)], allowedMentions:ok.allowedMentions });
  else await msg.edit({ content:text, allowedMentions:ok.allowedMentions });
  // Discord never notifies people added by an edit, so newly mentioned people/roles get a short reply that pings them
  const fresh = (text.match(/<@[!&]?\d+>|@everyone|@here/g) || []).filter(m => !before.includes(m));
  if (fresh.length) await msg.reply({ content:`📣 Updated: ${[...new Set(fresh)].join(' ')}`, allowedMentions:{ ...ok.allowedMentions, repliedUser:false } }).catch(() => {});
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb('✏️ /pingedit used', `${i.user} in ${ch} · [jump](${msg.url})\n> ${text.slice(0, 300)}`, GREY)], allowedMentions:{ parse:[] } }).catch(() => {});
  reply(i, fresh.length ? `✏️ Edited, and pinged ${fresh.length} new mention(s) in a reply.` : '✏️ Edited. (No new mentions to ping.)');
});

/* ── reports, appeals, applications (everyone) with staff buttons ── */
function modal(id, title, fields) {
  const md = new ModalBuilder().setCustomId(id).setTitle(title);
  for (const [fid, label, long, req = true, hint] of fields) {
    const t = new TextInputBuilder().setCustomId(fid).setLabel(label.slice(0, 45)).setStyle(long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(req).setMaxLength(long ? 1000 : 100);
    if (hint) t.setPlaceholder(hint.slice(0, 100));
    md.addComponents(new ActionRowBuilder().addComponents(t));
  }
  return md;
}
cmd(0, new SlashCommandBuilder().setName('report').setDescription('Privately report a player to staff'),
i => i.showModal(modal('m_report', 'Report a player', [['who', 'Who? (Discord or GameVault name)'], ['where', 'Where? (channel or game)'], ['what', 'What happened?', true], ['proof', 'Evidence (links), optional', true, false]])));
cmd(0, new SlashCommandBuilder().setName('appeal').setDescription('Appeal a warning, timeout or ban'),
i => i.showModal(modal('m_appeal', 'Appeal', [['what', 'What punishment? (and case # if you know)'], ['why', 'Why should it change?', true], ['next', 'What will you do differently?', true]])));
const APPLY_Q1 = [
  ['gv',      '1. Your GameVault username', false, true, 'The name you use on the website'],
  ['age',     '2. Age range and timezone', false, true, 'e.g. 13-15, 16-17 or 18+ · EST / PST / GMT'],
  ['hours',   '3. Hours a week you can help', false, true, 'And which days/times you are usually online'],
  ['why',     '4. Why do you want to be staff?', true, true, 'What makes you a good fit for the team?'],
  ['exp',     '5. Any moderation experience?', true, true, 'Other servers, games or communities. "None" is fine!'],
];
const APPLY_Q2 = [
  ['friend',  '6. A friend breaks a rule. What do you do?', true, true, 'Be honest. We want to see how you stay fair.'],
  ['argue',   '7. Two players argue in chat. What now?', true, true, 'It is getting heated in #general. Step by step, what do you do?'],
  ['abuse',   '8. A player reports staff abuse. You?', true, true, 'Someone says a staff member misused their powers.'],
  ['improve', '9. What would you improve here?', true, true, 'On the GameVault website or in this Discord server'],
  ['agree',   '10. Follow the handbook + keep secrets?', false, true, 'Type "Yes, I agree" to follow the staff handbook and keep staff info private'],
];
cmd(0, new SlashCommandBuilder().setName('apply').setDescription('Apply to join the GameVault staff team (10 questions)'),
i => {
  const open = Object.values(DB.apps).find(a => a.user === i.user.id && a.status === 'open');
  if (open) return reply(i, '⏳ You already have an application waiting. Management reviews them weekly.');
  const last = Object.values(DB.apps).filter(a => a.user === i.user.id && a.status === 'denied').sort((a, b) => b.at - a.at)[0];
  if (last && Date.now() - last.at < 30 * 864e5) return reply(i, `You can apply again <t:${Math.floor((last.at + 30 * 864e5) / 1000)}:R>.`);
  return i.showModal(modal('m_apply', 'Staff application (page 1 of 2)', APPLY_Q1));
});
cmd(0, new SlashCommandBuilder().setName('suggest').setDescription('Suggest something for GameVault').addStringOption(o => o.setName('idea').setDescription('Your idea').setRequired(true).setMaxLength(1000)),
async i => {
  const ch = chanByWord(i.guild, 'suggestions'); if (!ch) return reply(i, 'No #suggestions channel.');
  const msg = await ch.send({ embeds:[emb('💭 Suggestion', i.options.getString('idea'), BLUE).setAuthor({ name:i.user.tag, iconURL:i.user.displayAvatarURL() })] });
  await msg.react('👍'); await msg.react('👎'); await msg.startThread({ name:'Discuss: ' + i.options.getString('idea').slice(0, 80) }).catch(() => {});
  reply(i, 'Thanks! Your suggestion is posted. 💡');
});

const staffButtons = (kind, id) => new ActionRowBuilder().addComponents(
  new ButtonBuilder().setCustomId(`claim:${kind}:${id}`).setLabel('Claim').setEmoji('✋').setStyle(ButtonStyle.Primary),
  new ButtonBuilder().setCustomId(`close:${kind}:${id}:ok`).setLabel(kind === 'apply' ? 'Accept' : kind === 'appeal' ? 'Approve' : 'Resolved').setEmoji('✅').setStyle(ButtonStyle.Success),
  new ButtonBuilder().setCustomId(`close:${kind}:${id}:no`).setLabel(kind === 'report' ? 'No action' : 'Deny').setEmoji('❌').setStyle(ButtonStyle.Danger),
);
async function onModal(i) {
  const f = k => { try { return i.fields.getTextInputValue(k); } catch (_) { return ''; } };
  if (i.customId === 'm_apply') {
    (DB.applyDraft ||= {})[i.user.id] = Object.fromEntries(APPLY_Q1.map(([k]) => [k, f(k)])); save();
    return reply(i, { content:'✅ Page 1 saved. Click below for questions 6-10.', components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('apply2').setLabel('Next: questions 6-10').setEmoji('➡️').setStyle(ButtonStyle.Primary))] });
  }
  const kind = { m_report:'report', m_appeal:'appeal', m_apply2:'apply' }[i.customId];
  if (kind === 'apply' && !(DB.applyDraft || {})[i.user.id]) return reply(i, 'Your page 1 answers expired. Run /apply again.');
  const where = { report:'reports', appeal:'appeals-review', apply:'applications-review' }[kind];
  const ch = chanByWord(i.guild, where); if (!ch) return reply(i, 'Staff channel missing. Tell an admin.');
  const id = `${Date.now().toString(36)}`;
  let e;
  if (kind === 'report') e = emb('🚩 New report', null, RED).addFields({ name:'Reported', value:f('who') }, { name:'Where', value:f('where') }, { name:'What happened', value:f('what') }, ...(f('proof') ? [{ name:'Evidence', value:f('proof') }] : []));
  if (kind === 'appeal') e = emb('⚖️ New appeal', null, ORANGE).addFields({ name:'Punishment', value:f('what') }, { name:'Why change it', value:f('why') }, { name:'Next time', value:f('next') },
    { name:'Their record', value:`${activeWarnings(i.user.id).length} active warnings · ${DB.cases.filter(c => c.user === i.user.id).length} cases total` });
  if (kind === 'apply') {
    const joined = i.member.joinedTimestamp, a = { ...DB.applyDraft[i.user.id], ...Object.fromEntries(APPLY_Q2.map(([k]) => [k, f(k)])) };
    delete DB.applyDraft[i.user.id];
    e = emb('📝 Staff application', null, BLUE).addFields(
      ...[...APPLY_Q1, ...APPLY_Q2].map(([k, label]) => ({ name:label.slice(0, 256), value:(a[k] || '-').slice(0, 1024) })),
      { name:'Checks', value:`Joined server ${joined ? `<t:${Math.floor(joined / 1000)}:R>` : '?'} · account made <t:${Math.floor(i.user.createdTimestamp / 1000)}:R> · ${activeWarnings(i.user.id).length} active warnings · ${DB.cases.filter(c => c.user === i.user.id).length} cases · level ${levelFromXp(DB.xp[i.user.id] || 0).lvl}` });
  }
  e.setAuthor({ name:`${i.user.tag} (${i.user.id})`, iconURL:i.user.displayAvatarURL() }).setFooter({ text:`ID ${id} · open` });
  const ping = kind === 'report' ? roleByWord(i.guild, 'On Duty') : null;
  const msg = await ch.send({ content:ping ? `${ping}` : undefined, embeds:[e], components:[staffButtons(kind, id)], allowedMentions:{ roles:ping ? [ping.id] : [] } });
  DB[kind === 'apply' ? 'apps' : 'reports'][id] = { kind, user:i.user.id, msg:msg.id, ch:ch.id, at:Date.now(), status:'open' }; save();
  reply(i, { report:'✅ Report sent to staff. Thank you!', appeal:'✅ Appeal sent. Someone who didn\'t punish you will review it.', apply:'✅ Application sent! Management reviews them weekly. Good luck!' }[kind]);
}
async function onStaffButton(i) {
  const [act, kind, id, result] = i.customId.split(':');
  const need = kind === 'report' ? LV.trial : kind === 'appeal' ? LV.admin : LV.head;
  if (levelOf(i.member) < (act === 'claim' ? LV.trial : need)) return reply(i, `You need to be ${rankName(need)}+ for that.`);
  const rec = (DB.reports[id] || DB.apps[id]); if (!rec) return reply(i, 'I can\'t find that one any more.');
  const e = EmbedBuilder.from(i.message.embeds[0]);
  if (act === 'claim') {
    rec.claimedBy = i.user.id; save();
    e.setFooter({ text:`ID ${id} · claimed by ${i.user.tag}` });
    return i.update({ embeds:[e] });
  }
  rec.status = result === 'ok' ? 'approved' : 'denied'; rec.closedBy = i.user.id; save();
  const label = { report:{ ok:'✅ Resolved', no:'❌ No action' }, appeal:{ ok:'✅ Approved', no:'❌ Denied' }, apply:{ ok:'✅ Accepted', no:'❌ Denied' } }[kind][result];
  e.setColor(result === 'ok' ? GREEN : GREY).setFooter({ text:`ID ${id} · ${label} by ${i.user.tag}` });
  await i.update({ embeds:[e], components:[] });
  const u = await i.client.users.fetch(rec.user).catch(() => null);
  if (!u) return;
  if (kind === 'report') dm(u, emb('🚩 Your report', result === 'ok' ? 'Staff looked at your report and took action. Thanks for helping keep GameVault safe!' : 'Staff looked at your report and decided no action was needed this time. Thanks for reporting!', result === 'ok' ? GREEN : GREY));
  if (kind === 'appeal') dm(u, emb('⚖️ Your appeal', result === 'ok' ? 'Your appeal was **approved**. Staff will update your punishment.' : 'Your appeal was **denied**. You can appeal again in 30 days.', result === 'ok' ? GREEN : GREY));
  if (kind === 'apply') {
    if (result === 'ok') {
      const m = await i.guild.members.fetch(u.id).catch(() => null);
      for (const w of ['Staff Team', 'Helper']) { const r = roleByWord(i.guild, w); if (m && r) await m.roles.add(r).catch(() => {}); }
      const sa = chanByWord(i.guild, 'staff-announcements'); if (sa && m) sa.send(`👋 Welcome ${m} to the staff team as 🤝 **Helper**! Start with #staff-handbook.`).catch(() => {});
      dm(u, emb('🎉 Application accepted!', 'Welcome to the GameVault staff team! You\'re now a **Helper**. Read #staff-handbook first.', GREEN));
    } else dm(u, emb('📝 Your staff application', 'Thanks for applying! We can\'t take you on right now. You\'re welcome to apply again in 30 days.', GREY));
  }
}

/* ── self roles ── */
const SELF = {
  'Pings':      ['Announcement Ping', 'Event Ping', 'Game Night Ping', 'Update Ping', 'Giveaway Ping', 'Looking to Play'],
  'Games':      ['Adventurer', 'Racer', 'Puzzler', 'Shooter', 'Builder'],
  'Platform':   ['PC', 'Mac', 'Mobile', 'Console'],
  'Region':     ['North America', 'Europe', 'Asia  Oceania'],
};
cmd(LV.admin, new SlashCommandBuilder().setName('rolemenu').setDescription('Post the self-role menus in this channel'),
async i => {
  const rows = [];
  for (const [group, words] of Object.entries(SELF)) {
    const opts = words.map(w => roleByWord(i.guild, w)).filter(Boolean).map(r => ({ label:r.name.slice(0, 100), value:r.id }));
    if (!opts.length) continue;
    rows.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('selfrole:' + group).setPlaceholder(`${group}: pick any`).setMinValues(0).setMaxValues(opts.length).addOptions(opts)));
  }
  if (!rows.length) return reply(i, 'No self-roles found. Run the server builder first.');
  await i.channel.send({ embeds:[emb('🎭 Pick your roles', 'Choose from the menus below. Picking again replaces your choices in that menu. Clear a menu to remove them all.')], components:rows.slice(0, 5) });
  reply(i, 'Role menus posted. ✅');
});
async function onSelfRole(i) {
  const group = i.customId.split(':')[1], ids = (SELF[group] || []).map(w => roleByWord(i.guild, w)).filter(Boolean).map(r => r.id);
  const want = new Set(i.values); const added = [], removed = [];
  for (const id of ids) {
    const has = i.member.roles.cache.has(id);
    if (want.has(id) && !has) { await i.member.roles.add(id).catch(() => {}); added.push(`<@&${id}>`); }
    if (!want.has(id) && has) { await i.member.roles.remove(id).catch(() => {}); removed.push(`<@&${id}>`); }
  }
  reply(i, [added.length && `Added ${added.join(' ')}`, removed.length && `Removed ${removed.join(' ')}`].filter(Boolean).join('\n') || 'No changes.');
}

/* ── info / fun (everyone) ── */
cmd(0, new SlashCommandBuilder().setName('play').setDescription('Get the GameVault link'),
i => reply(i, { embeds:[emb('🎮 Play GameVault', `Free 3D games, chat and multiplayer in your browser.\n${SITE}`)], components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setLabel('▶ Play now').setStyle(ButtonStyle.Link).setURL(SITE))] }, false));
cmd(0, new SlashCommandBuilder().setName('status').setDescription('Is the GameVault website up?'),
async i => {
  await i.deferReply();
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 20000);
    const r = await fetch(SITE + '/api/health', { signal:ctl.signal }); clearTimeout(t);
    const j = await r.json();
    i.editReply({ embeds:[emb('🟢 GameVault is online', `**${j.online}** playing now · **${j.members}** members\n${SITE}`, GREEN)] });
  } catch (_) { i.editReply({ embeds:[emb('😴 GameVault is waking up', `The free server sleeps when nobody's on. Open ${SITE} and give it about a minute.`, ORANGE)] }); }
});
cmd(0, new SlashCommandBuilder().setName('userinfo').setDescription('Info about a member').addUserOption(o => o.setName('user').setDescription('Who (default: you)')),
async i => {
  const u = i.options.getUser('user') || i.user, m = await i.guild.members.fetch(u.id).catch(() => null);
  const e = emb(u.tag, null).setThumbnail(u.displayAvatarURL()).addFields({ name:'Joined Discord', value:`<t:${Math.floor(u.createdTimestamp / 1000)}:R>`, inline:true });
  if (m) e.addFields({ name:'Joined server', value:`<t:${Math.floor(m.joinedTimestamp / 1000)}:R>`, inline:true }, { name:'Rank', value:rankName(levelOf(m)), inline:true },
    { name:'Roles', value:m.roles.cache.filter(r => r.id !== i.guild.id).sort((a, b) => b.position - a.position).map(r => `${r}`).slice(0, 20).join(' ') || 'None' });
  reply(i, { embeds:[e] }, false);
});
cmd(0, new SlashCommandBuilder().setName('serverinfo').setDescription('About this server'),
async i => {
  const g = i.guild;
  reply(i, { embeds:[emb(g.name, `▶️ ${SITE}`).setThumbnail(g.iconURL()).addFields({ name:'Members', value:`${g.memberCount}`, inline:true }, { name:'Channels', value:`${g.channels.cache.size}`, inline:true }, { name:'Roles', value:`${g.roles.cache.size}`, inline:true },
    { name:'Created', value:`<t:${Math.floor(g.createdTimestamp / 1000)}:D>`, inline:true }, { name:'Owner', value:`<@${g.ownerId}>`, inline:true }, { name:'Boosts', value:`${g.premiumSubscriptionCount || 0}`, inline:true })] }, false);
});
cmd(0, new SlashCommandBuilder().setName('avatar').setDescription('Show someone\'s avatar').addUserOption(o => o.setName('user').setDescription('Who')),
i => { const u = i.options.getUser('user') || i.user; reply(i, { embeds:[emb(u.tag, null).setImage(u.displayAvatarURL({ size:512 }))] }, false); });
cmd(0, new SlashCommandBuilder().setName('rank').setDescription('Your chat level').addUserOption(o => o.setName('user').setDescription('Who')),
i => {
  const u = i.options.getUser('user') || i.user, xp = DB.xp[u.id] || 0, { lvl, into, need } = levelFromXp(xp);
  const bar = '▰'.repeat(Math.round(into / need * 12)).padEnd(12, '▱');
  const pos = Object.entries(DB.xp).sort((a, b) => b[1] - a[1]).findIndex(([id]) => id === u.id) + 1;
  reply(i, { embeds:[emb(`📈 ${u.tag}`, `**Level ${lvl}** · ${xp} XP total\n${bar} ${into}/${need}\nServer rank: **#${pos || '-'}**`).setThumbnail(u.displayAvatarURL())] }, false);
});
cmd(0, new SlashCommandBuilder().setName('leaderboard').setDescription('Top chatters'),
i => {
  const top = Object.entries(DB.xp).sort((a, b) => b[1] - a[1]).slice(0, 10);
  reply(i, { embeds:[emb('🏆 Leaderboard', top.map(([id, x], n) => `${['🥇', '🥈', '🥉'][n] || `**${n + 1}.**`} <@${id}> · Level ${levelFromXp(x).lvl} (${x} XP)`).join('\n') || 'Nobody yet. Start chatting!')] }, false);
});
cmd(0, new SlashCommandBuilder().setName('help').setDescription('Commands you can use'),
i => {
  const lvl = levelOf(i.member), groups = {};
  for (const c of C) if (c.need <= lvl) (groups[c.need ? `${rankName(c.need)}+` : 'Everyone'] ||= []).push(`\`/${c.data.name}\` ${c.data.description}`);
  const e = emb('📖 GameVault Bot commands', `Your rank: **${rankName(lvl)}**`);
  for (const [k, v] of Object.entries(groups)) e.addFields({ name:k, value:v.join('\n').slice(0, 1024) });
  reply(i, { embeds:[e] });
});


/* ── more staff tools ── */
cmd(LV.head, new SlashCommandBuilder().setName('role').setDescription('Give or take a role')
  .addUserOption(user).addRoleOption(o => o.setName('role').setDescription('Which role').setRequired(true)).addBooleanOption(o => o.setName('remove').setDescription('Take it away instead')),
async i => {
  const m = await i.guild.members.fetch(i.options.getUser('user').id).catch(() => null), role = i.options.getRole('role');
  if (!m) return reply(i, 'They aren\'t in the server.');
  if (role.managed || role.id === i.guild.id) return reply(i, 'That role can\'t be given by hand.');
  if (role.position >= i.member.roles.highest.position && i.user.id !== i.guild.ownerId) return reply(i, 'That role is at or above your highest role.');
  if (RANKS.some(r => strip(role.name) === r.word.toLowerCase())) return reply(i, 'Use /promote or /demote for staff ranks.');
  const rm = i.options.getBoolean('remove'); await (rm ? m.roles.remove(role) : m.roles.add(role));
  addCase(i.guild, 'note', m.id, i.user.id, `${rm ? 'Removed' : 'Gave'} role ${role.name}`);
  reply(i, `${rm ? '➖ Took' : '➕ Gave'} ${role} ${rm ? 'from' : 'to'} ${m}.`);
});
cmd(LV.admin, new SlashCommandBuilder().setName('clearwarnings').setDescription('Remove ALL of someone\'s warnings').addUserOption(user).addStringOption(o => reason(o, true)),
async i => {
  const u = i.options.getUser('user'); let n = 0;
  for (const c of DB.cases) if (c.user === u.id && c.action === 'warn' && !c.removed) { c.removed = true; n++; }
  save(); const c = addCase(i.guild, 'unwarn', u.id, i.user.id, `Cleared ${n} warnings. ${i.options.getString('reason')}`);
  reply(i, `🧽 Cleared ${n} warnings for ${u.tag}. Case #${c.id}.`);
});
cmd(LV.trial, new SlashCommandBuilder().setName('modstats').setDescription('Moderation numbers for a staff member').addUserOption(o => o.setName('user').setDescription('Who (default: you)')),
i => {
  const u = i.options.getUser('user') || i.user, all = DB.cases.filter(c => c.by === u.id), week = all.filter(c => c.at > Date.now() - 7 * 864e5), month = all.filter(c => c.at > Date.now() - 30 * 864e5);
  const by = l => ['warn', 'timeout', 'kick', 'ban'].map(a => `${a}: **${l.filter(c => c.action === a).length}**`).join(' · ');
  reply(i, { embeds:[emb(`📊 Mod stats: ${u.tag}`, `**7 days:** ${week.length} actions\n${by(week)}\n\n**30 days:** ${month.length}\n${by(month)}\n\n**All time:** ${all.length}\nShift minutes: ${(DB.dutyTotal || {})[u.id] || 0}`)] });
});
cmd(LV.mod, new SlashCommandBuilder().setName('dm').setDescription('Send a member an official DM from staff (logged)').addUserOption(user).addStringOption(o => o.setName('message').setDescription('What to say').setRequired(true).setMaxLength(1500)),
async i => {
  const u = i.options.getUser('user'), text = i.options.getString('message');
  const ok = await dm(u, emb('📬 Message from GameVault staff', text).setFooter({ text:`Sent by ${i.user.tag}` }));
  const log = chanByWord(i.guild, 'mod-log'); if (log) log.send({ embeds:[emb('📬 Staff DM', `${i.user} → ${u}\n> ${text.slice(0, 500)}`, GREY)] }).catch(() => {});
  reply(i, ok ? `📬 Sent to ${u.tag}.` : '❌ Their DMs are closed.');
});
cmd(LV.mod, new SlashCommandBuilder().setName('voicekick').setDescription('Disconnect someone from voice').addUserOption(user),
async i => { const m = await i.guild.members.fetch(i.options.getUser('user').id); const bad = canActOn(i, m); if (bad) return reply(i, bad); if (!m.voice.channel) return reply(i, 'They aren\'t in voice.'); await m.voice.disconnect(); reply(i, `🔇 Disconnected ${m} from voice.`); });

/* ── events ── */
cmd(LV.mod, new SlashCommandBuilder().setName('poll').setDescription('Start a poll')
  .addStringOption(o => o.setName('question').setDescription('The question').setRequired(true).setMaxLength(300))
  .addStringOption(o => o.setName('options').setDescription('Answers separated by ; (2-10)').setRequired(true))
  .addIntegerOption(o => o.setName('hours').setDescription('How long (1-168, default 24)').setMinValue(1).setMaxValue(168))
  .addBooleanOption(o => o.setName('multiple').setDescription('Allow picking more than one'))
  .addChannelOption(o => o.setName('channel').setDescription('Where (default: #polls)').addChannelTypes(ChannelType.GuildText)),
async i => {
  const answers = i.options.getString('options').split(';').map(s => s.trim()).filter(Boolean).slice(0, 10);
  if (answers.length < 2) return reply(i, 'Give at least 2 options separated by ;');
  const ch = i.options.getChannel('channel') || chanByWord(i.guild, 'polls') || i.channel;
  await ch.send({ poll:{ question:{ text:i.options.getString('question') }, answers:answers.map(t => ({ text:t.slice(0, 55) })), duration:i.options.getInteger('hours') || 24, allowMultiselect:!!i.options.getBoolean('multiple') } });
  reply(i, `🗳️ Poll posted in ${ch}.`);
});

function nextNY(dayOffset, hour) {
  const now = new Date(), d = new Date(now.getTime() + dayOffset * 864e5);
  const ny = new Date(d.toLocaleString('en-US', { timeZone:'America/New_York' })), off = d.getTime() - ny.getTime();
  ny.setHours(hour, 0, 0, 0); return new Date(ny.getTime() + off);
}
cmd(LV.mod, new SlashCommandBuilder().setName('gamenight').setDescription('Schedule a game night with sign-ups')
  .addIntegerOption(o => o.setName('days_from_now').setDescription('0 = today, 1 = tomorrow…').setRequired(true).setMinValue(0).setMaxValue(30))
  .addIntegerOption(o => o.setName('hour').setDescription('Hour in New York time, 0-23 (20 = 8pm)').setRequired(true).setMinValue(0).setMaxValue(23))
  .addStringOption(o => o.setName('world').setDescription('Which GameVault game/world').setMaxLength(80)),
async i => {
  const when = nextNY(i.options.getInteger('days_from_now'), i.options.getInteger('hour'));
  if (when < new Date()) return reply(i, 'That time has already passed today. Pick a later hour or another day.');
  const world = i.options.getString('world') || 'Any world', stage = i.guild.channels.cache.find(c => c.type === ChannelType.GuildVoice && strip(c.name).includes('game night'));
  let ev = null;
  try { ev = await i.guild.scheduledEvents.create({ name:`🕹️ Game Night: ${world}`, scheduledStartTime:when, privacyLevel:2, entityType:stage ? 2 : 3, channel:stage || undefined, entityMetadata:stage ? undefined : { location:SITE }, scheduledEndTime:stage ? undefined : new Date(when.getTime() + 2 * 3600e3), description:`Play ${world} together on GameVault! ${SITE}` }); } catch (_) {}
  const ch = chanByWord(i.guild, 'game-night') || i.channel, ping = roleByWord(i.guild, 'Game Night Ping');
  const id = Date.now().toString(36); (DB.rsvp ||= {})[id] = [];
  await ch.send({ content:ping ? `${ping}` : undefined, allowedMentions:{ roles:ping ? [ping.id] : [] },
    embeds:[emb(`🕹️ Game Night: ${world}`, `**When:** <t:${Math.floor(when / 1000)}:F> (<t:${Math.floor(when / 1000)}:R>)\n**Where:** ${stage ? stage.toString() : 'voice'} + ${SITE}\n${ev ? `[Event page](${ev.url})` : ''}\n\n**Going (0):** nobody yet`, 0xFF5CA8)],
    components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`rsvp:${id}`).setLabel('I\'m in').setEmoji('🙋').setStyle(ButtonStyle.Success), new ButtonBuilder().setLabel('Play').setStyle(ButtonStyle.Link).setURL(SITE))] });
  save(); reply(i, `🕹️ Game night posted in ${ch}.`);
});

cmd(LV.mod, new SlashCommandBuilder().setName('giveaway').setDescription('Giveaways')
  .addSubcommand(s => s.setName('start').setDescription('Start a giveaway').addStringOption(o => o.setName('prize').setDescription('Prize').setRequired(true).setMaxLength(200))
    .addStringOption(o => o.setName('length').setDescription('e.g. 30m, 2h, 3d').setRequired(true)).addIntegerOption(o => o.setName('winners').setDescription('How many winners (default 1)').setMinValue(1).setMaxValue(20)))
  .addSubcommand(s => s.setName('end').setDescription('End one now').addStringOption(o => o.setName('message_id').setDescription('Giveaway message ID').setRequired(true)))
  .addSubcommand(s => s.setName('reroll').setDescription('Pick new winners').addStringOption(o => o.setName('message_id').setDescription('Giveaway message ID').setRequired(true))),
async i => {
  const sub = i.options.getSubcommand(); DB.giveaways ||= {};
  if (sub === 'start') {
    const ms = parseDuration(i.options.getString('length')); if (!ms || ms < 60000) return reply(i, 'Length like `30m`, `2h` or `3d` (at least 1 minute).');
    const ch = chanByWord(i.guild, 'giveaways') || i.channel, ping = roleByWord(i.guild, 'Giveaway Ping'), end = Date.now() + ms, winners = i.options.getInteger('winners') || 1;
    const msg = await ch.send({ content:ping ? `${ping}` : undefined, allowedMentions:{ roles:ping ? [ping.id] : [] }, embeds:[gwEmbed(i.options.getString('prize'), end, winners, 0, i.user.id)],
      components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('gw').setLabel('Enter').setEmoji('🎉').setStyle(ButtonStyle.Primary))] });
    DB.giveaways[msg.id] = { ch:ch.id, guild:i.guild.id, prize:i.options.getString('prize'), end, winners, host:i.user.id, entries:[], done:false };
    save(); scheduleGiveaway(i.client, msg.id); return reply(i, `🎉 Giveaway started in ${ch}.`);
  }
  const g = DB.giveaways[i.options.getString('message_id').replace(/\D/g, '')]; if (!g) return reply(i, 'No giveaway with that message ID.');
  await endGiveaway(i.client, i.options.getString('message_id').replace(/\D/g, ''), sub === 'reroll');
  reply(i, sub === 'reroll' ? '🔁 Rerolled.' : '⏹️ Ended.');
});
const gwEmbed = (prize, end, winners, n, host) => emb(`🎁 ${prize}`, `Click **🎉 Enter** to join!\nEnds <t:${Math.floor(end / 1000)}:R> (<t:${Math.floor(end / 1000)}:f>)\nWinners: **${winners}** · Entries: **${n}**\nHosted by <@${host}>`, 0xF8C471);
const gwTimers = {};
function scheduleGiveaway(client, id) {
  const g = DB.giveaways[id]; if (!g || g.done) return;
  clearTimeout(gwTimers[id]);
  const wait = g.end - Date.now();
  gwTimers[id] = setTimeout(() => wait > 2 ** 31 - 1 ? scheduleGiveaway(client, id) : endGiveaway(client, id), Math.max(0, Math.min(wait, 2 ** 31 - 1)));
}
async function endGiveaway(client, id, reroll = false) {
  if (STANDBY) return setTimeout(() => endGiveaway(client, id, reroll), 60000);   // the active copy ends it
  const g = DB.giveaways[id]; if (!g) return; clearTimeout(gwTimers[id]);
  const ch = await client.channels.fetch(g.ch).catch(() => null); if (!ch) return;
  const pool = [...g.entries], won = [];
  while (pool.length && won.length < g.winners) won.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  g.done = true; g.won = won; save();
  const msg = await ch.messages.fetch(id).catch(() => null);
  if (msg) await msg.edit({ embeds:[emb(`🎁 ${g.prize}`, `**Ended.** Entries: ${g.entries.length}\nWinner${won.length === 1 ? '' : 's'}: ${won.map(w => `<@${w}>`).join(', ') || 'nobody entered 😢'}`, GREY)], components:[] }).catch(() => {});
  if (won.length) {
    await ch.send({ content:`🎉 ${reroll ? 'New winner' : 'Congrats'} ${won.map(w => `<@${w}>`).join(', ')}! You won **${g.prize}**.`, reply:msg ? { messageReference:id, failIfNotExists:false } : undefined });
    const wch = chanByWord(ch.guild, 'winners'); if (wch && wch.id !== ch.id) wch.send(`🎁 **${g.prize}** → ${won.map(w => `<@${w}>`).join(', ')}`).catch(() => {});
    const wr = roleByWord(ch.guild, 'Giveaway Winner');
    for (const w of won) { const m = await ch.guild.members.fetch(w).catch(() => null); if (m && wr) m.roles.add(wr).catch(() => {}); }
  }
}

/* ── personal ── */
cmd(0, new SlashCommandBuilder().setName('remind').setDescription('DM yourself a reminder later')
  .addStringOption(o => o.setName('in').setDescription('e.g. 10m, 2h, 1d').setRequired(true)).addStringOption(o => o.setName('text').setDescription('Remind you of…').setRequired(true).setMaxLength(500)),
async i => {
  const ms = parseDuration(i.options.getString('in')); if (!ms || ms < 60000 || ms > 30 * 864e5) return reply(i, 'Pick between `1m` and `30d`.');
  (DB.reminders ||= []).push({ id:Date.now().toString(36), user:i.user.id, at:Date.now() + ms, text:i.options.getString('text') }); save(); scheduleReminders(i.client);
  reply(i, `⏰ I'll DM you <t:${Math.floor((Date.now() + ms) / 1000)}:R>.`);
});
let remTimer = null;
function scheduleReminders(client) {
  clearTimeout(remTimer); DB.reminders ||= [];
  if (STANDBY) { remTimer = setTimeout(() => scheduleReminders(client), 60000); return; }
  const due = DB.reminders.filter(r => r.at <= Date.now());
  for (const r of due) client.users.fetch(r.user).then(u => dm(u, emb('⏰ Reminder', r.text, BLUE))).catch(() => {});
  if (due.length) { DB.reminders = DB.reminders.filter(r => r.at > Date.now()); save(); }
  const next = Math.min(...DB.reminders.map(r => r.at), Date.now() + 3600e3);
  remTimer = setTimeout(() => scheduleReminders(client), Math.max(1000, next - Date.now()));
}
cmd(0, new SlashCommandBuilder().setName('afk').setDescription('Set an AFK message (cleared when you next chat)').addStringOption(o => o.setName('reason').setDescription('Why').setMaxLength(200)),
i => { (DB.afk ||= {})[i.user.id] = { reason:i.options.getString('reason') || 'AFK', at:Date.now() }; save(); reply(i, `💤 You're AFK: ${DB.afk[i.user.id].reason}`); });

/* ── fun ── */
cmd(0, new SlashCommandBuilder().setName('coinflip').setDescription('Flip a coin'), i => reply(i, Math.random() < .5 ? '🪙 **Heads!**' : '🪙 **Tails!**', false));
cmd(0, new SlashCommandBuilder().setName('roll').setDescription('Roll dice').addStringOption(o => o.setName('dice').setDescription('e.g. d6, 2d20 (default d6)')),
i => {
  const m = (i.options.getString('dice') || 'd6').toLowerCase().match(/^(\d{0,2})d(\d{1,4})$/); if (!m) return reply(i, 'Use something like `d6` or `2d20`.');
  const n = Math.min(+m[1] || 1, 20), sides = Math.max(2, +m[2]), r = Array.from({ length:n }, () => 1 + Math.floor(Math.random() * sides));
  reply(i, `🎲 ${r.join(' + ')}${n > 1 ? ` = **${r.reduce((a, b) => a + b, 0)}**` : ''}`, false);
});
const BALL = ['Yes!', 'No.', 'Definitely.', 'Ask again later.', 'Very doubtful.', 'Without a doubt.', 'Maybe…', 'Not a chance.', 'Signs point to yes.', 'My sources say no.', 'It is certain.', 'Better not tell you now.'];
cmd(0, new SlashCommandBuilder().setName('8ball').setDescription('Ask the magic 8-ball').addStringOption(o => o.setName('question').setDescription('Your question').setRequired(true)),
i => reply(i, `🎱 *${i.options.getString('question')}*\n**${BALL[Math.floor(Math.random() * BALL.length)]}**`, false));
cmd(0, new SlashCommandBuilder().setName('ping').setDescription('Bot speed and uptime'),
i => reply(i, `🏓 Pong! ${Math.round(i.client.ws.ping)} ms · online for ${fmtDur(process.uptime() * 1000)}`, false));

/* Dyno (moderation), Appy (applications) and Tickety (tickets) handle these, so they're switched off here */
/* ── staff training: Trial (Helper → Trial Moderator), Ride Along (Trial Moderator → Moderator), optional Admin Training (Head Moderator → Admin)
   Panel in #training-request, or /request-training. Requests go to #training-requests (Head Moderators+, or Superadmins+ for Admin Training). */
// every new training request pings the host rank AND @Management Team
function trPings(g, hostRole) { return [roleByWord(g, hostRole), roleByWord(g, 'Management Team')].filter((r, k, a) => r && a.findIndex(x => x && x.id === r.id) === k); }
const TRAINING = {
  trial:      { label:'Helper Training',     emoji:'🎓', need:LV.helper, from:'Helper',          to:'Trial Moderator', host:LV.head,  hostRole:'Head Moderator', hostName:'Head Moderator+', what:'an assistance lesson with a Head Moderator+', aka:'Trial' },
  ridealong:  { label:'Trial Mod Training',  emoji:'🚓', need:LV.trial,  from:'Trial Moderator', to:'Moderator',       host:LV.head,  hostRole:'Head Moderator', hostName:'Head Moderator+', what:'shadowing a Head Moderator+ while they moderate', aka:'Ride Along' },
  headmod:    { label:'Mod Training',        emoji:'🧑‍⚖️', need:LV.mod,   from:'Moderator',       to:'Head Moderator',  host:LV.admin, hostRole:'Admin',          hostName:'Admin+',          what:'a leadership training with an Admin+' },
  admin:      { label:'Head Mod Training',   emoji:'🛡️', need:LV.head,   from:'Head Moderator',  to:'Admin',           host:LV.super, hostRole:'Superadmin',     hostName:'Superadmin+',     what:'a training session with a Superadmin+', optional:true },
  superadmin: { label:'Admin Training',      emoji:'⭐', need:LV.admin,  from:'Admin',           to:'Superadmin',      host:LV.co,    hostRole:'Co-Owner',       hostName:'Co-Owner+',       what:'a senior staff training with a Co-Owner+', optional:true },
  // team (division) tryouts: pass to get the team role
  t_support:  { label:'Support Team Tryout', emoji:'🛟', team:'Support Team', needMin:LV.helper, from:'Helper+', to:'Support Team', host:LV.head, hostRole:'Head Moderator', hostName:'Head Moderator+', what:'a support tryout with a Head Moderator+' },
  t_appeals:  { label:'Appeals Team Tryout', emoji:'⚖️', team:'Appeals Team', needMin:LV.mod,    from:'Moderator+', to:'Appeals Team', host:LV.admin, hostRole:'Admin', hostName:'Admin+', what:'an appeals tryout with an Admin+' },
  t_events:   { label:'Events Team Tryout',  emoji:'🎉', team:'Events Team',  needMin:0,         from:'Anyone', to:'Events Team', host:LV.head, hostRole:'Head Moderator', hostName:'Head Moderator+', what:'an events tryout with a Head Moderator+' },
  t_media:    { label:'Media Team Tryout',   emoji:'📸', team:'Media Team',   needMin:0,         from:'Anyone', to:'Media Team',  host:LV.head, hostRole:'Head Moderator', hostName:'Head Moderator+', what:'a media tryout with a Head Moderator+' },
};
// management: one training per management role. Named after the role that takes it (Deputy Community Manager Training → Community Manager).
const MGMT_TR = [['mt', 'Management Team', '👔', null, 1], ['dcm', 'Deputy Community Manager', '🌐', 'mt', 2], ['cm', 'Community Manager', '🌐', 'dcm', 3], ['dsm', 'Deputy Staff Manager', '📋', 'mt', 4],
  ['sm', 'Staff Manager', '📋', 'dsm', 5], ['hos', 'Head of Staff', '🧭', 'sm', 6], ['shos', 'Senior Head of Staff', '🧭', 'hos', 7], ['vp', 'Vice President', '🕴️', 'shos', 8], ['svp', 'Senior Vice President', '🕴️', 'vp', 9],
  ['pres', 'President', '🕴️', 'svp', 10], ['chair', 'Chairman', '🕴️', 'pres', 11], ['dir', 'Directive', '🔱', 'chair', 12]];
const MGMT_WORD = Object.fromEntries(MGMT_TR.map(d => [d[0], d[1]]));
for (const [k, word, icon, prev, ml] of MGMT_TR) {
  if (k === 'pres' || k === 'chair') continue;   // President and Chairman are appointed, not trained
  const exec = ml >= 8, pw = prev ? MGMT_WORD[prev] : null;
  TRAINING['m_' + k] = { label:pw ? `${pw} Training${k === 'dcm' ? ' (Community)' : k === 'dsm' ? ' (Staff)' : ''}` : 'Management Tryout', emoji:icon, mgmt:k, ml, exec, prevWord:pw, from:pw || 'Moderator+', to:word,
    host:k === 'dir' ? LV.co : exec ? LV.owner : LV.co, hostRole:k === 'dir' ? 'Co-Owner' : exec ? 'Owner' : 'Management Team', hostName:k === 'dir' ? 'Co-Owner+' : exec ? 'Owner' : 'higher manager or Co-Owner+',
    what:exec ? 'an executive panel (3+ people) with the Owners' : 'a management training with a higher manager' };
}
// Management Board training: management members and Superadmins get a seat on the board. Co-Owners+ run it, 5+ people.
TRAINING.m_board = { label:'Management Board Training', emoji:'⚖️', board:true, exec:true, minPeople:5, from:'Management or Superadmin', to:'Management Board', host:LV.co, hostRole:'Co-Owner', hostName:'Co-Owner+', what:'a Board panel (5+ people) run by a Co-Owner+' };
const trMinPeople = t => t ? (t.minPeople || (t.exec ? 3 : 0)) : 0;
const RANK_TR = ['trial', 'ridealong', 'headmod', 'admin', 'superadmin'], TEAM_TR = ['t_support', 't_appeals', 't_events', 't_media'];
const TR_RETAKE = 3 * 864e5, TR_EXPIRE = 7 * 864e5, TR_REMIND = 15 * 60e3;   // 3-day wait after "Not yet", requests close after 7 days, reminders 15 min before
const hasRoleWord = (m, word) => { const r = roleByWord(m.guild, word); return !!(r && m.roles.cache.has(r.id)); };
const mgmtTop = m => Math.max(0, ...MGMT_TR.filter(d => hasRoleWord(m, d[1])).map(d => d[4]));
function trElig(m, t) {   // can this member take this training?
  if (!m) return false;
  if (t.board) return levelOf(m) >= LV.helper && levelOf(m) < LV.co && !hasRoleWord(m, 'Management Board') && (mgmtTop(m) > 0 || levelOf(m) >= LV.super);
  if (t.team) return levelOf(m) >= t.needMin && !hasRoleWord(m, t.team);
  if (t.mgmt) { if (hasRoleWord(m, t.to)) return false; return t.prevWord ? hasRoleWord(m, t.prevWord) : levelOf(m) >= LV.mod && !mgmtTop(m); }
  return levelOf(m) === t.need;
}
const trCanHost = (m, t) => levelOf(m) >= t.host || (!!t.mgmt && !t.exec && mgmtTop(m) > t.ml);
const trNeedText = t => t.board ? '**management members and Superadmins** not already on the Management Board' : t.team ? (t.needMin ? `**${rankName(t.needMin)}s and above** not already in the ${t.team}` : `anyone not already in the ${t.team}`) : t.mgmt ? (t.prevWord ? `**${t.prevWord}** members` : '**Moderators+** who aren\'t in management yet') : `**${t.from}s**`;
const myRankTraining = m => RANK_TR.find(k => levelOf(m) === TRAINING[k].need) || null;
const roomName = x => 'ABC'.includes(x) ? `Interview Room ${x}` : `Room ${x} in the Training Wing`;
/* 🔰 Management Intern: made by the bot if it's missing (just under Management Team), and everyone with Management Team gets it too */
async function internRole(client) {
  for (const g of client.guilds.cache.values()) {
    const mt = g.roles.cache.find(r => strip(r.name) === 'management team');
    let mi = g.roles.cache.find(r => strip(r.name) === 'management intern');
    if (!mi) {
      mi = await g.roles.create({ name:'Management Intern', color:0xcbd5e1, hoist:false, mentionable:true, permissions:[], reason:'GameVault: Management Intern comes with Management Team' }).catch(e => { console.log(`Couldn't make the Management Intern role in ${g.name}: ${e.message}`); return null; });
      if (!mi) continue;
      if (mt) await mi.setPosition(Math.max(1, mt.position - 1)).catch(e => console.log(`Made Management Intern but couldn't move it under Management Team: ${e.message}`));
      console.log(`🔰 Made the Management Intern role in ${g.name}.`);
    }
    if (!mt) continue;
    await g.members.fetch().catch(() => {});
    let n = 0; for (const m of mt.members.values()) if (!m.roles.cache.has(mi.id)) { await m.roles.add(mi, 'Management Team comes with Management Intern').then(() => n++).catch(() => {}); }
    if (n) console.log(`🔰 Gave Management Intern to ${n} Management Team member(s) in ${g.name}.`);
  }
}
async function trPromote(g, m, t) {   // gives the Discord role for passing t; returns an error text or ''
  const role = roleByWord(g, t.to); if (!role) return `No **${t.to}** role found.`;
  if (t.team || t.board) { await m.roles.add(role).catch(() => {}); return ''; }
  if (t.mgmt) {
    if (t.prevWord && t.prevWord !== 'Management Team') { const pr = roleByWord(g, t.prevWord); if (pr && m.roles.cache.has(pr.id)) await m.roles.remove(pr).catch(() => {}); }
    await m.roles.add(role).catch(() => {}); for (const w of ['Management Team', 'Management Intern']) { const r2 = roleByWord(g, w); if (r2) await m.roles.add(r2).catch(() => {}); }   // Management Team comes with Management Intern
    return '';
  }
  for (const x of RANKS) { const rr = roleByWord(g, x.word); if (rr && m.roles.cache.has(rr.id)) await m.roles.remove(rr).catch(() => {}); }
  await m.roles.add(role); const staffRole = roleByWord(g, 'Staff Team'); if (staffRole) await m.roles.add(staffRole).catch(() => {});
  return '';
}
function trainingPanel() {
  const opt = k => { const t = TRAINING[k]; return { label:t.label.slice(0, 100), value:k, emoji:t.emoji, description:`${t.from} → ${t.to}${t.optional ? ' (optional)' : ''}`.slice(0, 100) }; };
  return {
    embeds:[emb('🎓 Staff training', 'Ready for the next step? Every training is named after the rank that takes it.\n\n' +
      '🙋 **Request my training** picks the one for your rank automatically. Or pick any training from the menus below.\n\n' +
      RANK_TR.map(k => { const t = TRAINING[k]; return `${t.emoji} **${t.label}**${t.aka ? ` (${t.aka})` : ''}${t.optional ? ' *(optional)*' : ''}: ${t.from}s → **${t.to}**`; }).join('\n') + '\n\n' +
      '🧩 **Team tryouts**: ' + TEAM_TR.map(k => `${TRAINING[k].emoji} ${TRAINING[k].team} (${TRAINING[k].from})`).join(' · ') + '\n\n' +
      '👔 **Management trainings**: one for every management role. Executive ones (VP, SVP, Directive) need **3+ people**. President and Chairman are appointed, not trained.\n⚖️ **Management Board Training**: management members and Superadmins → a seat on the Management Board. Run by Co-Owners+, needs **5+ people**.\n\n' +
      'Someone who runs that training will pick up your request and message you to set a time. You can also use `/request-training`.', BLUE)],
    components:[
      new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('tr:mine').setLabel('Request my training').setEmoji('🙋').setStyle(ButtonStyle.Primary)),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tr:pick').setPlaceholder('🎓 Rank trainings').addOptions(RANK_TR.map(opt))),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tr:pickt').setPlaceholder('🧩 Team tryouts').addOptions(TEAM_TR.map(opt))),
      new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('tr:pickm').setPlaceholder('👔 Management trainings').addOptions([...MGMT_TR.filter(d => TRAINING['m_' + d[0]]).map(d => opt('m_' + d[0])), opt('m_board')])),
    ],
  };
}
async function postTrainingPanel(g, force) {
  const ch = chanByWord(g, 'training-request'); if (!ch) return null;
  if (!force) {
    const recent = await ch.messages.fetch({ limit:25 }).catch(() => null);
    const old = recent && recent.find(m => m.author.id === g.client.user.id && m.components.some(r => r.components.some(c => /^tr:(open|mine|pick)/.test(c.customId || ''))));
    if (old) { await old.edit(trainingPanel()).catch(() => {}); return null; }   // keep the existing panel up to date
  }
  return ch.send(trainingPanel());
}
function startTraining(i, type) {
  if (!type) { type = myRankTraining(i.member); if (!type) return reply(i, `There's no rank training for **${rankName(levelOf(i.member))}**. Pick a 🧩 team tryout or a 👔 management training from the menus, or use \`/request-training\`.`); }
  const t = TRAINING[type]; if (!t) return reply(i, 'Unknown training type.');
  if (!trElig(i.member, t)) return reply(i, `🔒 ${t.emoji} **${t.label}** requests are for ${trNeedText(t)} only. You're **${rankName(levelOf(i.member))}**${t.mgmt ? (mgmtTop(i.member) ? ` (${MGMT_TR.filter(d => hasRoleWord(i.member, d[1])).map(d => d[1]).join(', ')})` : ', not in management') : ''}.`);
  const mine = HOOKS ? Object.values(HOOKS.db.training || {}).filter(r => r.discordId === i.user.id && r.type === type) : Object.values(DB.training ||= {}).filter(r => r.user === i.user.id && r.type === type);
  if (mine.some(r => r.status === 'open' || r.status === 'accepted')) return reply(i, `⏳ You already have a ${t.label} request waiting. A ${t.hostName} will get back to you.`);
  const lastNo = mine.filter(r => r.status === 'failed').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))[0];
  if (lastNo && Date.now() - (lastNo.doneAt || 0) < TR_RETAKE) return reply(i, `⏳ You can request **${t.label}** again <t:${Math.ceil(((lastNo.doneAt || 0) + TR_RETAKE) / 1000)}:R> (there's a 3-day wait after "Not yet"). Practise in the Training Center on the website meanwhile!`);
  return i.showModal(modal(`tr_m:${type}`, `Request: ${t.label}`.slice(0, 45), [
    ['avail', 'When are you free? (days, times, time zone)', false, true, 'e.g. Weekdays after 4pm EST'],
    ['ready', `Why are you ready for ${t.to}?`.slice(0, 45), true],
    ['notes', 'Anything else? (optional)', true, false],
  ]));
}
cmd(0, new SlashCommandBuilder().setName('request-training').setDescription('Request a training (leave type empty for your rank\'s training)')
  .addStringOption(o => o.setName('type').setDescription('Which training (empty = the one for your rank)').addChoices(...Object.entries(TRAINING).map(([k, t]) => ({ name:`${t.emoji} ${t.label} (${t.from} → ${t.to})`.slice(0, 100), value:k })))),
i => startTraining(i, i.options.getString('type')));
cmd(LV.head, new SlashCommandBuilder().setName('trainingpanel').setDescription('Post the staff training panel in #training-request'),
async i => { const m = await postTrainingPanel(i.guild, true); reply(i, m ? `Posted in ${m.channel}. ✅` : '❌ No #training-request channel found. Make a text channel called training-request (emoji in front is fine).'); });

const trButtons = (id, stage) => new ActionRowBuilder().addComponents(...(stage === 'open'
  ? [new ButtonBuilder().setCustomId(`tr:accept:${id}`).setLabel('Accept').setEmoji('✅').setStyle(ButtonStyle.Success),
     new ButtonBuilder().setCustomId(`tr:deny:${id}`).setLabel('Deny').setEmoji('❌').setStyle(ButtonStyle.Danger)]
  : [new ButtonBuilder().setCustomId(`tr:time:${id}`).setLabel('Set time').setEmoji('📅').setStyle(ButtonStyle.Primary),
     new ButtonBuilder().setCustomId(`tr:pass:${id}`).setLabel('Passed (promote)').setEmoji('🎉').setStyle(ButtonStyle.Success),
     new ButtonBuilder().setCustomId(`tr:fail:${id}`).setLabel('Not yet').setEmoji('📝').setStyle(ButtonStyle.Secondary)]));
async function trMessage(g, r) {
  const ch = g.channels.cache.get(r.ch); if (!ch) return null;
  return ch.messages.fetch(r.msg).catch(() => null);
}
async function onTraining(i) {
  if (HOOKS) return onTrainingShared(i);
  const f = k => { try { return i.fields.getTextInputValue(k); } catch (_) { return ''; } };
  let [act, a, b] = i.customId.split(':');
  if (act === 'tr_pm') {                                           // executive pass: the panel must have 3+ people
    const names = f('panel').split(/[,\n;]+|\s+and\s+/i).map(x => x.trim()).filter(Boolean);
    const r0 = (DB.training || {})[a], needN = trMinPeople(r0 && TRAINING[r0.type]) - 2 || 1;
    if (names.length < needN) return reply(i, `👥 This training needs **${needN + 2}+ people**: you, the trainee and at least **${needN} others** on the panel. Name them separated by commas.`); if (r0) r0.panel = names.slice(0, 10);
    act = 'tr'; b = a; a = 'pass';
  }
  if (act === 'tr' && a === 'open') return startTraining(i, b);
  if (act === 'tr' && a === 'mine') return startTraining(i, null);
  if (act === 'tr' && (a === 'pick' || a === 'pickm' || a === 'pickt')) return startTraining(i, i.values[0]);
  if (act === 'tr_m') {                                            // request form sent
    const t = TRAINING[a]; if (!t) return;
    const out = chanByWord(i.guild, 'training-requests');
    if (!out) return reply(i, '❌ Staff haven\'t set up #training-requests yet. Ask a Head Moderator.');
    DB.trNext = (DB.trNext || 0) + 1; const id = DB.trNext;
    const r = (DB.training ||= {})[id] = { id, type:a, user:i.user.id, at:Date.now(), status:'open', avail:f('avail'), ready:f('ready'), notes:f('notes') };
    const pings = trPings(i.guild, t.hostRole);
    const e = emb(`${t.emoji} ${t.label} request #${id}`, `${i.user} (**${t.mgmt ? (t.prevWord || rankName(levelOf(i.member))) : t.from}**) wants **${t.label}** to become **${t.to}**.${t.optional ? '\n*Optional training: they could also be promoted without it.*' : ''}`, BLUE)
      .addFields({ name:'🕒 Free', value:r.avail.slice(0, 1000) || '-' }, { name:'💬 Why they\'re ready', value:r.ready.slice(0, 1000) || '-' })
      .setThumbnail(i.user.displayAvatarURL()).setFooter({ text:`${t.hostName} can accept` });
    if (r.notes) e.addFields({ name:'📝 Notes', value:r.notes.slice(0, 1000) });
    const m = await out.send({ content:pings.length ? pings.join(' ') : undefined, embeds:[e], components:[trButtons(id, 'open')], allowedMentions:{ roles:pings.map(r => r.id) } });
    r.ch = m.channel.id; r.msg = m.id; save();
    return reply(i, `✅ Your ${t.label} request was sent! A ${t.hostName} will message you to set a time.`);
  }
  if (act === 'tr_dm') {                                           // deny / not-yet reason sent
    const r = (DB.training || {})[b]; if (!r) return reply(i, 'That request no longer exists.');
    const t = TRAINING[r.type], why = f('why'), failed = a === 'fail';
    r.status = failed ? 'failed' : 'denied'; r.doneAt = Date.now(); r.by = i.user.id; r.why = why; save();
    const m = await trMessage(i.guild, r);
    if (m) await m.edit({ embeds:[EmbedBuilder.from(m.embeds[0]).setColor(failed ? ORANGE : RED).addFields({ name:failed ? '📝 Not yet' : '❌ Denied', value:`By ${i.user}${why ? `\n> ${why.slice(0, 900)}` : ''}` })], components:[] }).catch(() => {});
    const u = await i.client.users.fetch(r.user).catch(() => null);
    if (u) dm(u, emb(failed ? `📝 ${t.label} result: not yet` : `❌ ${t.label} request denied`,
      (failed ? `You didn't pass your **${t.label}** this time, but you're close!` : `Your **${t.label}** request was denied.`) + (why ? `\n\n**Feedback:** ${why}` : '') + `\n\nYou can request again whenever you're ready.`, failed ? ORANGE : RED));
    if (failed) { const fm = await i.guild.members.fetch(r.user).catch(() => null); trPostResult(i.guild, { type:r.type, name:fm ? fm.displayName : (u ? u.username : 'Unknown'), discordId:r.user, result:'fail', trainer:i.member.displayName }).catch(() => {}); }
    return reply(i, failed ? '📝 Marked as not passed. They got your feedback by DM.' : '❌ Denied. They got your reason by DM.');
  }
  if (act === 'tr_tm') {                                           // trainer set the start time
    const r = (DB.training || {})[a]; if (!r || r.status !== 'accepted') return reply(i, 'That training isn\'t in progress.');
    const ms = parseDuration(f('when').replace(/^in\s+/i, '')); if (!ms || ms < 60e3 || ms > 14 * 864e5) return reply(i, 'Say how long until it starts, e.g. `30m`, `2h` or `1d` (max 14 days).');
    r.when = Date.now() + ms; r.reminded = ms <= TR_REMIND; save();
    const t = TRAINING[r.type], m = await trMessage(i.guild, r);
    if (m) await m.edit({ embeds:[EmbedBuilder.from(m.embeds[0]).spliceFields(0, 0).setFields(...(m.embeds[0].fields || []).filter(x => x.name !== '📅 Starts'), { name:'📅 Starts', value:`<t:${Math.floor(r.when / 1000)}:F> (<t:${Math.floor(r.when / 1000)}:R>)` })] }).catch(() => {});
    const u = await i.client.users.fetch(r.user).catch(() => null);
    if (u) dm(u, emb(`📅 ${t.label} time set`, `${i.user} will run your **${t.label}** <t:${Math.floor(r.when / 1000)}:F> (<t:${Math.floor(r.when / 1000)}:R>).${r.reminded ? '' : ' You\'ll get a reminder 15 minutes before.'}`, BLUE));
    return reply(i, `📅 Set for <t:${Math.floor(r.when / 1000)}:F>.${r.reminded ? '' : ' You both get a reminder 15 minutes before.'}`);
  }
  if (act !== 'tr') return;
  const r = (DB.training || {})[b]; if (!r) return reply(i, 'That request no longer exists.');
  const t = TRAINING[r.type];
  if (a === 'time') { if (r.status !== 'accepted') return reply(i, 'This request isn\'t in progress.'); if (r.trainer !== i.user.id && !trCanHost(i.member, t)) return reply(i, '🔒 Only the trainer can set the time.'); return i.showModal(modal(`tr_tm:${b}`, 'When does the training start?', [['when', 'In how long? (e.g. 30m, 2h, 1d)', false, true, '2h']])); }
  if (!trCanHost(i.member, t)) return reply(i, `🔒 Only a ${t.hostName} can handle ${t.label} requests.`);
  if (a === 'accept') {
    if (r.status !== 'open') return reply(i, 'Someone already picked this up.');
    r.status = 'accepted'; r.trainer = i.user.id; r.acceptedAt = Date.now(); save();
    await i.update({ embeds:[EmbedBuilder.from(i.message.embeds[0]).setColor(GREEN).addFields({ name:'✅ Accepted', value:`Trainer: ${i.user}` })], components:[trButtons(r.id, 'accepted')] });
    const u = await i.client.users.fetch(r.user).catch(() => null);
    if (u) dm(u, emb(`✅ ${t.label} accepted!`, `${i.user} will run your **${t.label}** and will message you to set a time. Good luck!`, GREEN));
    return;
  }
  if (a === 'deny' || a === 'fail') {
    if (a === 'deny' && r.status !== 'open') return reply(i, 'This request was already handled.');
    if (a === 'fail' && r.status !== 'accepted') return reply(i, 'This request isn\'t in progress.');
    return i.showModal(modal(`tr_dm:${a}:${r.id}`, a === 'deny' ? 'Deny request' : 'Not passed yet', [['why', a === 'deny' ? 'Reason (sent to them)' : 'Feedback (sent to them)', true, false]]));
  }
  if (a === 'pass' && t.exec && !i.isModalSubmit()) {
    if (r.status !== 'accepted') return reply(i, 'This request isn\'t in progress.');
    return i.showModal(modal(`tr_pm:${r.id}`, `${t.label}: ${trMinPeople(t)}+ people`.slice(0, 45), [['panel', `Who else was on the panel? (${trMinPeople(t) - 2}+ names)`, true, true, 'e.g. Alex, Sam, Jo']]));
  }
  if (a === 'pass') {
    if (r.status !== 'accepted') return reply(i, 'This request isn\'t in progress.');
    const m = await i.guild.members.fetch(r.user).catch(() => null); if (!m) return reply(i, 'They aren\'t in the server any more.');
    if (!trElig(m, t)) return reply(i, `They're not ${t.mgmt ? (t.prevWord || 'eligible') : t.from} any more, so I didn't change their roles.`);
    const next = { word:t.to }, perr = await trPromote(i.guild, m, t);
    if (perr) return reply(i, '❌ ' + perr);
    r.status = 'passed'; r.doneAt = Date.now(); r.by = i.user.id; save();
    await i.update({ embeds:[EmbedBuilder.from(i.message.embeds[0]).setColor(GREEN).addFields({ name:'🎉 Passed', value:`Promoted to **${next.word}** by ${i.user}${r.panel ? `\nPanel: ${r.panel.join(', ')}` : ''}` })], components:[] });
    const pc = chanByWord(i.guild, 'promotions'); if (pc) pc.send({ embeds:[emb('📈 Promotion', `📈 ${m} passed their **${t.label}** and is now **${next.word}**!\nTrainer: ${i.user}`, GREEN)] }).catch(() => {});
    const sa = chanByWord(i.guild, 'staff-announcements'); if (sa) sa.send(`🎉 Congrats ${m} on passing your ${t.label} and becoming **${next.word}**!`).catch(() => {});
    dm(m.user, emb(`🎉 You passed your ${t.label}!`, `You're now **${next.word}** in GameVault. Check #staff-handbook for your new duties.`, GREEN));
    trPostResult(i.guild, { type:r.type, name:m.displayName, discordId:m.id, result:'pass', trainer:i.member.displayName, panel:r.panel || null }).catch(() => {});
  }
}

// bot on a PC: 15-minute reminders and closing requests nobody picked up in 7 days
async function trTickLocal(client) {
  if (STANDBY) return;
  const g = client.guilds.cache.first(); if (!g) return; let changed = false; const now = Date.now();
  for (const r of Object.values(DB.training || {})) {
    const t = TRAINING[r.type]; if (!t) continue;
    if (r.status === 'open' && now - (r.at || now) > TR_EXPIRE) {
      r.status = 'expired'; r.doneAt = now; changed = true;
      const m = await trMessage(g, r); if (m) await m.edit({ embeds:[EmbedBuilder.from(m.embeds[0]).setColor(GREY).addFields({ name:'⌛ Expired', value:'Nobody picked it up in 7 days.' })], components:[] }).catch(() => {});
      const u = await client.users.fetch(r.user).catch(() => null);
      if (u) dm(u, emb(`⌛ ${t.label} request closed`, `Nobody picked up your **${t.label}** request in 7 days, sorry! Request it again whenever you're ready.`, GREY));
    }
    if (r.status === 'accepted' && r.when && !r.reminded && now >= r.when - TR_REMIND && now < r.when + 30 * 60e3) {
      r.reminded = true; changed = true;
      for (const id of [r.user, r.trainer]) { const u = id && await client.users.fetch(id).catch(() => null); if (u) dm(u, emb(`⏰ ${t.label} starts soon`, `**${t.label}** #${r.id} starts <t:${Math.floor(r.when / 1000)}:R>. ${id === r.trainer ? `Your trainee: <@${r.user}>.` : `Your trainer: <@${r.trainer}>.`}`, BLUE)); }
    }
  }
  if (changed) save();
}
// /trainer-stats: who ran the most trainings this month
function trainerStats() {
  const d = new Date(), since = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (HOOKS) return HOOKS.core.trStatsText(HOOKS.db);
  const by = {};
  for (const r of Object.values(DB.training || {})) if ((r.doneAt || 0) >= since && (r.status === 'passed' || r.status === 'failed') && r.trainer) { const x = by[r.trainer] || (by[r.trainer] = { p:0, n:0 }); r.status === 'passed' ? x.p++ : x.n++; }
  const L = Object.entries(by).sort((a, b) => (b[1].p + b[1].n) - (a[1].p + a[1].n)).slice(0, 10);
  return '🏅 Top trainers this month\n' + (L.length ? L.map(([id, x], k) => `${['🥇', '🥈', '🥉'][k] || `${k + 1}.`} <@${id}>: ${x.p + x.n} (🎉 ${x.p} passed · 📝 ${x.n} not yet)`).join('\n') : 'No trainings finished yet this month.');
}
cmd(0, new SlashCommandBuilder().setName('trainer-stats').setDescription('Top trainers this month'), i => reply(i, { embeds:[emb('🏅 Trainer stats', trainerStats().replace(/^🏅 Top trainers this month\n/, ''), GREEN)], allowedMentions:{ parse:[] } }, false));

/* ── website sync: when the bot runs inside the GameVault server (Render), training and /link are shared with the site ── */
const SITE_TR = Object.fromEntries(Object.entries(TRAINING).map(([k, t]) => [k, { need:t.need, to:t.to, hostRole:t.hostRole }]));
const siteAcct = id => HOOKS && Object.values(HOOKS.db.accounts).find(a => a.discordId === String(id)) || null;
const SITE_LVL = { member:0, helper:0.3, trialmod:0.6, mod:1, headmod:1.5, admin:2, superadmin:3, coowner:4, owner:5 };
function sharedActor(i) {
  const a = siteAcct(i.user.id);
  const siteM = a && a.status === 'active' ? Math.max(0, ...(a.mgmt || []).map(k => (MGMT_TR.find(d => d[0] === k) || [0, 0, 0, 0, 0])[4])) : 0;
  return { name:a ? a.name : null, label:a ? a.name : (i.member && i.member.displayName) || i.user.username, siteLvl:a && a.status === 'active' ? SITE_LVL[a.rank] || 0 : 0, dLvl:levelOf(i.member), mtop:Math.max(siteM, i.member ? mgmtTop(i.member) : 0), discordId:i.user.id, discordTag:i.user.username };
}
function trEmbed(g, r) {
  const t = TRAINING[r.type], who = r.discordId ? `<@${r.discordId}>` : `**${r.user}**`;
  const e = emb(`${t.emoji} ${t.label} request #${r.id}`, `${who}${r.user && r.discordId ? ` (site: **${r.user}**)` : ''} wants **${t.label}** to become **${t.to}**.${t.optional ? '\n*Optional training: they could also be promoted without it.*' : ''}\n*Requested on ${r.src === 'site' ? 'the website' : 'Discord'}.*`,
    { open:BLUE, accepted:GREEN, passed:GREEN, failed:ORANGE, denied:RED, cancelled:GREY, expired:GREY }[r.status] || BLUE)
    .addFields({ name:'🕒 Free', value:(r.avail || '-').slice(0, 1000) }, { name:'💬 Why they\'re ready', value:(r.ready || '-').slice(0, 1000) })
    .setFooter({ text:`${t.hostName} can accept · on the website: /training accept ${r.id}` });
  if (r.notes) e.addFields({ name:'📝 Notes', value:r.notes.slice(0, 1000) });
  if (r.trainer) e.addFields({ name:'✅ Accepted', value:`Trainer: **${r.trainer}** · ${roomName(r.room)} (Training Center)` });
  if (r.status === 'passed') e.addFields({ name:'🎉 Passed', value:`By **${r.by}** · promoted to **${t.to}**` });
  if (r.status === 'failed' || r.status === 'denied') e.addFields({ name:r.status === 'denied' ? '❌ Denied' : '📝 Not yet', value:`By **${r.by}**${r.why ? `\n> ${r.why.slice(0, 900)}` : ''}` });
  if (r.status === 'cancelled') e.addFields({ name:'🚫 Cancelled', value:`By **${r.by}**` });
  if (r.status === 'expired') e.addFields({ name:'⌛ Expired', value:'Nobody picked it up in 7 days.' });
  if (r.when && r.status === 'accepted') e.addFields({ name:'📅 Starts', value:`<t:${Math.floor(r.when / 1000)}:F> (<t:${Math.floor(r.when / 1000)}:R>)` });
  return e;
}
async function trSync(evt, r) {
  const g = BOT_CLIENT && BOT_CLIENT.guilds.cache.first(); if (!g) return;
  const t = TRAINING[r.type], st = SITE_TR[r.type];
  if (!t || !st) return;
  const comps = r.status === 'open' ? [trButtons(r.id, 'open')] : r.status === 'accepted' ? [trButtons(r.id, 'accepted')] : [];
  let m = r.msg ? await trMessage(g, r) : null;
  if (!m) {
    const out = chanByWord(g, 'training-requests'); if (!out) return;
    const pings = trPings(g, st.hostRole);
    m = await out.send({ content:pings.length ? pings.join(' ') : undefined, embeds:[trEmbed(g, r)], components:comps, allowedMentions:{ roles:pings.map(x => x.id) } }).catch(() => null);
    if (m) { r.ch = m.channel.id; r.msg = m.id; HOOKS.persist(); }
  } else await m.edit({ embeds:[trEmbed(g, r)], components:comps }).catch(() => {});
  const u = r.discordId && await BOT_CLIENT.users.fetch(r.discordId).catch(() => null);
  if (evt === 'accept' && u) dm(u, emb(`✅ ${t.label} accepted!`, `**${r.trainer}** will run your **${t.label}**. Meet them in **${roomName(r.room)}** at the Training Center on the website (type \`/tc\` in the site chat), or wait for them to message you.`, GREEN));
  const when = r.when ? `<t:${Math.floor(r.when / 1000)}:F> (<t:${Math.floor(r.when / 1000)}:R>)` : '';
  if (evt === 'schedule' && u) dm(u, emb(`📅 ${t.label} time set`, `**${r.trainer}** will run your **${t.label}** ${when}.${r.reminded ? '' : ' You\'ll get a reminder 15 minutes before.'}`, BLUE));
  if (evt === 'remind') {
    const tu = r.trainerDiscord && await BOT_CLIENT.users.fetch(r.trainerDiscord).catch(() => null);
    for (const x of [u, tu]) if (x) dm(x, emb(`⏰ ${t.label} starts soon`, `**${t.label}** #${r.id} starts ${when}. Meet in **${roomName(r.room)}** at the Training Center on ${SITE} (type \`/tc\` in the site chat).`, BLUE));
  }
  if (evt === 'expire' && u) dm(u, emb(`⌛ ${t.label} request closed`, `Nobody picked up your **${t.label}** request in 7 days, sorry! Request it again whenever you're ready.`, GREY));
  if ((evt === 'deny' || evt === 'fail') && u) dm(u, emb(evt === 'fail' ? `📝 ${t.label} result: not yet` : `❌ ${t.label} request denied`, (evt === 'fail' ? `You didn't pass your **${t.label}** this time, but you're close!` : `Your **${t.label}** request was denied.`) + (r.why ? `\n\n**Feedback:** ${r.why}` : '') + '\n\nYou can request again whenever you\'re ready.', evt === 'fail' ? ORANGE : RED));
  if ((evt === 'pass' || evt === 'fail') && u && r.card && r.card.length) dm(u, emb(`🎓 Your ${t.label} scorecard`, `${r.card.map(c => `${['✗', '〜', '✓'][c.s] || '•'} ${c.c}`).join('\n')}\n**Score ${r.card.reduce((n, c) => n + c.s, 0)}/${r.card.length * 2}**${r.why ? `\n💬 ${r.why}` : ''}\nRate your trainer on the website: \`/training rate ${r.id} 5\` (1–5 stars).`, BLUE));
  if (evt === 'pass' || evt === 'fail') trPostResult(g, { type:r.type, name:r.user || r.discordTag || 'Unknown', discordId:r.discordId, result:evt, trainer:r.by || r.trainer || '', score:cardScore(r.card), panel:r.panel || null }).catch(() => {});
  if (evt === 'pass') {
    let promoted = false;
    const mem = r.discordId && await g.members.fetch(r.discordId).catch(() => null);
    if (mem && trElig(mem, t)) promoted = !(await trPromote(g, mem, t).catch(() => 'error'));
    r.discordPromoted = promoted; HOOKS.persist();
    const who = mem ? `${mem}` : `**${r.user}**`;
    const pc = chanByWord(g, 'promotions'); if (pc) pc.send({ embeds:[emb('📈 Promotion', `📈 ${who} passed their **${t.label}** and is now **${t.to}**!\nTrainer: **${r.by}**`, GREEN)] }).catch(() => {});
    const sa = chanByWord(g, 'staff-announcements'); if (sa) sa.send({ content:`🎉 Congrats ${who} on passing your ${t.label} and becoming **${t.to}**!`, allowedMentions:{ parse:[] } }).catch(() => {});
    if (u) dm(u, emb(`🎉 You passed your ${t.label}!`, `You're now **${t.to}**${promoted ? ' on Discord' : ''}${r.sitePromoted ? ' and on the website' : ''}. Check #staff-handbook for your new duties.`, GREEN));
  }
}
/* live training sessions hosted on the website (/training host) */
const SEC_NAMES = { intro:'👋 Introduction', quiz:'📝 Rules quiz', practice:'🎯 Practice yard', situations:'🧭 Situations', interview:'🎤 Interview' };
async function sessSync(evt, s) {
  const g = BOT_CLIENT && BOT_CLIENT.guilds.cache.first(); if (!g) return;
  const out = chanByWord(g, 'training-requests'); if (!out) return;
  const t = s.type === 'all' ? { emoji:'🎓', label:'All Training' } : TRAINING[s.type], names = Object.keys(s.trainees || {});
  if (!t) return;   // website-only training types
  if (evt === 'session_start') {
    const tt = TRAINING[s.type], needWord = !tt ? null : tt.mgmt ? (tt.prevWord || 'Moderator') : (RANKS.find(x => x.lvl === tt.need) || {}).word, role = s.type === 'all' || !needWord ? null : roleByWord(g, needWord);
    const e = emb(`${t.emoji} ${t.label} session #${s.id} is live!`, `**${s.hostName}** is hosting a **${t.label}** ${s.mode === 'group' ? 'group session' : '1-on-1'} on the website right now.${s.type === 'all' ? '\nRooms: **A** Trial · **B** Ride Along · **C** Admin. Helpers, Trial Moderators and Head Moderators can join.' : ''}` +
      (s.mode === 'group' ? `\n\n**Want to join?** Sign in on the website and type \`/training join\` in the chat.` : names.length ? `\nTrainee: **${names.join(', ')}**` : '') +
      `\n\n**Sections:** ${Object.values(SEC_NAMES).join(' · ')}`, BLUE);
    return out.send({ content:s.mode === 'group' && role ? `${role}` : undefined, embeds:[e], allowedMentions:{ roles:s.mode === 'group' && role ? [role.id] : [] } }).catch(() => {});
  }
  if (evt === 'session_end' && !s.cancelled) for (const n of names) { const x = s.trainees[n]; if (x && (x.result === 'pass' || x.result === 'fail')) trPostResult(g, { type:s.type === 'all' ? (x.type || s.type) : s.type, label:t.label, name:n, discordId:x.discordId || null, result:x.result, trainer:s.hostName, score:cardScore(x.card), session:s.id }).catch(() => {}); }
  if (evt === 'session_end') {
    const lines = names.map(n => { const x = s.trainees[n]; return `${x.result === 'pass' ? '🎉' : x.result === 'fail' ? '📝' : '•'} **${n}**${x.result === 'pass' ? ' passed' : x.result === 'fail' ? ': not yet' : ''}`; });
    const e = emb(s.cancelled ? `🚫 ${t.label} session #${s.id} cancelled` : `🏁 ${t.label} session #${s.id} finished`,
      `Host: **${s.hostName}**${s.done && s.done.length ? `\nSections done: ${s.done.map(k => SEC_NAMES[k]).join(' · ')}` : ''}\n\n${lines.join('\n') || '*No trainees joined.*'}` + (s.cancelled ? '\n\nOpen requests went back to the waiting list.' : ''), s.cancelled ? GREY : GREEN);
    return out.send({ embeds:[e] }).catch(() => {});
  }
}
async function onTrainingShared(i) {
  const f = k => { try { return i.fields.getTextInputValue(k); } catch (_) { return ''; } };
  const [act, a, b] = i.customId.split(':');
  const db = HOOKS.db, core = HOOKS.core;
  if (act === 'tr' && a === 'open') return startTraining(i, b);
  if (act === 'tr' && a === 'mine') return startTraining(i, null);
  if (act === 'tr' && (a === 'pick' || a === 'pickm' || a === 'pickt')) return startTraining(i, i.values[0]);
  if (act === 'tr_m') {
    const site = siteAcct(i.user.id);
    const res = core.trCreate(db, { name:site ? site.name : null, discordId:i.user.id, discordTag:i.user.username }, a, { avail:f('avail'), ready:f('ready'), notes:f('notes') }, { checked:true, src:'discord' });
    HOOKS.persist();
    return reply(i, res.err ? '❌ ' + res.err : `✅ Your ${TRAINING[a].label} request was sent! A ${TRAINING[a].hostName} will message you to set a time.${site ? '' : '\n💡 Tip: link your website account with `/link` so a pass promotes you there too.'}`);
  }
  if (act === 'tr_dm') {
    const res = core.trAct(db, sharedActor(i), a, b, f('why')); HOOKS.persist();
    return reply(i, res.err ? '❌ ' + res.err : res.msg);
  }
  if (act === 'tr_tm') return siteDo(i, 'trainingCmd', { text:`time #${a} ${f('when')}` });
  if (act !== 'tr') return;
  if (a === 'time') return i.showModal(modal(`tr_tm:${b}`, 'When does the training start?', [['when', 'In how long? (e.g. 30m, 2h, 1d)', false, true, '2h']]));
  if (a === 'deny' || a === 'fail') return i.showModal(modal(`tr_dm:${a}:${b}`, a === 'deny' ? 'Deny request' : 'Not passed yet', [['why', a === 'deny' ? 'Reason (sent to them)' : 'Feedback (sent to them)', true, false]]));
  const res = core.trAct(db, sharedActor(i), a, b); HOOKS.persist();
  return reply(i, res.err ? '❌ ' + res.err : res.msg);
}
cmd(0, new SlashCommandBuilder().setName('verify').setDescription('Verify your GameVault website account (code goes to your website notifications)')
  .addStringOption(o => o.setName('username').setDescription('Your website username').setRequired(true).setMaxLength(20))
  .addStringOption(o => o.setName('code').setDescription('The 6-digit code from your website notifications').setMaxLength(6)),
async i => {
  const name = i.options.getString('username'), code = i.options.getString('code');
  if (!code) {
    const r = await vStart(i, name);
    if (r.err) return reply(i, '❌ ' + r.err);
    return reply(i, `🔐 I sent a **6-digit code** to the notifications of **${r.name}** on ${SITE} (the 🔔 bell).\n\nThen type here:\n\`/verify username:${r.name} code:123456\`\n\nThe code works for 30 minutes.`);
  }
  const r = await vFinish(i, code);
  return reply(i, r.err ? '❌ ' + r.err : `${r.msg}\nYour duty status, training and rank now sync between Discord and the website.`);
});
/* ── talking to the website when the bot runs on a PC instead of inside the website ──
   Every request is signed with the bot token (the website has the same token in DISCORD_TOKEN),
   so nobody else can use it. */
let API_TOKEN = '';
async function siteApi(op, args) {
  const body = JSON.stringify({ op, args, t:Date.now() });
  const sig = crypto.createHmac('sha256', API_TOKEN).update(body).digest('hex');
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 70000);   // a sleeping free server can take ~50s to wake up
  try {
    const r = await fetch(SITE + '/api/bot', { method:'POST', headers:{ 'Content-Type':'application/json', 'x-gv-sig':sig }, body, signal:ctl.signal });
    const j = await r.json().catch(() => null);
    if (r.status === 401) return { err:'The website and the bot have different tokens. Put the same bot token in DISCORD_TOKEN on Render.' };
    return j || { err:'The website gave an odd answer. Try again.' };
  } catch (e) { return { err:'The website didn\'t answer (it may be waking up). Try again in a minute.' }; }
  finally { clearTimeout(to); }
}
/* ════════════════ 📅 MEETINGS CHANNEL ════════════════
   Everything about GameVault meetings shows up in Discord on its own:
   • #meetings (all-staff meetings), #management-meetings and #board-meetings (only if those channels exist)
   • a card for every meeting with live RSVP counts and ✅ / 🤔 / ❌ buttons (uses your linked GameVault account)
   • a 15-minute reminder, a 🔴 "starting now" ping, and the minutes (present, decisions, action items, notes) when it ends
   • /meetings setup makes the channels, /meetings list shows what's coming, /meeting schedule books one from Discord */
const MEET_CH = { staff:'meetings', mgmt:'management-meetings', board:'board-meetings' };
const MEET_ROLE = { staff:'Staff Team', mgmt:'Management Team', board:'Management Board' };
const mts = (ms, f = 'F') => `<t:${Math.floor(ms / 1000)}:${f}>`;
const mcut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
async function meetFeed() {
  if (HOOKS) return { meetings:HOOKS.core.meetFeed(HOOKS.db) };
  return siteApi('meetFeed', {});
}
async function meetAct(i, op, args) {
  if (HOOKS) { const r = HOOKS.core.meetDiscord(HOOKS.db, i.user.id, op, args); HOOKS.persist(); return r; }
  return siteApi('meetAct', { discordId:i.user.id, op, args });
}
function meetCard(m) {
  const col = m.status === 'live' ? RED : m.status === 'scheduled' ? PURPLE : m.status === 'ended' ? GREEN : GREY;
  const st = m.status === 'live' ? '🔴 **LIVE NOW**, join in the Meeting Hall' : m.status === 'scheduled' ? `🗓️ Starts ${mts(m.when, 'R')}` : m.status === 'ended' ? '🏁 Ended' : '🚫 Cancelled';
  const names = a => a.length ? mcut(a.join(', '), 300) : '—';
  const e = emb(`📅 ${mcut(m.title, 200)}`, `${st}\n\n**When:** ${mts(m.when)} · ${m.dur} min\n**Who:** ${m.audLabel} (${m.invited} invited)\n**Host:** ${m.host}`, col)
    .addFields(
      { name:`✅ Going (${m.going.length})`, value:names(m.going), inline:true },
      { name:`🤔 Maybe (${m.maybe.length})`, value:names(m.maybe), inline:true },
      { name:`❌ Can't (${m.no.length})`, value:names(m.no), inline:true });
  if (m.agenda.length) e.addFields({ name:`📝 Agenda (${m.agenda.filter(a => a.done).length}/${m.agenda.length})`, value:mcut(m.agenda.map(a => `${a.done ? '☑️' : '▫️'} ${a.text}`).join('\n'), 1000) });
  e.addFields({ name:'How to join', value:`RSVP with the buttons below (your Discord must be linked: /verify), or in **📅 Meetings** on the staff panel.\nAt start time: open ${SITE} and type \`/meet\` in the chat for the 🏛️ Meeting Hall.` });
  e.setFooter({ text:`Meeting ${m.id}` });
  return e;
}
function meetButtons(m) {
  const open = m.status === 'scheduled' || m.status === 'live';
  const row = new ActionRowBuilder();
  if (m.status === 'scheduled') row.addComponents(
    new ButtonBuilder().setCustomId(`mt:rsvp:${m.id}:yes`).setLabel('Going').setEmoji('✅').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId(`mt:rsvp:${m.id}:maybe`).setLabel('Maybe').setEmoji('🤔').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`mt:rsvp:${m.id}:no`).setLabel('Can\'t make it').setEmoji('❌').setStyle(ButtonStyle.Danger));
  if (m.status === 'live') row.addComponents(new ButtonBuilder().setCustomId(`mt:here:${m.id}`).setLabel('Check in').setEmoji('🙋').setStyle(ButtonStyle.Success));
  if (open) row.addComponents(new ButtonBuilder().setLabel('Open GameVault').setStyle(ButtonStyle.Link).setURL(SITE));
  return row.components.length ? [row] : [];
}
function meetMinutes(m) {
  const e = emb(`🗒️ Minutes: ${mcut(m.title, 200)}`, `${mts(m.startedAt || m.when)} → ${mts(m.endedAt || Date.now(), 't')} · host **${m.host}**`, GREEN)
    .addFields({ name:`🙋 Present (${m.present.length})`, value:m.present.length ? mcut(m.present.join(', '), 1000) : 'Nobody checked in.' });
  if (m.agenda.length) e.addFields({ name:`📝 Agenda (${m.agenda.filter(a => a.done).length}/${m.agenda.length} done)`, value:mcut(m.agenda.map(a => `${a.done ? '☑️' : '▫️'} ${a.text}`).join('\n'), 1000) });
  e.addFields({ name:`✅ Decisions (${m.decisions.length})`, value:m.decisions.length ? mcut(m.decisions.map(d => `• ${d}`).join('\n'), 1000) : 'None recorded.' });
  e.addFields({ name:`📌 Action items (${m.actions.length})`, value:m.actions.length ? mcut(m.actions.map(a => `${a.done ? '☑️' : '▫️'} ${a.text}${a.who ? ` → **${a.who}**` : ''}`).join('\n'), 1000) : 'None.' });
  if (m.notes) e.addFields({ name:'Notes', value:mcut(m.notes, 1000) });
  return e;
}
const meetHash = m => JSON.stringify([m.title, m.when, m.dur, m.status, m.going, m.maybe, m.no, m.agenda, m.invited]);
let meetBusy = false;
async function meetSync(client) {
  if (meetBusy || STANDBY) return; meetBusy = true;
  try {
    const g = client.guilds.cache.first(); if (!g) return;
    const r = await meetFeed(); if (!r || !Array.isArray(r.meetings)) return;
    MEET_CACHE = r.meetings;
    if (!HOOKS && r.siteBot) return;   // the copy of the bot inside the website already posts meetings: don't double up
    const S = DB.meet ||= { msgs:{} }, first = !S.seeded, t = Date.now();
    for (const m of r.meetings) {
      const ch = chanByWord(g, MEET_CH[m.audience] || 'meetings'); if (!ch) continue;   // no channel for that group = it stays private
      const role = roleByWord(g, MEET_ROLE[m.audience] || 'Staff Team'), ping = role ? `<@&${role.id}>` : '';
      let rec = S.msgs[m.id];
      if (!rec) {
        if (m.status === 'ended' || m.status === 'cancelled') { if (first || t - (m.endedAt || m.when) > 864e5) { S.msgs[m.id] = { done:true }; continue; } }
        const msg = await ch.send({ content:m.status === 'live' ? `🔴 ${ping} **${m.title}** is happening now!` : `📅 ${ping} New meeting: **${m.title}** · ${mts(m.when)}`, embeds:[meetCard(m)], components:meetButtons(m), allowedMentions:{ roles:role ? [role.id] : [] } }).catch(e => { console.log('meetings post: ' + e.message); return null; });
        if (!msg) continue;
        rec = S.msgs[m.id] = { ch:ch.id, msg:msg.id, hash:meetHash(m), reminded:m.status !== 'scheduled', started:m.status === 'live', closed:false };
        if (m.status === 'ended' || m.status === 'cancelled') rec.closed = false; else continue;
      }
      if (rec.done) continue;
      const card = await ch.messages.fetch(rec.msg).catch(() => null);
      if (meetHash(m) !== rec.hash && card) { await card.edit({ embeds:[meetCard(m)], components:meetButtons(m) }).catch(() => {}); rec.hash = meetHash(m); }
      const replyTo = card ? { messageReference:card.id, failIfNotExists:false } : undefined;
      const say = (content, embeds) => ch.send({ content, embeds:embeds || [], reply:replyTo, allowedMentions:{ roles:role ? [role.id] : [] } }).catch(() => {});
      if (m.status === 'scheduled' && !rec.reminded && m.when - t <= 15 * 60000 && m.when > t - 5 * 60000) { rec.reminded = true; await say(`⏰ ${ping} **${m.title}** starts ${mts(m.when, 'R')}. RSVP if you haven't, then type \`/meet\` on ${SITE}.`); }
      if (m.status === 'live' && !rec.started) { rec.started = true; rec.reminded = true; await say(`🔴 ${ping} **${m.title}** has started! Open ${SITE}, type \`/meet\` and check in.`); }
      if (m.status === 'ended' && !rec.closed) { rec.closed = true; rec.done = true; await say(`🏁 **${m.title}** has ended. Here are the minutes:`, [meetMinutes(m)]); }
      if (m.status === 'cancelled' && !rec.closed) { rec.closed = true; rec.done = true; await say(`🚫 **${m.title}** (${mts(m.when)}) was cancelled.`); }
    }
    for (const id of Object.keys(S.msgs)) if (!r.meetings.some(m => m.id === id)) {   // deleted on the site
      const rec = S.msgs[id]; delete S.msgs[id];
      if (rec && rec.msg && !rec.done) { const ch = g.channels.cache.get(rec.ch), card = ch && await ch.messages.fetch(rec.msg).catch(() => null); if (card) await card.edit({ content:'🗑️ This meeting was deleted.', embeds:[], components:[] }).catch(() => {}); }
    }
    S.seeded = true; save();
  } catch (e) { console.log('meetings sync: ' + e.message); }
  finally { meetBusy = false; }
}
async function onMeetButton(i) {
  const [, what, id, val] = i.customId.split(':');
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const r = await meetAct(i, 'ctl', what === 'rsvp' ? { id, what:'rsvp', value:val } : { id, what:'here' });
  await i.editReply(r && r.err ? `⚠️ ${r.err}` : (r && r.msg) || 'Done.').catch(() => {});
  if (!(r && r.err)) setTimeout(() => meetSync(i.client), 1500);
}
// "2026-12-18 19:30" in New York time → ms (handles daylight saving), or "in 2h" / "in 45m" / "in 3d"
function parseMeetTime(s) {
  s = String(s || '').trim().toLowerCase();
  const rel = s.match(/^in\s+(\d+(?:\.\d+)?)\s*(m|min|mins|minutes?|h|hr|hrs|hours?|d|days?)$/);
  if (rel) { const n = +rel[1], u = rel[2][0]; return Date.now() + n * (u === 'm' ? 60000 : u === 'h' ? 3600000 : 864e5); }
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ t]+(\d{1,2}):(\d{2})\s*(am|pm)?$/); if (!m) return 0;
  let h = +m[4]; if (m[6] === 'pm' && h < 12) h += 12; if (m[6] === 'am' && h === 12) h = 0;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], h, +m[5]);
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone:'America/New_York', hourCycle:'h23', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit' }).formatToParts(new Date(guess)).map(x => [x.type, x.value]));
  const asNY = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute);
  return guess + (guess - asNY);
}
cmd(LV.helper, new SlashCommandBuilder().setName('meetings').setDescription('GameVault meetings')
  .addSubcommand(s => s.setName('list').setDescription('Upcoming and live meetings'))
  .addSubcommand(s => s.setName('setup').setDescription('Make the meeting channels and post the guide (Admin+)'))
  .addSubcommand(s => s.setName('sync').setDescription('Check the website for meeting changes now')),
async i => {
  const sub = i.options.getSubcommand();
  if (sub === 'setup') {
    if (levelOf(i.member) < LV.admin) return reply(i, '🔒 Admin+ only.');
    await i.deferReply({ ephemeral:true }).catch(() => {});
    const g = i.guild, made = [], cat = (chanByWord(g, 'staff-announcements') || chanByWord(g, 'staff-chat') || {}).parentId || null;
    const bot = g.members.me;
    for (const [aud, name, emoji] of [['staff', 'meetings', '📅'], ['mgmt', 'management-meetings', '👔'], ['board', 'board-meetings', '⚖️']]) {
      if (chanByWord(g, name)) { made.push(`${emoji} #${name} (already there)`); continue; }
      const role = roleByWord(g, MEET_ROLE[aud]);
      if (!role) { made.push(`${emoji} #${name} skipped: no **${MEET_ROLE[aud]}** role`); continue; }
      const ch = await g.channels.create({ name:`${emoji}・${name}`, type:ChannelType.GuildText, parent:cat || undefined,
        topic:`${MEET_ROLE[aud]} meetings from GameVault: schedules, RSVPs, reminders and minutes. Posted automatically.`,
        permissionOverwrites:[
          { id:g.roles.everyone.id, deny:[PermissionFlagsBits.ViewChannel] },
          { id:role.id, allow:[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny:[PermissionFlagsBits.SendMessages] },
          { id:bot.id, allow:[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.MentionEveryone] }] }).catch(e => { made.push(`${emoji} #${name} failed: ${e.message}`); return null; });
      if (!ch) continue;
      const guide = await ch.send({ embeds:[emb(`${emoji} ${MEET_ROLE[aud]} meetings`,
        `Everything about ${MEET_ROLE[aud]} meetings is posted here by me, straight from GameVault.\n\n` +
        `📅 **New meeting:** a card with the time (shown in your own time zone), host, agenda and RSVP buttons.\n` +
        `✅ **RSVP:** press Going / Maybe / Can't make it. Your Discord must be linked to your GameVault account (/verify).\n` +
        `⏰ **15 minutes before:** a reminder ping.\n🔴 **Start:** a ping when the host starts it. Open ${SITE}, type \`/meet\` and press **Check in**.\n` +
        `🗒️ **After:** the minutes: who was there, decisions, action items and notes.\n\n` +
        `Hosts schedule meetings in **📅 Meetings** on the staff panel, or here with \`/meeting schedule\`.`)] }).catch(() => null);
      if (guide) await guide.pin().catch(() => {});
      made.push(`${emoji} ${ch} made`);
    }
    setTimeout(() => meetSync(i.client), 2000);
    return i.editReply(`📅 Meeting channels:\n${made.join('\n')}\n\nThey're read-only for staff (only I post). Meetings show up within a minute.`).catch(() => {});
  }
  if (sub === 'sync') { await i.deferReply({ ephemeral:true }).catch(() => {}); await meetSync(i.client); return i.editReply('🔄 Checked the website. The meeting channels are up to date.').catch(() => {}); }
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const r = await meetFeed(); if (!r || r.err) return i.editReply(`⚠️ ${(r && r.err) || 'The website didn\'t answer.'}`).catch(() => {});
  const lvl = levelOf(i.member), seeBoard = lvl >= LV.co || !!(roleByWord(i.guild, 'Management Board') && i.member.roles.cache.has(roleByWord(i.guild, 'Management Board').id));
  const seeMgmt = seeBoard || !!(roleByWord(i.guild, 'Management Team') && i.member.roles.cache.has(roleByWord(i.guild, 'Management Team').id));
  const list = r.meetings.filter(m => (m.status === 'scheduled' || m.status === 'live') && (m.audience === 'staff' || (m.audience === 'mgmt' && seeMgmt) || (m.audience === 'board' && seeBoard))).sort((a, b) => a.when - b.when).slice(0, 10);
  return i.editReply({ embeds:[emb('📅 Upcoming meetings', list.length ? list.map(m => `${m.status === 'live' ? '🔴 **LIVE**' : '🗓️'} **${mcut(m.title, 80)}** · ${mts(m.when)} (${mts(m.when, 'R')})\n　${m.audLabel} · host ${m.host} · ✅ ${m.going.length} 🤔 ${m.maybe.length} ❌ ${m.no.length}`).join('\n\n') : 'No meetings coming up.')] }).catch(() => {});
});
cmd(LV.head, new SlashCommandBuilder().setName('meeting').setDescription('Book a GameVault meeting')
  .addSubcommand(s => s.setName('schedule').setDescription('Schedule a meeting (uses your linked GameVault account)')
    .addStringOption(o => o.setName('title').setDescription('e.g. Weekly staff meeting').setRequired(true).setMaxLength(80))
    .addStringOption(o => o.setName('when').setDescription('New York time: 2026-12-18 19:30 (or 7:30pm), or "in 2h"').setRequired(true).setMaxLength(30))
    .addIntegerOption(o => o.setName('minutes').setDescription('How long (default 30)').setMinValue(5).setMaxValue(240))
    .addStringOption(o => o.setName('who').setDescription('Who is invited (default all staff)').addChoices({ name:'All staff', value:'staff' }, { name:'Management', value:'mgmt' }, { name:'Management Board', value:'board' }))
    .addStringOption(o => o.setName('agenda').setDescription('Agenda items, split with ;').setMaxLength(900))),
async i => {
  const when = parseMeetTime(i.options.getString('when'));
  if (!when) return reply(i, '⚠️ I couldn\'t read that time. Use **2026-12-18 19:30** (New York time), **2026-12-18 7:30pm**, or **in 2h**.');
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const r = await meetAct(i, 'create', { title:i.options.getString('title'), when, dur:i.options.getInteger('minutes') || 30, audience:i.options.getString('who') || 'staff', agenda:(i.options.getString('agenda') || '').split(';').map(x => x.trim()).filter(Boolean).join('\n') });
  if (r && r.err) return i.editReply(`⚠️ ${r.err}`).catch(() => {});
  await i.editReply(`📅 Scheduled for ${mts(when)} (${mts(when, 'R')}). It'll show up in the meeting channel in a moment.`).catch(() => {});
  setTimeout(() => meetSync(i.client), 1500);
});

async function vStart(i, name) {
  if (HOOKS) { const r = HOOKS.core.verifyStart(HOOKS.db, name, i.user.id, i.user.username); HOOKS.persist(); return r; }
  if (!i.deferred && !i.replied) await i.deferReply({ ephemeral:true }).catch(() => {});
  return siteApi('verifyStart', { name, discordId:i.user.id, tag:i.user.username });
}
async function vFinish(i, code) {
  if (HOOKS) { const r = HOOKS.core.verifyFinish(HOOKS.db, i.user.id, code); HOOKS.persist(); return r; }
  if (!i.deferred && !i.replied) await i.deferReply({ ephemeral:true }).catch(() => {});
  return siteApi('verifyFinish', { discordId:i.user.id, code });
}

/* ── verification panel: a message with buttons in #verify, so nobody has to type commands ── */
function verifyPanel() {
  return {
    embeds:[emb('🔐 Verify your GameVault account', 'Link your Discord to your account on the website so your **rank, training and duty status** stay in sync.\n\n' +
      '**1.** Click **Start verification** and type your website username.\n' +
      `**2.** Open ${SITE} and sign in. Your **6-digit code** pops up right away (it's also in the 🔔 bell, and under **your name → 🔗 Discord verification**).\n` +
      '**3.** Come back here, click **Enter my code** and type it in.\n\n' +
      '⏱️ Codes last 30 minutes, and 5 wrong tries cancels them.\n🛡️ Staff will **never** ask for your password. If you get a code you didn\'t ask for, click **That wasn\'t me** on the website.', BLUE)],
    components:[new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('vf:start').setLabel('Start verification').setEmoji('🔐').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('vf:code').setLabel('Enter my code').setEmoji('🔢').setStyle(ButtonStyle.Success),
      new ButtonBuilder().setLabel('Open GameVault').setStyle(ButtonStyle.Link).setURL(SITE))],
  };
}
async function postVerifyPanel(g, force, here) {
  const ch = here || chanByWord(g, 'verify') || chanByWord(g, 'verification'); if (!ch) return null;
  if (!force) {
    const recent = await ch.messages.fetch({ limit:25 }).catch(() => null);
    const old = recent && recent.find(m => m.author.id === g.client.user.id && m.components.some(r => r.components.some(c => (c.customId || '').startsWith('vf:'))));
    if (old) { await old.edit(verifyPanel()).catch(() => {}); return null; }   // keep the existing panel up to date
  }
  return ch.send(verifyPanel());
}
async function onVerify(i) {
  if (i.isButton() && i.customId === 'vf:start') return i.showModal(modal('vf:m_start', 'Verify your GameVault account', [['username', 'Your website username', false, true, 'Exactly as it shows on the site']]));
  if (i.isButton() && i.customId === 'vf:code') return i.showModal(modal('vf:m_code', 'Enter your verification code', [['code', '6-digit code from the website', false, true, '123456']]));
  if (i.isModalSubmit() && i.customId === 'vf:m_start') {
    const r = await vStart(i, i.fields.getTextInputValue('username').trim());
    if (r.err) return reply(i, '❌ ' + r.err);
    return reply(i, { content:`🔐 Code sent to **${r.name}** on ${SITE}. Sign in there and it pops up (also in the 🔔 bell).\nThen click below and type it in. It works for 30 minutes.`,
      components:[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('vf:code').setLabel('Enter my code').setEmoji('🔢').setStyle(ButtonStyle.Success), new ButtonBuilder().setLabel('Open GameVault').setStyle(ButtonStyle.Link).setURL(SITE))] });
  }
  if (i.isModalSubmit() && i.customId === 'vf:m_code') {
    const r = await vFinish(i, i.fields.getTextInputValue('code'));
    return reply(i, r.err ? '❌ ' + r.err : `${r.msg}\nYour duty status, training and rank now sync between Discord and the website.`);
  }
}
cmd(LV.admin, new SlashCommandBuilder().setName('verifypanel').setDescription('Post the verification panel (in #verify, or this channel if there is none)'),
async i => { const m = await postVerifyPanel(i.guild, true, chanByWord(i.guild, 'verify') || chanByWord(i.guild, 'verification') || i.channel); reply(i, m ? `Posted in ${m.channel}. ✅` : '❌ Couldn\'t post here. Check my permissions in that channel.'); });
cmd(0, new SlashCommandBuilder().setName('link').setDescription('Link your Discord to your GameVault website account'),
async i => {
  let code, linkedTo;
  if (HOOKS) { ({ code, linkedTo } = HOOKS.core.linkCode(HOOKS.db, i.user.id, i.user.username)); HOOKS.persist(); }
  else { await i.deferReply({ ephemeral:true }).catch(() => {}); const r = await siteApi('linkCode', { discordId:i.user.id, tag:i.user.username }); if (r.err) return reply(i, '❌ ' + r.err); ({ code, linkedTo } = r); }
  return reply(i, `🔗 Your code: **${code}** (works for 30 minutes)\n\nOn ${SITE}, open the chat and type:\n\`/link ${code}\`${linkedTo ? `\n\nYou're currently linked to **${linkedTo}**; using a new code moves the link.` : ''}`);
});

/* ── live training sessions from Discord (shared with the website) ── */
const TYPE_CHOICES = [{ name:'ALL TRAINING (rooms A, B and C)', value:'all' }, ...Object.entries(TRAINING).map(([k, t]) => ({ name:`${t.label} (${t.from} → ${t.to})${t.exec ? ' · 3+ people' : ''}`.slice(0, 100), value:k }))].slice(0, 25);
const SEC_CHOICES = [{ name:'👋 Introduction', value:'intro' }, { name:'📝 Rules quiz', value:'quiz' }, { name:'🎯 Practice yard', value:'practice' }, { name:'🧭 Situations', value:'situations' }, { name:'🎤 Interview', value:'interview' }];
/* website training from Discord: works when the bot runs inside the website AND when it runs on a PC (it goes through the signed /api/bot link) */
async function siteRun(i, op, args) {
  if (HOOKS) {
    const name = siteAcct(i.user.id) && siteAcct(i.user.id).name;
    if (!name) return { err:'Link your website account first: use `/verify` (or `/link`) here.' };
    if (op === 'trainingCmd') { op = 'chat'; args = { text:'/training ' + String((args || {}).text || '').slice(0, 200) }; }
    const r = HOOKS.core.run(HOOKS.db, { name }, op, args || {}); HOOKS.persist(); return r;
  }
  return (await siteApi('gvAct', { discordId:i.user.id, op, args:args || {} })) || { err:'The website didn\'t answer. Try again in a minute.' };
}
async function siteName(id) {   // a Discord member's GameVault name
  if (HOOKS) { const a = siteAcct(id); return a ? a.name : null; }
  const r = await gvInfo('profile', String(id)); return r && !r.err ? r.name : null;
}
const siteOut = r => !r ? '❌ The website didn\'t answer.' : r.err ? '❌ ' + r.err : r.ok === false ? '❌ ' + (r.reply || 'That didn\'t work.') : r.reply ? r.reply : r.msg || '✅ Done.';
async function siteDo(i, op, args, after) {   // defer, run on the site, show the answer
  if (!i.deferred && !i.replied) await i.deferReply({ ephemeral:true }).catch(() => {});
  const r = await siteRun(i, op, args);
  await i.editReply(siteOut(r) + (after && r && !r.err && r.ok !== false ? after : '')).catch(() => {});
  return r;
}
const reqRef = i => '#' + String(i.options.getInteger('request'));
cmd(LV.head, new SlashCommandBuilder().setName('training-host').setDescription('Host a live training session on the website')
  .addStringOption(o => o.setName('type').setDescription('Group session for this training type').addChoices(...TYPE_CHOICES))
  .addIntegerOption(o => o.setName('request').setDescription('Or: a request number for a 1-on-1')),
i => {
  const type = i.options.getString('type'), req = i.options.getInteger('request');
  if (!type && !req) return reply(i, 'Pick a **type** for a group session, or a **request** number for a 1-on-1.');
  return siteDo(i, 'trainingHost', { ref:req ? '#' + req : type }, `\n\nRun it from the website's training panel, or here with \`/training-section\`, \`/training-grade\`, \`/training-grade-all\`, \`/training-kick\`, \`/training-announce\` and \`/training-session\`. It finishes by itself once everyone is graded.`);
});
cmd(0, new SlashCommandBuilder().setName('training-join').setDescription('Join a live training session (any rank: practice run if it isn\'t yours)'),
i => siteDo(i, 'trainingJoin', {}, `\n\nOpen ${SITE} and type \`/training panel\` in the chat to answer the quiz.`));
cmd(LV.head, new SlashCommandBuilder().setName('training-section').setDescription('Start or end a section of the session you are hosting')
  .addStringOption(o => o.setName('section').setDescription('Section').setRequired(true).addChoices(...SEC_CHOICES))
  .addStringOption(o => o.setName('action').setDescription('Start or end').setRequired(true).addChoices({ name:'Start', value:'start' }, { name:'End', value:'end' })),
i => siteDo(i, 'trainingSection', { section:i.options.getString('section'), start:i.options.getString('action') === 'start' }));
cmd(LV.head, new SlashCommandBuilder().setName('training-grade').setDescription('Grade trainees in the session you are hosting (up to 4 at once)')
  .addStringOption(o => o.setName('result').setDescription('Result').setRequired(true).addChoices({ name:'🎉 Pass', value:'pass' }, { name:'📝 Not yet', value:'fail' }))
  .addUserOption(o => o.setName('member').setDescription('Trainee (linked account)'))
  .addStringOption(o => o.setName('player').setDescription('…or their GameVault name').setMaxLength(20))
  .addUserOption(o => o.setName('member2').setDescription('Another trainee, same result'))
  .addUserOption(o => o.setName('member3').setDescription('Another trainee, same result'))
  .addUserOption(o => o.setName('member4').setDescription('Another trainee, same result'))
  .addStringOption(o => o.setName('feedback').setDescription('Feedback for them').setMaxLength(400)),
async i => {
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const names = [], missing = [];
  for (const k of ['member', 'member2', 'member3', 'member4']) { const u = i.options.getUser(k); if (!u) continue; const n = await siteName(u.id); if (n) names.push(n); else missing.push(u.username); }
  const p = (i.options.getString('player') || '').trim(); if (p) names.push(p);
  if (!names.length) return i.editReply(missing.length ? `❌ ${missing.join(', ')} ha${missing.length > 1 ? 've' : 's'}n't linked a website account. Use their GameVault name in **player**, or grade on the website.` : 'Pick a **member** or type a **player** name.').catch(() => {});
  const result = i.options.getString('result'), feedback = i.options.getString('feedback') || '';
  const r = await siteRun(i, 'trainingGrade', { results:names.map(name => ({ name, result, feedback })) });
  return i.editReply(siteOut(r) + (missing.length ? `\n⚠️ Not linked, so not graded: ${missing.join(', ')}` : '')).catch(() => {});
});
cmd(LV.head, new SlashCommandBuilder().setName('training-grade-all').setDescription('Give everyone not graded yet in your session the same result')
  .addStringOption(o => o.setName('result').setDescription('Result').setRequired(true).addChoices({ name:'🎉 Pass', value:'pass' }, { name:'📝 Not yet', value:'fail' }))
  .addStringOption(o => o.setName('feedback').setDescription('Feedback for them').setMaxLength(400)),
async i => {
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const me = await siteName(i.user.id); if (!me) return i.editReply('❌ Link your website account first with `/verify`.').catch(() => {});
  const t = await gvInfo('training'); if (!t || t.err) return i.editReply('❌ ' + ((t && t.err) || 'The website didn\'t answer.')).catch(() => {});
  const s = (t.sessions || []).find(x => x.host && x.host.toLowerCase() === me.toLowerCase()); if (!s) return i.editReply('❌ You aren\'t hosting a live session.').catch(() => {});
  const todo = s.trainees.filter(x => !x.result).map(x => x.name); if (!todo.length) return i.editReply('✅ Everyone in your session already has a result.').catch(() => {});
  const r = await siteRun(i, 'trainingGrade', { results:todo.map(name => ({ name, result:i.options.getString('result'), feedback:i.options.getString('feedback') || '' })) });
  return i.editReply(siteOut(r)).catch(() => {});
});
cmd(LV.head, new SlashCommandBuilder().setName('training-kick').setDescription('Remove someone from the session you are hosting').addStringOption(o => o.setName('player').setDescription('Their GameVault name').setRequired(true).setMaxLength(20)),
i => siteDo(i, 'trainingCtl', { what:'kick', name:i.options.getString('player') }));
cmd(LV.head, new SlashCommandBuilder().setName('training-announce').setDescription('Message everyone in the session you are hosting').addStringOption(o => o.setName('message').setDescription('Message').setRequired(true).setMaxLength(200)),
i => siteDo(i, 'trainingCtl', { what:'announce', text:i.options.getString('message') }));
cmd(LV.head, new SlashCommandBuilder().setName('training-lock').setDescription('Open or close your session to new trainees').addBooleanOption(o => o.setName('open').setDescription('Let new trainees join?').setRequired(true)),
i => siteDo(i, 'trainingCtl', { what:'join', on:i.options.getBoolean('open') }));
cmd(LV.helper, new SlashCommandBuilder().setName('training-cancel').setDescription('Cancel the session you host (or leave the one you joined)'),
i => siteDo(i, 'trainingCancelSession', {}));
cmd(LV.helper, new SlashCommandBuilder().setName('training-session').setDescription('Your live training session: trainees, roles and results'),
async i => {
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const me = await siteName(i.user.id); if (!me) return i.editReply('❌ Link your website account first with `/verify`.').catch(() => {});
  const t = await gvInfo('training'); if (!t || t.err) return i.editReply('❌ ' + ((t && t.err) || 'The website didn\'t answer.')).catch(() => {});
  const s = (t.sessions || []).find(x => x.host.toLowerCase() === me.toLowerCase() || x.trainees.some(y => y.name.toLowerCase() === me.toLowerCase()) || x.roles.some(y => y.toLowerCase() === me.toLowerCase()));
  if (!s) return i.editReply('You\'re not in a live training session. `/training-status` shows the live ones.').catch(() => {});
  return i.editReply({ embeds:[emb(`${s.emoji} ${s.label} · session #${s.id}`, `Host **${s.host}** · ${s.mode === 'group' ? 'group session' : '1-on-1'}${s.section ? ` · now **${SEC_NAMES[s.section] || s.section}**` : ''}${s.joinOpen === false ? ' · 🔒 joining closed' : ''}\n\n` +
    (s.trainees.length ? s.trainees.map(x => `${x.result === 'pass' ? '🎉' : x.result === 'fail' ? '📝' : '⏳'} **${x.name}**${x.result ? (x.result === 'pass' ? ' passed' : ': not yet') : ''}`).join('\n') : '*No trainees yet.*') +
    (s.roles.length ? `\n\n🎭 Helping: ${s.roles.join(', ')}` : '') + `\n\nThe session finishes by itself once everyone is graded.`, BLUE)] }).catch(() => {});
});
cmd(LV.helper, new SlashCommandBuilder().setName('training-queue').setDescription('Website training requests: waiting and in progress')
  .addStringOption(o => o.setName('show').setDescription('Which ones').addChoices({ name:'Waiting', value:'open' }, { name:'In progress', value:'accepted' }, { name:'Both', value:'both' })),
async i => {
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const t = await gvInfo('training'); if (!t || t.err) return i.editReply('❌ ' + ((t && t.err) || 'The website didn\'t answer.')).catch(() => {});
  const show = i.options.getString('show') || 'both', L = t.requests.filter(r => show === 'both' || r.status === show).slice(0, 20);
  return i.editReply({ embeds:[emb('🎓 Training queue', L.length ? L.map(r => `${r.emoji} **#${r.id}** ${r.label} · **${r.user}** · ${r.status === 'accepted' ? `with ${r.trainer}${r.room ? ` (Room ${r.room})` : ''}${r.when ? ` · <t:${Math.floor(r.when / 1000)}:R>` : ''}` : `waiting <t:${Math.floor(r.at / 1000)}:R>`}`).join('\n') : 'Nothing here. 🎉', BLUE).setFooter({ text:'/training-accept · /training-schedule · /training-pass · /training-fail · /training-deny' })] }).catch(() => {});
});
const reqOpt = o => o.setName('request').setDescription('Request number (see /training-queue)').setRequired(true).setMinValue(1);
cmd(LV.helper, new SlashCommandBuilder().setName('training-accept').setDescription('Take a website training request').addIntegerOption(reqOpt),
i => siteDo(i, 'trainingAct', { action:'accept', id:reqRef(i) }, '\n\nSet a time with `/training-schedule`.'));
cmd(LV.helper, new SlashCommandBuilder().setName('training-deny').setDescription('Deny a website training request').addIntegerOption(reqOpt).addStringOption(o => o.setName('reason').setDescription('Sent to them').setRequired(true).setMaxLength(300)),
i => siteDo(i, 'trainingAct', { action:'deny', id:reqRef(i), why:i.options.getString('reason') }));
cmd(LV.helper, new SlashCommandBuilder().setName('training-pass').setDescription('Pass a website training you ran (promotes them)').addIntegerOption(reqOpt),
i => siteDo(i, 'trainingAct', { action:'pass', id:reqRef(i) }));
cmd(LV.helper, new SlashCommandBuilder().setName('training-fail').setDescription('Mark a website training as not passed yet').addIntegerOption(reqOpt).addStringOption(o => o.setName('feedback').setDescription('Sent to them').setRequired(true).setMaxLength(300)),
i => siteDo(i, 'trainingAct', { action:'fail', id:reqRef(i), why:i.options.getString('feedback') }));
cmd(LV.helper, new SlashCommandBuilder().setName('training-schedule').setDescription('Set when a training you accepted starts').addIntegerOption(reqOpt).addStringOption(o => o.setName('when').setDescription('e.g. 30m, 2h, 1d').setRequired(true).setMaxLength(20)),
i => siteDo(i, 'trainingCmd', { text:`time ${reqRef(i)} ${i.options.getString('when')}` }));
cmd(LV.helper, new SlashCommandBuilder().setName('training-drop').setDescription('Give a request you accepted back to the waiting list, or cancel it').addIntegerOption(reqOpt),
i => siteDo(i, 'trainingAct', { action:'cancel', id:reqRef(i) }));
cmd(0, new SlashCommandBuilder().setName('training-status').setDescription('Live training sessions and waiting requests'),
async i => {
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const t = await gvInfo('training'); if (!t || t.err) return i.editReply('❌ ' + ((t && t.err) || 'The website didn\'t answer.')).catch(() => {});
  const e = emb('🎓 Training status', (t.sessions.length ? '**Live sessions**\n' + t.sessions.map(x => `${x.emoji} #${x.id} **${x.label}** · host **${x.host}** · ${x.trainees.length} trainee(s)${x.section ? ` · now ${SEC_NAMES[x.section] || x.section}` : ''}${x.joinOpen === false ? ' · 🔒 closed' : ''}`).join('\n') : '*No live sessions.*') +
    '\n\n' + (t.requests.length ? '**Requests**\n' + t.requests.slice(0, 15).map(r => `${r.emoji} #${r.id} ${r.user} · ${r.status === 'accepted' ? `with ${r.trainer}${r.room ? ` (Room ${r.room})` : ''}` : 'waiting'}`).join('\n') : '*No requests waiting.*'), BLUE);
  return i.editReply({ embeds:[e] }).catch(() => {});
});
cmd(LV.helper, new SlashCommandBuilder().setName('staffchat').setDescription('Send a message to the website staff chat')
  .addStringOption(o => o.setName('message').setDescription('Message').setRequired(true).setMaxLength(500)),
async i => { await i.deferReply({ ephemeral:true }).catch(() => {}); const r = await siteRun(i, 'staffChat', { text:i.options.getString('message') }); return i.editReply(r && !r.err && r.ok !== false ? '🛡️ Sent to the website staff chat.' : siteOut(r)).catch(() => {}); });

/* ════════════════ 📋 TRAINING RESULTS CHANNEL ════════════════
   Every training and tryout result (pass or not yet) is posted to #training-results by itself:
   website requests, live website sessions and requests handled with the Discord buttons.
   /training-results setup · post · history · stats · config */
const TRR_KEEP = 1000;
function trrList() { return DB.trResults || (DB.trResults = []); }
function trrCfg() { return DB.trResultsCfg || (DB.trResultsCfg = { showFails:true, showScore:true }); }
function trrEmbed(x) {
  const t = TRAINING[x.type] || { emoji:'🎓', label:x.label || 'Training' }, pass = x.result === 'pass', cfg = trrCfg();
  const e = new EmbedBuilder().setColor(pass ? GREEN : ORANGE).setTimestamp(x.at || Date.now())
    .setTitle(`${pass ? '🎉' : '📝'} ${t.label}: ${pass ? 'PASSED' : 'not passed yet'}`)
    .setDescription(`${x.mention || `**${x.name}**`} ${pass ? `passed their **${t.label}**${t.to ? ` and is now **${t.to}**` : ''}!` : `took their **${t.label}**. Not this time, but they can try again.`}`)
    .addFields({ name:'Trainee', value:x.mention || x.name, inline:true }, { name:'Trainer', value:x.trainer || '—', inline:true }, { name:'Result', value:pass ? '✅ Pass' : '📝 Not yet', inline:true });
  if (cfg.showScore && x.score) e.addFields({ name:'Score', value:String(x.score), inline:true });
  if (x.session) e.addFields({ name:'Session', value:`#${x.session}`, inline:true });
  if (x.panel && x.panel.length) e.addFields({ name:'Panel', value:x.panel.join(', ').slice(0, 300), inline:false });
  if (pass && x.notes) e.addFields({ name:'Notes', value:String(x.notes).slice(0, 500) });
  e.setFooter({ text:`Result #${x.n}${x.manual ? ' · posted by hand' : ''}` });
  return e;
}
// x: { type, name, discordId?, result:'pass'|'fail', trainer, score?, notes?, session?, panel?, manual? }
async function trPostResult(g, x) {
  if (!g || !x || !x.name) return;
  const L = trrList(), now = Date.now();
  if (L.some(y => y.name === x.name && y.type === x.type && y.result === x.result && now - y.at < 10 * 60000)) return;   // the same result from two places
  const rec = { n:(DB.trResultsN = (DB.trResultsN || 0) + 1), at:now, type:x.type, label:(TRAINING[x.type] || {}).label || x.label || 'Training', name:x.name, discordId:x.discordId || null,
    result:x.result === 'pass' ? 'pass' : 'fail', trainer:String(x.trainer || '').slice(0, 80), score:x.score ? String(x.score).slice(0, 20) : '', notes:x.notes ? String(x.notes).slice(0, 500) : '', session:x.session || null, panel:x.panel || null, manual:!!x.manual };
  L.push(rec); if (L.length > TRR_KEEP) L.splice(0, L.length - TRR_KEEP); save();
  if (rec.result === 'fail' && !trrCfg().showFails) return;
  const ch = chanByWord(g, 'training-results'); if (!ch) return;
  const mem = rec.discordId && await g.members.fetch(rec.discordId).catch(() => null);
  const sent = await ch.send({ embeds:[trrEmbed(Object.assign({}, rec, { mention:mem ? `${mem}` : null }))], allowedMentions:{ parse:[] } }).catch(e => { console.log('training results: ' + e.message); return null; });
  if (sent) { rec.msg = sent.id; save(); }
}
const cardScore = card => card && card.length ? `${card.reduce((n, c) => n + (c.s || 0), 0)}/${card.length * 2}` : '';
const trrFindType = q => { q = String(q || '').toLowerCase().trim(); if (TRAINING[q]) return q; return Object.keys(TRAINING).find(k => TRAINING[k].label.toLowerCase() === q) || Object.keys(TRAINING).find(k => TRAINING[k].label.toLowerCase().includes(q)) || null; };
cmd(LV.helper, new SlashCommandBuilder().setName('training-results').setDescription('Training and tryout results')
  .addSubcommand(s => s.setName('post').setDescription('Post a result by hand (Head Mod+). Doesn\'t change roles')
    .addUserOption(o => o.setName('member').setDescription('Who took it').setRequired(true))
    .addStringOption(o => o.setName('training').setDescription('Which training or tryout').setRequired(true).setAutocomplete(true))
    .addStringOption(o => o.setName('result').setDescription('Result').setRequired(true).addChoices({ name:'🎉 Pass', value:'pass' }, { name:'📝 Not yet', value:'fail' }))
    .addStringOption(o => o.setName('score').setDescription('e.g. 9/10').setMaxLength(20))
    .addStringOption(o => o.setName('notes').setDescription('Shown on passes only').setMaxLength(400))
    .addStringOption(o => o.setName('panel').setDescription('Others on the panel, comma separated').setMaxLength(200)))
  .addSubcommand(s => s.setName('history').setDescription('Someone\'s training results').addUserOption(o => o.setName('member').setDescription('Member (default you)')))
  .addSubcommand(s => s.setName('stats').setDescription('Pass rates and busiest trainers').addIntegerOption(o => o.setName('days').setDescription('Last how many days (default 30)').setMinValue(1).setMaxValue(365)))
  .addSubcommand(s => s.setName('setup').setDescription('Make #training-results (Admin+)'))
  .addSubcommand(s => s.setName('config').setDescription('What results show (Admin+)')
    .addBooleanOption(o => o.setName('show-fails').setDescription('Post “not yet” results too'))
    .addBooleanOption(o => o.setName('show-score').setDescription('Show scores'))),
async i => {
  const sub = i.options.getSubcommand(), lvl = levelOf(i.member);
  if (sub === 'setup') {
    if (lvl < LV.admin) return reply(i, '🔒 Admin+ only.');
    if (chanByWord(i.guild, 'training-results')) return reply(i, `📋 ${chanByWord(i.guild, 'training-results')} is already set up.`);
    const cat = (chanByWord(i.guild, 'training-requests') || chanByWord(i.guild, 'promotions') || {}).parentId || undefined;
    const ch = await i.guild.channels.create({ name:'📋・training-results', type:ChannelType.GuildText, parent:cat, topic:'Every GameVault training and tryout result, posted automatically.',
      permissionOverwrites:[{ id:i.guild.roles.everyone.id, allow:[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory], deny:[PermissionFlagsBits.SendMessages, PermissionFlagsBits.AddReactions] },
        { id:i.guild.members.me.id, allow:[PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks] }] }).catch(e => ({ err:e.message }));
    if (!ch || ch.err) return reply(i, `❌ Couldn't make the channel: ${(ch && ch.err) || 'unknown error'}`);
    const p = await ch.send({ embeds:[emb('📋 Training results', 'Every training and tryout result shows up here by itself: who took it, who ran it, the result and the score.\n\n🎉 **Pass**: they\'re promoted (or join the team) straight away.\n📝 **Not yet**: they get feedback by DM and can request again.\n\nRequest a training with `/request-training`. Staff can look someone up with `/training-results history`.')] }).catch(() => null);
    if (p) await p.pin().catch(() => {});
    return reply(i, `📋 Made ${ch}. Results will be posted there from now on.`);
  }
  if (sub === 'config') {
    if (lvl < LV.admin) return reply(i, '🔒 Admin+ only.');
    const c = trrCfg(), f = i.options.getBoolean('show-fails'), s = i.options.getBoolean('show-score');
    if (f !== null) c.showFails = f; if (s !== null) c.showScore = s; save();
    return reply(i, `⚙️ “Not yet” results: **${c.showFails ? 'shown' : 'hidden'}** · Scores: **${c.showScore ? 'shown' : 'hidden'}**.`);
  }
  if (sub === 'post') {
    if (lvl < LV.head) return reply(i, '🔒 Head Moderator+ only.');
    const type = trrFindType(i.options.getString('training')); if (!type) return reply(i, '❌ I don\'t know that training. Pick one from the list.');
    const u = i.options.getUser('member'), mem = await i.guild.members.fetch(u.id).catch(() => null), site = siteAcct(u.id);
    const panel = (i.options.getString('panel') || '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 10);
    const before = trrList().length;
    await trPostResult(i.guild, { type, name:site ? site.name : (mem ? mem.displayName : u.username), discordId:u.id, result:i.options.getString('result'), trainer:`${i.member.displayName}`, score:i.options.getString('score') || '', notes:i.options.getString('notes') || '', panel:panel.length ? panel : null, manual:true });
    if (trrList().length === before) return reply(i, '⚠️ That exact result was already posted in the last 10 minutes.');
    const ch = chanByWord(i.guild, 'training-results');
    return reply(i, `📋 Result saved${ch ? ` and posted in ${ch}` : ' (make the channel with `/training-results setup` to post it)'}. Roles weren't changed: use \`/promote\` or the training request buttons for that.`);
  }
  if (sub === 'history') {
    const u = i.options.getUser('member') || i.user;
    if (u.id !== i.user.id && lvl < LV.helper) return reply(i, '🔒 Staff only.');
    const site = siteAcct(u.id), mine = trrList().filter(x => x.discordId === u.id || (site && x.name === site.name)).slice(-15).reverse();
    return reply(i, { embeds:[emb(`📋 ${u.username}'s training results`, mine.length ? mine.map(x => `${x.result === 'pass' ? '🎉' : '📝'} **${x.label}** · ${x.result === 'pass' ? 'passed' : 'not yet'}${x.score ? ` (${x.score})` : ''} · by ${x.trainer || '—'} · <t:${Math.floor(x.at / 1000)}:d>`).join('\n') : 'No results yet.')] });
  }
  if (sub === 'stats') {
    const days = i.options.getInteger('days') || 30, from = Date.now() - days * 864e5, L = trrList().filter(x => x.at >= from);
    if (!L.length) return reply(i, `No results in the last ${days} days.`);
    const by = {}, tr = {};
    for (const x of L) { (by[x.label] ||= { p:0, f:0 })[x.result === 'pass' ? 'p' : 'f']++; if (x.trainer) tr[x.trainer] = (tr[x.trainer] || 0) + 1; }
    const pass = L.filter(x => x.result === 'pass').length;
    const e = emb(`📊 Training results · last ${days} days`, `**${L.length}** results · **${pass}** passed · pass rate **${Math.round(pass / L.length * 100)}%**`)
      .addFields({ name:'By training', value:Object.entries(by).sort((a, b) => (b[1].p + b[1].f) - (a[1].p + a[1].f)).slice(0, 12).map(([k, v]) => `**${k}**: ${v.p}/${v.p + v.f} passed (${Math.round(v.p / (v.p + v.f) * 100)}%)`).join('\n').slice(0, 1024) },
        { name:'Busiest trainers', value:Object.entries(tr).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v], n) => `${['🥇', '🥈', '🥉'][n] || '•'} **${k}**: ${v}`).join('\n') || '—' });
    return reply(i, { embeds:[e] });
  }
});

/* ── 📅 /meeting: everything about a meeting from Discord (uses your linked GameVault account) ── */
let MEET_CACHE = [];
function meetVisible(i, m) {
  const lvl = levelOf(i.member), has = w => { const r = roleByWord(i.guild, w); return !!(r && i.member.roles.cache.has(r.id)); };
  const seeBoard = lvl >= LV.co || has('Management Board'), seeMgmt = seeBoard || has('Management Team');
  return m.audience === 'staff' || (m.audience === 'mgmt' && seeMgmt) || (m.audience === 'board' && seeBoard);
}
async function meetPick(i, need) {   // the meeting named in the option, else the live one, else the next one
  const r = await meetFeed(); const all = (r && r.meetings) || MEET_CACHE; if (r && r.meetings) MEET_CACHE = r.meetings;
  const vis = all.filter(m => meetVisible(i, m)), q = (i.options.getString('meeting') || '').trim();
  if (q) return vis.find(m => m.id === q) || vis.find(m => m.title.toLowerCase() === q.toLowerCase()) || vis.find(m => m.title.toLowerCase().includes(q.toLowerCase())) || null;
  const open = vis.filter(m => need ? need.includes(m.status) : (m.status === 'live' || m.status === 'scheduled')).sort((a, b) => (a.status === 'live' ? -1 : 0) - (b.status === 'live' ? -1 : 0) || a.when - b.when);
  return open[0] || null;
}
const meetOpt = (s, d) => s.addStringOption(o => o.setName('meeting').setDescription(d || 'Which meeting (default: the live one, or the next one)').setAutocomplete(true));
const C_meeting = C.findIndex(x => x.data.name === 'meeting'); if (C_meeting >= 0) C.splice(C_meeting, 1);   // replaced by the full /meeting below
cmd(LV.helper, new SlashCommandBuilder().setName('meeting').setDescription('GameVault meetings: schedule, RSVP, run and record them')
  .addSubcommand(s => s.setName('schedule').setDescription('Schedule a meeting (Head Mod+, management or the board)')
    .addStringOption(o => o.setName('title').setDescription('e.g. Weekly staff meeting').setRequired(true).setMaxLength(80))
    .addStringOption(o => o.setName('when').setDescription('New York time: 2026-12-18 19:30 (or 7:30pm), or "in 2h"').setRequired(true).setMaxLength(30))
    .addIntegerOption(o => o.setName('minutes').setDescription('How long (default 30)').setMinValue(5).setMaxValue(240))
    .addStringOption(o => o.setName('who').setDescription('Who is invited (default all staff)').addChoices({ name:'All staff', value:'staff' }, { name:'Management', value:'mgmt' }, { name:'Management Board', value:'board' }))
    .addStringOption(o => o.setName('agenda').setDescription('Agenda items, split with ;').setMaxLength(900)))
  .addSubcommand(s => meetOpt(s.setName('info').setDescription('Details, RSVPs and agenda')))
  .addSubcommand(s => meetOpt(s.setName('rsvp').setDescription('Say if you\'re coming').addStringOption(o => o.setName('answer').setDescription('Your answer').setRequired(true).addChoices({ name:'✅ Going', value:'yes' }, { name:'🤔 Maybe', value:'maybe' }, { name:'❌ Can\'t make it', value:'no' }))))
  .addSubcommand(s => meetOpt(s.setName('checkin').setDescription('Check in to the live meeting')))
  .addSubcommand(s => meetOpt(s.setName('agenda').setDescription('Add an agenda item').addStringOption(o => o.setName('item').setDescription('Agenda item').setRequired(true).setMaxLength(140))))
  .addSubcommand(s => meetOpt(s.setName('start').setDescription('Start the meeting (host)')))
  .addSubcommand(s => meetOpt(s.setName('decision').setDescription('Record a decision').addStringOption(o => o.setName('text').setDescription('What was decided').setRequired(true).setMaxLength(200))))
  .addSubcommand(s => meetOpt(s.setName('action').setDescription('Add an action item').addStringOption(o => o.setName('text').setDescription('What needs doing').setRequired(true).setMaxLength(160)).addUserOption(o => o.setName('member').setDescription('Who does it (linked account)'))))
  .addSubcommand(s => meetOpt(s.setName('end').setDescription('End the meeting and save the minutes (host)').addStringOption(o => o.setName('notes').setDescription('Minutes / notes').setMaxLength(1500))))
  .addSubcommand(s => meetOpt(s.setName('cancel').setDescription('Cancel the meeting (host)')))
  .addSubcommand(s => s.setName('announce').setDescription('Announce the next meeting in #staff-announcements (Head Mod+)').addStringOption(o => o.setName('meeting').setDescription('Which meeting').setAutocomplete(true)).addStringOption(o => o.setName('message').setDescription('Extra message').setMaxLength(500))),
async i => {
  const sub = i.options.getSubcommand();
  if (sub === 'schedule') {
    const when = parseMeetTime(i.options.getString('when'));
    if (!when) return reply(i, '⚠️ I couldn\'t read that time. Use **2026-12-18 19:30** (New York time), **2026-12-18 7:30pm**, or **in 2h**.');
    await i.deferReply({ ephemeral:true }).catch(() => {});
    const r = await meetAct(i, 'create', { title:i.options.getString('title'), when, dur:i.options.getInteger('minutes') || 30, audience:i.options.getString('who') || 'staff', agenda:(i.options.getString('agenda') || '').split(';').map(x => x.trim()).filter(Boolean).join('\n') });
    if (r && r.err) return i.editReply(`⚠️ ${r.err}`).catch(() => {});
    await i.editReply(`📅 Scheduled for ${mts(when)} (${mts(when, 'R')}). It'll show up in the meeting channel in a moment.`).catch(() => {});
    return setTimeout(() => meetSync(i.client), 1500);
  }
  await i.deferReply({ ephemeral:true }).catch(() => {});
  const m = await meetPick(i, sub === 'checkin' || sub === 'decision' || sub === 'end' ? ['live'] : sub === 'start' || sub === 'rsvp' ? ['scheduled'] : null);
  if (!m) return i.editReply(sub === 'checkin' || sub === 'end' || sub === 'decision' ? '🔍 No live meeting right now.' : '🔍 I couldn\'t find that meeting. Try `/meetings list`.').catch(() => {});
  if (sub === 'info') return i.editReply({ embeds:[meetCard(m)], components:meetButtons(m) }).catch(() => {});
  if (sub === 'announce') {
    if (levelOf(i.member) < LV.head) return i.editReply('🔒 Head Moderator+ only.').catch(() => {});
    if (m.audience !== 'staff') return i.editReply('🔒 Only all-staff meetings are announced in #staff-announcements; management and board meetings stay in their own channels.').catch(() => {});
    const ch = chanByWord(i.guild, 'staff-announcements'), role = roleByWord(i.guild, 'Staff Team'); if (!ch) return i.editReply('No #staff-announcements channel.').catch(() => {});
    const msg = i.options.getString('message');
    const e = emb(`📅 STAFF MEETING SCHEDULED: ${mcut(m.title, 150)}`, `${msg ? msg + '\n\n' : ''}🗓️ **${mts(m.when)}** (${mts(m.when, 'R')}) · ${m.dur} min\n🎤 Host: **${m.host}**\n` +
      (m.agenda.length ? `\n**Agenda**\n${mcut(m.agenda.map(a => `▫️ ${a.text}`).join('\n'), 900)}\n` : '') + `\n✅ RSVP in ${chanByWord(i.guild, 'meetings') || '#meetings'} or with \`/meeting rsvp\`.\n🏛️ At start time open ${SITE} and type \`/meet\`.`, PURPLE);
    await ch.send({ content:role ? `${role}` : undefined, embeds:[e], allowedMentions:{ roles:role ? [role.id] : [] } }).catch(() => {});
    return i.editReply(`📣 Announced in ${ch}.`).catch(() => {});
  }
  const args = { id:m.id };
  if (sub === 'rsvp') Object.assign(args, { what:'rsvp', value:i.options.getString('answer') });
  if (sub === 'checkin') args.what = 'here';
  if (sub === 'agenda') Object.assign(args, { what:'agendaAdd', text:i.options.getString('item') });
  if (sub === 'start') args.what = 'start';
  if (sub === 'decision') Object.assign(args, { what:'decision', text:i.options.getString('text') });
  if (sub === 'action') { const u = i.options.getUser('member'), a = u && (siteAcct(u.id) || null); Object.assign(args, { what:'action', text:i.options.getString('text'), who:a ? a.name : (u ? (await i.guild.members.fetch(u.id).catch(() => null) || {}).displayName || u.username : '') }); }
  if (sub === 'end') Object.assign(args, { what:'end', text:i.options.getString('notes') == null ? undefined : i.options.getString('notes') });
  if (sub === 'cancel') args.what = 'cancel';
  const r = await meetAct(i, 'ctl', args);
  await i.editReply(r && r.err ? `⚠️ ${r.err}` : `${(r && r.msg) || 'Done.'} · **${mcut(m.title, 80)}**`).catch(() => {});
  if (!(r && r.err)) setTimeout(() => meetSync(i.client), 1500);
});
async function onAutocomplete(i) {
  const f = i.options.getFocused(true), q = String(f.value || '').toLowerCase();
  if (f.name === 'training') return i.respond(Object.keys(TRAINING).filter(k => !q || TRAINING[k].label.toLowerCase().includes(q)).slice(0, 25).map(k => ({ name:`${TRAINING[k].label}`.slice(0, 100), value:k }))).catch(() => {});
  if (i.commandName === 'gv' && (f.name === 'player' || f.name === 'name' || f.name === 'game')) {
    const d = await Promise.race([gvNames(), new Promise(r => setTimeout(() => r(GV_NAMES), 2000))]);
    if (f.name === 'player') return i.respond([...new Set([...(q ? [f.value] : []), ...d.list.filter(n => !q || n.toLowerCase().includes(q))])].filter(Boolean).slice(0, 25).map(n => ({ name:String(n).slice(0, 100), value:String(n).slice(0, 20) }))).catch(() => {});
    const gl = [...(f.name === 'game' ? [{ id:'all', title:'🎮 All games' }, { id:'training-center', title:'🏢 Training Center' }, { id:'meeting-hall', title:'🏛️ Meeting Hall' }] : []), ...d.games];
    return i.respond(gl.filter(g => !q || g.title.toLowerCase().includes(q)).slice(0, 25).map(g => ({ name:g.title.slice(0, 100), value:g.id }))).catch(() => {});
  }
  if (f.name === 'meeting') {
    const sub = i.options.getSubcommand(false), vis = MEET_CACHE.filter(m => meetVisible(i, m) && (m.status === 'live' || m.status === 'scheduled' || sub === 'info'));
    return i.respond(vis.filter(m => !q || m.title.toLowerCase().includes(q)).sort((a, b) => a.when - b.when).slice(0, 25).map(m => ({ name:`${m.status === 'live' ? '🔴 ' : ''}${m.title} · ${new Date(m.when).toLocaleString('en-US', { timeZone:'America/New_York', month:'short', day:'numeric', hour:'numeric', minute:'2-digit' })} ET`.slice(0, 100), value:m.id }))).catch(() => {});
  }
  return i.respond([]).catch(() => {});
}

/* ════════════════ 🎮 /gv: Discord ⇄ GameVault ════════════════
   Look things up in the game, and (staff) moderate the game from Discord.
   Actions run as your linked GameVault account (/verify), so the website's own rank rules decide what you may do. */
async function gvInfo(what, q) {
  if (HOOKS) return HOOKS.core.botInfo(HOOKS.db, what, q || '', HOOKS.online ? HOOKS.online() : []);
  return siteApi('gvInfo', { what, q:q || '' });
}
async function gvAct(i, op, args) {
  if (HOOKS && HOOKS.act) return HOOKS.act(i.user.id, op, args);
  return siteApi('gvAct', { discordId:i.user.id, op, args });
}
const gvAgo = ms => ms ? `<t:${Math.floor(ms / 1000)}:R>` : 'never';
const gvDur = s => { const m = String(s || '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(m|min|h|hr|d|w)?/); if (!m) return null; const n = +m[1], u = (m[2] || 'm')[0]; return u === 'm' ? n : u === 'h' ? n * 60 : u === 'd' ? n * 1440 : n * 10080; };
const gvName = o => o.setName('player').setDescription('GameVault username').setRequired(true).setMaxLength(20).setAutocomplete(true);
const gvReason = o => o.setName('reason').setDescription('Reason').setMaxLength(120);
const GV_STAFF_SUBS = new Set(['warn', 'unwarn', 'mute', 'unmute', 'kick', 'gamekick', 'gameban', 'gameunban', 'suspend', 'ban', 'unban', 'announce', 'slowmode', 'lockdown', 'clearchat']);
cmd(0, new SlashCommandBuilder().setName('gv').setDescription('GameVault: look things up in the game, or moderate it from Discord')
  .addSubcommand(s => s.setName('online').setDescription('Who is on GameVault right now, and what they are playing'))
  .addSubcommand(s => s.setName('profile').setDescription('A player\'s GameVault profile').addStringOption(o => o.setName('player').setDescription('GameVault username (default: you)').setMaxLength(20).setAutocomplete(true)).addUserOption(o => o.setName('member').setDescription('…or a Discord member with a linked account')))
  .addSubcommand(s => s.setName('stats').setDescription('GameVault in numbers'))
  .addSubcommand(s => s.setName('games').setDescription('Most played games'))
  .addSubcommand(s => s.setName('game').setDescription('One game: plays, top scores, who\'s playing').addStringOption(o => o.setName('name').setDescription('Game').setRequired(true).setAutocomplete(true)))
  .addSubcommand(s => s.setName('top').setDescription('Leaderboard: most active players and today\'s daily challenge'))
  .addSubcommand(s => s.setName('staff').setDescription('GameVault staff and who is online'))
  .addSubcommand(s => s.setName('chat').setDescription('The latest messages in the GameVault community chat'))
  .addSubcommand(s => s.setName('say').setDescription('Send a message to the GameVault community chat (linked account)').addStringOption(o => o.setName('message').setDescription('Message').setRequired(true).setMaxLength(300)))
  .addSubcommand(s => s.setName('warn').setDescription('Staff: warn a player on GameVault').addStringOption(gvName).addStringOption(o => gvReason(o).setRequired(true)))
  .addSubcommand(s => s.setName('unwarn').setDescription('Staff: remove a warning').addStringOption(gvName))
  .addSubcommand(s => s.setName('mute').setDescription('Staff: mute a player in GameVault chat').addStringOption(gvName).addStringOption(o => o.setName('time').setDescription('e.g. 10m, 2h, 1d (default 10m)').setMaxLength(10)).addStringOption(gvReason))
  .addSubcommand(s => s.setName('unmute').setDescription('Staff: unmute a player').addStringOption(gvName))
  .addSubcommand(s => s.setName('kick').setDescription('Staff: sign a player out of GameVault').addStringOption(gvName))
  .addSubcommand(s => s.setName('gamekick').setDescription('Staff: pull a player out of the game they are playing').addStringOption(gvName).addStringOption(o => o.setName('game').setDescription('Only this game (default: whatever they are in)').setAutocomplete(true)))
  .addSubcommand(s => s.setName('gameban').setDescription('Staff: ban a player from a game or all games').addStringOption(gvName).addStringOption(o => o.setName('game').setDescription('Game, or "all"').setRequired(true).setAutocomplete(true)).addStringOption(o => o.setName('time').setDescription('e.g. 1h, 1d, 7d, or "perm" (default 1d)').setMaxLength(10)).addStringOption(gvReason))
  .addSubcommand(s => s.setName('gameunban').setDescription('Staff: lift a game ban').addStringOption(gvName).addStringOption(o => o.setName('game').setDescription('Game, or "all" (default all)').setAutocomplete(true)))
  .addSubcommand(s => s.setName('suspend').setDescription('Staff: suspend a player from GameVault for a while').addStringOption(gvName).addStringOption(o => o.setName('time').setDescription('e.g. 12h, 3d, 1w').setRequired(true).setMaxLength(10)).addStringOption(gvReason))
  .addSubcommand(s => s.setName('ban').setDescription('Staff: ban a player on GameVault').addStringOption(gvName).addStringOption(o => gvReason(o).setRequired(true)))
  .addSubcommand(s => s.setName('unban').setDescription('Staff: unban a player').addStringOption(gvName))
  .addSubcommand(s => s.setName('announce').setDescription('Admin: post an announcement on the GameVault website').addStringOption(o => o.setName('title').setDescription('Title').setRequired(true).setMaxLength(80)).addStringOption(o => o.setName('message').setDescription('Message').setMaxLength(1000)).addStringOption(o => o.setName('kind').setDescription('Style').addChoices({ name:'ℹ️ Info', value:'info' }, { name:'🎉 Event', value:'event' }, { name:'⚠️ Important', value:'warning' }, { name:'🛠️ Update', value:'update' })))
  .addSubcommand(s => s.setName('slowmode').setDescription('Staff: set GameVault chat slow mode').addIntegerOption(o => o.setName('seconds').setDescription('0 turns it off').setRequired(true).setMinValue(0).setMaxValue(600)))
  .addSubcommand(s => s.setName('lockdown').setDescription('Superadmin: lock or unlock the GameVault website').addBooleanOption(o => o.setName('on').setDescription('On or off').setRequired(true)).addStringOption(gvReason))
  .addSubcommand(s => s.setName('clearchat').setDescription('Staff: clear the GameVault community chat')),
async i => {
  const sub = i.options.getSubcommand();
  if (GV_STAFF_SUBS.has(sub) && levelOf(i.member) < LV.helper) return reply(i, '🔒 That\'s for staff.');
  await i.deferReply({ ephemeral:!['online', 'stats', 'games', 'game', 'top', 'staff', 'profile'].includes(sub) }).catch(() => {});
  const out = x => i.editReply(x).catch(() => {});
  const bad = r => !r || r.err ? out(`⚠️ ${(r && r.err) || 'The website didn\'t answer (it may be waking up). Try again in a minute.'}`) : null;
  // ── look-ups
  if (sub === 'online') {
    const r = await gvInfo('online'); if (bad(r)) return;
    const byWhere = {}; for (const o of r.online) (byWhere[o.where || 'Browsing'] ||= []).push(o);
    return out({ embeds:[emb(`🟢 ${r.total} online on GameVault`, r.total ? Object.entries(byWhere).sort((a, b) => b[1].length - a[1].length).map(([w, l]) => `**${w}** (${l.length})\n${l.slice(0, 15).map(o => `${o.name}${o.rank && o.rank !== 'Member' ? ` · ${o.rank}` : ''}`).join(', ')}`).join('\n\n').slice(0, 4000) : 'Nobody is on right now.', GREEN).setURL(SITE)] });
  }
  if (sub === 'profile') {
    const u = i.options.getUser('member'), q = i.options.getString('player') || (u ? u.id : i.user.id);
    const r = await gvInfo('profile', q); if (bad(r)) return;
    const e = emb(`${r.online ? '🟢' : '⚫'} ${r.name}`, `${r.badge ? `🏷️ **${r.badge}**\n` : ''}**${r.rank}**${r.board ? ' · ⚖️ Management Board' : ''}${r.teams.length ? `\n🧩 ${r.teams.join(', ')}` : ''}`, r.staff ? PURPLE : BLUE)
      .addFields({ name:'Status', value:r.status, inline:true }, { name:'Joined', value:r.created ? `<t:${Math.floor(r.created / 1000)}:D>` : '—', inline:true }, { name:'Last seen', value:r.online ? `Online now${r.where ? ` · ${r.where}` : ''}` : gvAgo(r.lastSeen), inline:true },
        { name:'Plays', value:String(r.plays), inline:true }, { name:'Library', value:`${r.games} games`, inline:true }, { name:'Discord', value:r.linked ? '✅ Linked' : '❌ Not linked', inline:true });
    if (r.top.length) e.addFields({ name:'Most played', value:r.top.join('\n') });
    return out({ embeds:[e] });
  }
  if (sub === 'stats') {
    const r = await gvInfo('stats'); if (bad(r)) return;
    return out({ embeds:[emb('📊 GameVault in numbers', null, PURPLE).setURL(SITE).addFields(
      { name:'👥 Accounts', value:String(r.accounts), inline:true }, { name:'🟢 Online', value:String(r.online), inline:true }, { name:'⭐ Staff', value:String(r.staff), inline:true },
      { name:'🎮 Games', value:String(r.games), inline:true }, { name:'▶️ Total plays', value:r.plays.toLocaleString(), inline:true }, { name:'🎓 Open trainings', value:String(r.trainings), inline:true },
      { name:'📅 Upcoming meetings', value:String(r.meetings), inline:true }, { name:'🐢 Slow mode', value:r.slow ? `${r.slow}s` : 'Off', inline:true }, { name:'🔒 Lockdown', value:r.lockdown ? 'ON' : 'Off', inline:true })] });
  }
  if (sub === 'games') {
    const r = await gvInfo('games'); if (bad(r)) return;
    return out({ embeds:[emb('🎮 Most played on GameVault', r.games.length ? r.games.map((g, n) => `${['🥇', '🥈', '🥉'][n] || `**${n + 1}.**`} **${g.title}** · ${g.plays.toLocaleString()} plays · ${g.players} players`).join('\n') : 'Nothing played yet.', PURPLE).setURL(SITE).setFooter({ text:`${r.list.length} games on GameVault · /gv game for details` })] });
  }
  if (sub === 'game') {
    const r = await gvInfo('game', i.options.getString('name')); if (bad(r)) return;
    const e = emb(`🎮 ${r.title}`, r.desc ? mcut(r.desc, 300) : null, PURPLE).setURL(SITE).addFields({ name:'Plays', value:r.plays.toLocaleString(), inline:true }, { name:'Players', value:String(r.players), inline:true }, { name:'Playing now', value:r.playingNow.length ? r.playingNow.slice(0, 10).join(', ') : 'Nobody', inline:true });
    if (r.best.length) e.addFields({ name:'🏆 Top scores', value:r.best.map((b, n) => `${['🥇', '🥈', '🥉'][n] || `${n + 1}.`} **${b.name}** · ${Number(b.score).toLocaleString()}`).join('\n') });
    return out({ embeds:[e] });
  }
  if (sub === 'top') {
    const r = await gvInfo('top'); if (bad(r)) return;
    return out({ embeds:[emb('🏆 GameVault leaderboard', null, 0xF5B300).setURL(SITE).addFields(
      { name:'Most active players', value:r.players.length ? r.players.map((p, n) => `${['🥇', '🥈', '🥉'][n] || `${n + 1}.`} **${p.name}** · ${p.plays} plays`).join('\n') : '—', inline:true },
      { name:'📅 Today\'s daily challenge', value:r.daily.length ? r.daily.map((d, n) => `${['🥇', '🥈', '🥉'][n] || `${n + 1}.`} **${d.name}** · ${d.r}/10`).join('\n') : 'Nobody yet: play it on the site!', inline:true })] });
  }
  if (sub === 'staff') {
    const r = await gvInfo('staff'); if (bad(r)) return;
    const by = {}; for (const s of r.staff) (by[s.rank] ||= []).push(s);
    return out({ embeds:[emb(`⭐ GameVault staff (${r.staff.length})`, Object.entries(by).map(([rk, l]) => `**${rk}**\n${l.map(s => `${s.online ? '🟢' : '⚫'} ${s.name}${s.board ? ' ⚖️' : ''}`).join(' · ')}`).join('\n\n').slice(0, 4000) || 'No staff yet.', PURPLE).setFooter({ text:'🟢 online on the website · ⚖️ Management Board' })] });
  }
  if (sub === 'chat') {
    const r = await gvInfo('chat'); if (bad(r)) return;
    return out({ embeds:[emb('💬 GameVault community chat', r.chat.length ? r.chat.map(m => `**${m.name}**: ${m.text.replace(/[*_`~|]/g, '')}`).join('\n').slice(0, 4000) : 'Quiet in there.', BLUE).setURL(SITE)] });
  }
  // ── actions (as your linked account)
  const p = (i.options.getString('player') || '').trim(), reason = i.options.getString('reason') || '';
  let op, args;
  if (sub === 'say') { op = 'chat'; args = { text:i.options.getString('message') }; }
  if (sub === 'warn') { op = 'warn'; args = { name:p, reason }; }
  if (sub === 'unwarn') { op = 'unwarn'; args = { name:p }; }
  if (sub === 'mute') { const m = gvDur(i.options.getString('time') || '10m'); if (!m) return out('⚠️ Time like 10m, 2h or 1d.'); op = 'mute'; args = { name:p, minutes:Math.round(m), reason }; }
  if (sub === 'unmute') { op = 'unmute'; args = { name:p }; }
  if (sub === 'kick') { op = 'kick'; args = { name:p }; }
  if (sub === 'gamekick') { op = 'gameKick'; args = { name:p, game:i.options.getString('game') || '' }; }
  if (sub === 'gameban') { const t = (i.options.getString('time') || '1d').toLowerCase(); const perm = /^(perm|forever)/.test(t), m = perm ? 0 : gvDur(t); if (!perm && !m) return out('⚠️ Time like 1h, 1d, 7d or perm.'); op = 'gameBan'; args = { name:p, game:i.options.getString('game'), hours:perm ? 0 : Math.max(1, Math.round(m / 60)), reason }; }
  if (sub === 'gameunban') { op = 'gameUnban'; args = { name:p, game:i.options.getString('game') || 'all' }; }
  if (sub === 'suspend') { const m = gvDur(i.options.getString('time')); if (!m) return out('⚠️ Time like 12h, 3d or 1w.'); op = 'suspend'; args = { name:p, hours:Math.max(1, Math.round(m / 60)), reason }; }
  if (sub === 'ban') { op = 'ban'; args = { name:p, reason }; }
  if (sub === 'unban') { op = 'unban'; args = { name:p }; }
  if (sub === 'announce') { op = 'announce'; args = { title:i.options.getString('title'), body:i.options.getString('message') || '', kind:i.options.getString('kind') || 'info', audience:'all' }; }
  if (sub === 'slowmode') { op = 'slow'; args = { s:i.options.getInteger('seconds') }; }
  if (sub === 'lockdown') { op = 'lockdown'; args = { on:i.options.getBoolean('on'), reason }; }
  if (sub === 'clearchat') { op = 'clearChat'; args = {}; }
  if (!op) return out('Unknown command.');
  const r = await gvAct(i, op, args);
  if (!r) return out('⚠️ The website didn\'t answer. Try again in a minute.');
  if (r.err || r.ok === false) return out(`⚠️ ${r.err || r.reply || 'That didn\'t work.'}`);
  const msg = r.msg || r.reply || (sub === 'say' ? '💬 Sent to the GameVault chat.' : 'Done.');
  await out(`${r.icon || '✅'} ${msg}`.replace(/^(\S+) \1/, '$1'));
  if (sub !== 'say') { const ml = chanByWord(i.guild, 'mod-log'); if (ml) ml.send({ embeds:[emb('🎮 GameVault action from Discord', `${i.user} (${i.member.displayName}) used \`/gv ${sub}\`${p ? ` on **${p}**` : ''}${reason ? `\n**Reason:** ${reason}` : ''}\n${msg}`, ORANGE)], allowedMentions:{ parse:[] } }).catch(() => {}); }
});
let GV_NAMES = { at:0, list:[], games:[] };
async function gvNames() {
  if (Date.now() - GV_NAMES.at < 120000) return GV_NAMES;
  GV_NAMES.at = Date.now();   // don't hammer the site while a request is out
  const [s, g, o] = await Promise.all([gvInfo('staff'), gvInfo('games'), gvInfo('online')]);
  const names = new Set([...(o && o.online || []).map(x => x.name), ...(s && s.staff || []).map(x => x.name), ...((g && g.games) || []).flatMap(x => x.best.map(b => b.name))]);
  GV_NAMES = { at:Date.now(), list:[...names], games:(g && g.list) || [] };
  return GV_NAMES;
}

const HANDLED_BY_OTHER_BOTS = new Set(["warn", "warnings", "unwarn", "timeout", "untimeout", "kick", "ban", "unban", "purge", "slowmode", "lock", "unlock", "lockdown", "note", "notes", "history", "case", "reason", "nick", "restrict", "clearwarnings", "modstats", "voicekick", "role", "report", "appeal", "apply", "userinfo", "serverinfo", "avatar", "afk", "announce", "poll", "remind", "8ball", "coinflip", "roll"]);
for (let k = C.length - 1; k >= 0; k--) if (HANDLED_BY_OTHER_BOTS.has(C[k].data.name)) C.splice(k, 1);
// levels/XP turned off (Dec 2026): /rank and /leaderboard removed, no XP from chat. Saved XP data is kept.
const LEVELS_OFF = new Set(['rank', 'leaderboard']);
for (let k = C.length - 1; k >= 0; k--) if (LEVELS_OFF.has(C[k].data.name)) C.splice(k, 1);

/* ── XP from chat (needs no message content) ── */
const LEVEL_ROLES = [[5, 'Active Player'], [10, 'Level 10'], [15, 'Veteran'], [30, 'Legend'], [50, 'Level 50'], [100, 'Level 100']];
function levelFromXp(xp) { let lvl = 0, need = 100; while (xp >= need) { xp -= need; lvl++; need = 5 * lvl * lvl + 50 * lvl + 100; } return { lvl, into:xp, need }; }

/* keeps a free Render server awake: it visits its own public address every 10 minutes */
function startKeepAlive() {
  const url = process.env.RENDER_EXTERNAL_URL || process.env.KEEPALIVE_URL;
  if (!url) return;
  console.log('Keep-alive on: ' + url);
  setInterval(() => fetch(url.replace(/\/$/, '') + '/api/health').catch(() => {}), 10 * 60000);
}

/* ════════════════ ONE ACTIVE COPY ════════════════
   The bot can run inside the website AND on a PC with the same token. Both would answer every command and post
   every message, so everything showed up twice. Now the copies take turns through the website: only the one holding
   the "lease" acts, the other waits quietly (the copy inside the website always wins). */
let STANDBY = false;
const INSTANCE = `${HOOKS ? 'website' : (process.env.COMPUTERNAME || require('os').hostname() || 'pc')}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
async function leaseTick() {
  let r = null;
  try { r = HOOKS && HOOKS.lease ? HOOKS.lease(INSTANCE, true) : await siteApi('lease', { id:INSTANCE }); } catch (_) {}
  if (!r || typeof r.leader !== 'boolean') return;            // website unreachable: keep doing what we were doing
  const was = STANDBY; STANDBY = !r.leader;
  if (STANDBY && !was) console.log(`💤 Another copy of the bot is active (${String(r.other || 'the website').split(':')[0]}). This copy is waiting quietly so nothing is posted twice.`);
  if (!STANDBY && was) console.log('✅ This copy of the bot is now the active one.');
}

/* ════════════════ CLIENT ════════════════ */
async function getToken() {
  const envFile = path.join(__dirname, '.env');
  if (process.env.DISCORD_TOKEN) return process.env.DISCORD_TOKEN;
  try { const m = fs.readFileSync(envFile, 'utf8').match(/DISCORD_TOKEN=(.+)/); if (m) return m[1].trim(); } catch (_) {}
  const t = await new Promise(r => { const rl = readline.createInterface({ input:process.stdin, output:process.stdout }); rl.question('Paste the bot token, then press Enter: ', a => { rl.close(); r(a.trim()); }); });
  fs.writeFileSync(envFile, `DISCORD_TOKEN=${t}\n`, { mode:0o600 });
  console.log('Saved in .env so you don\'t have to paste it next time.');
  return t;
}

if (process.env.GV_CHECK) { const b = C.map(c => c.data.toJSON()); console.log(JSON.stringify({ count:b.length, names:b.map(x => x.name) })); process.exit(0); }
/* only one copy of the bot may run on a computer: a new start stops any older copy (two copies fight over every button) */
function stopOtherCopies() {
  if (process.env.RENDER || process.platform === 'win32' || HOOKS) return;
  try {
    const out = require('child_process').execSync('ps -axo pid=,command=', { encoding:'utf8' });
    for (const line of out.split('\n')) {
      const m = line.trim().match(/^(\d+)\s+(.*)$/); if (!m) continue;
      const pid = +m[1]; if (pid === process.pid || pid === process.ppid) continue;
      if (/\bnode\b.*\b(bot|dm-setup)\.js\b/.test(m[2])) { try { process.kill(pid, 'SIGKILL'); console.log(`🛑 Stopped an older copy of the bot (process ${pid}).`); } catch (_) {} }
    }
  } catch (_) {}
}
(async () => {
  stopOtherCopies();
  const TOKEN = (await getToken()).replace(/^Bot\s+/i, ''); API_TOKEN = TOKEN;
  await leaseTick(); setInterval(() => leaseTick().catch(() => {}), 30000);
  const client = new Client({ intents:[GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers, GatewayIntentBits.GuildMessages, GatewayIntentBits.GuildModeration], partials:[Partials.GuildMember] });
  { const on = client.on.bind(client); client.on = (ev, fn) => on(ev, ev === 'ready' || ev === 'clientReady' || ev === 'error' ? fn : (...a) => { if (!STANDBY) return fn(...a); }); }   // a waiting copy ignores everything

  client.once('ready', async () => {
    console.log(`✅ Online as ${client.user.tag} in ${client.guilds.cache.size} server(s).`);
    BOT_CLIENT = client;
    if (!STANDBY) internRole(client).catch(e => console.log('Management Intern role: ' + e.message));
    if (!HOOKS) setInterval(() => trTickLocal(client).catch(e => console.log('training timer: ' + e.message)), 60000);   // on the website server, the site runs these
    setTimeout(() => meetSync(client), 15000); setInterval(() => meetSync(client), 60000);   // 📅 meeting channels
    if (HOOKS) {   // let the website ask for Discord ranks and tell us about training
      for (const g of client.guilds.cache.values()) await g.members.fetch().catch(() => {});
      global.GV_BOT = {
        levelOf: id => { const g = client.guilds.cache.first(), m = g && g.members.cache.get(String(id)); return m ? levelOf(m) : 0; },
        onTraining: (evt, r) => { (r && r.session ? sessSync : trSync)(evt, r).catch(e => console.log('training sync: ' + e.message)); },
        onDuty: async (name, on, discordId, mins) => {   // /duty typed on the website: give/take the On Duty role and post in #on-duty
          try {
            const g = client.guilds.cache.first(); if (!g) return;
            if (discordId) {
              const m = await g.members.fetch(String(discordId)).catch(() => null), role = roleByWord(g, 'On Duty');
              if (m && role) await (on ? m.roles.add(role) : m.roles.remove(role)).catch(() => {});
              if (on) DB.duty[discordId] = Date.now(); else { delete DB.duty[discordId]; (DB.dutyTotal ||= {})[discordId] = (DB.dutyTotal[discordId] || 0) + (mins || 0); }
              save();
            }
            const ch = chanByWord(g, 'on-duty'); if (ch) ch.send(`${on ? '🟢' : '🔴'} ${discordId ? `<@${discordId}>` : `**${name}**`} is **${on ? 'on duty' : `off duty after ${mins || 0} min`}** (from the website).`).catch(() => {});
          } catch (e) { console.log('duty sync: ' + e.message); }
        },
      };
      console.log('   🔗 Synced with the GameVault website (training + /link).');
    }
    try { fs.writeFileSync(path.join(__dirname, '.bot-started'), String(Date.now())); } catch (_) {}   // tells dm-setup.js to stop
    client.user.setActivity('GameVault · /help', { type:ActivityType.Playing });
    const logo = ['logo.png', 'GameVault logo.png'].map(f => path.join(__dirname, f)).find(f => fs.existsSync(f));
    if (logo && !client.user.avatar) client.user.setAvatar(logo).then(() => console.log('   🖼️ Logo set as the bot picture.')).catch(e => console.log('   (could not set logo: ' + e.message + ')'));
    const rest = new REST({ version:'10' }).setToken(TOKEN);
    const body = C.map(c => { const d = c.data.toJSON(); if (c.need > 0) d.default_member_permissions = String(PermissionFlagsBits.ManageMessages); d.dm_permission = false; return d; });
    for (const g of client.guilds.cache.values()) {
      try { await rest.put(Routes.applicationGuildCommands(client.user.id, g.id), { body }); console.log(`   ${body.length} commands ready in ${g.name}`); }
      catch (e) { console.log(`   ❌ couldn't add commands in ${g.name}: ${e.message}`); }
    }
    for (const id of Object.keys(DB.giveaways || {})) scheduleGiveaway(client, id);
    scheduleReminders(client);
    for (const g of client.guilds.cache.values()) postTrainingPanel(g, false).then(m => m && console.log('   🎓 Training panel posted in #' + m.channel.name)).catch(() => {});
    for (const g of client.guilds.cache.values()) postVerifyPanel(g, false).then(m => m && console.log('   🔐 Verify panel posted in #' + m.channel.name)).catch(() => {});
    startKeepAlive();
    console.log(process.env.RENDER ? 'Running on Render.' : 'Leave this window open to keep the bot online. Press Ctrl + C to stop.');
  });

  client.on('interactionCreate', async i => {
    try {
      if (!i.inGuild()) return;
      if (i.isAutocomplete()) return await onAutocomplete(i);
      if (i.isChatInputCommand()) {
        const c = C.find(x => x.data.name === i.commandName); if (!c) return;
        if (levelOf(i.member) < c.need) return reply(i, `🔒 That's for **${rankName(c.need)}** and above.`);
        return await c.run(i);
      }
      if ((i.isButton() || i.isModalSubmit() || i.isStringSelectMenu()) && /^tr(_m|_dm|_tm|_pm)?:/.test(i.customId)) return await onTraining(i);
      if ((i.isButton() || i.isModalSubmit()) && /^vf:/.test(i.customId)) return await onVerify(i);
      if (i.isButton() && /^mt:/.test(i.customId)) return await onMeetButton(i);
      if (i.isModalSubmit()) return await onModal(i);
      if (i.isButton() && /^(claim|close):/.test(i.customId)) return await onStaffButton(i);
      if (i.isStringSelectMenu() && i.customId.startsWith('selfrole:')) return await onSelfRole(i);
      if (i.isButton() && i.customId === 'apply2') {
        if (!(DB.applyDraft || {})[i.user.id]) return reply(i, 'Run /apply again to start over.');
        return i.showModal(modal('m_apply2', 'Staff application (page 2 of 2)', APPLY_Q2));
      }
      if (i.isButton() && i.customId === 'gw') {
        const g = (DB.giveaways || {})[i.message.id]; if (!g || g.done) return reply(i, 'This giveaway has ended.');
        const inIt = g.entries.includes(i.user.id);
        g.entries = inIt ? g.entries.filter(x => x !== i.user.id) : [...g.entries, i.user.id]; save();
        await i.update({ embeds:[gwEmbed(g.prize, g.end, g.winners, g.entries.length, g.host)] });
        return i.followUp({ content:inIt ? 'You left the giveaway.' : '🎉 You\'re in! Good luck.', ephemeral:true });
      }
      if (i.isButton() && i.customId.startsWith('rsvp:')) {
        const id = i.customId.split(':')[1], list = ((DB.rsvp ||= {})[id] ||= []), inIt = list.includes(i.user.id);
        DB.rsvp[id] = inIt ? list.filter(x => x !== i.user.id) : [...list, i.user.id]; save();
        const e = EmbedBuilder.from(i.message.embeds[0]), d = e.data.description.replace(/\*\*Going \(\d+\):\*\*[\s\S]*$/, '');
        e.setDescription(d + `**Going (${DB.rsvp[id].length}):** ${DB.rsvp[id].map(x => `<@${x}>`).join(' ') || 'nobody yet'}`);
        await i.update({ embeds:[e] });
        return i.followUp({ content:inIt ? 'Removed you.' : '🙋 You\'re on the list!', ephemeral:true });
      }
    } catch (e) {
      console.error(e);
      const msg = /Missing Permissions|50013/.test(String(e.message)) ? '❌ I\'m missing a permission. Make sure my role is near the top in Server Settings → Roles.' : '❌ Something went wrong: ' + e.message;
      reply(i, msg).catch(() => {});
    }
  });

  /* welcome DM (Dyno handles the welcome message in #general, autoroles, leaves and bans) */
  client.on('guildMemberAdd', async m => {
    if (m.user.bot) return;
    const link = (w, t) => { const c = chanByWord(m.guild, w); return c ? `<#${c.id}>` : t; };
    dm(m.user, emb(`👋 Welcome to ${m.guild.name}!`,
      `Hey ${m.user.username}, glad you're here!\n\n` +
      `📜 Read the rules: ${link('rules', '#rules')}\n` +
      `🎭 Pick your roles: ${link('get-roles', '#get-roles')}\n` +
      `🙋 Say hi: ${link('introductions', '#introductions')}\n` +
      `🎫 Need help? Open a ticket: ${link('open-a-ticket', '#open-a-ticket')}\n\n` +
      `🎮 Play GameVault: ${SITE}\n\n` +
      `🛡️ **Stay safe:** staff will never DM you first asking for your password, account or money. If someone does, report them in ${link('report-a-player', '#report-a-player')}.`));
  });

  /* chat XP / levels are turned off */

  if (require.main === module) process.on('SIGINT', () => { flush(); console.log('\nBot stopped. Data saved.'); process.exit(0); });
  process.prependListener('SIGTERM', () => { try { flush(); } catch (_) {} });
  process.on('unhandledRejection', e => console.error('Error:', e && e.message));
  try { await client.login(TOKEN); }
  catch (e) {
    if (/disallowed intents/i.test(e.message)) console.log('\n❌ Turn on "SERVER MEMBERS INTENT" in the Developer Portal → Bot page, then start again.');
    else if (/token/i.test(e.message)) { console.log('\n❌ That token didn\'t work. Delete the .env file in this folder and start again to paste a new one.'); }
    else console.log('\n❌ ' + e.message);
    if (require.main === module) process.exit(1);          // when running inside the website, keep the website up
  }
})();
