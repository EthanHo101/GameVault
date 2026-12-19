/* ══════════════════════════════════════════════════════════════════════
   GameVault server
   · Serves the site (public/index.html) and a WebSocket API at /ws
   · Every action is checked by lib/core.js on the server, so ranks and bans can't be faked
   · Passwords: scrypt with a per-user salt. Sessions: random tokens.
   · Data is saved to DATA_DIR/db.json (atomic writes), and to a private GitHub Gist when GITHUB_TOKEN is set (cloud-save.js)
   Env: PORT, DATA_DIR, ADMIN_CODE, MOD_CODE, GAMEVAULT_PASSWORD, ETHAN_PASSWORD, DISCORD_TOKEN (optional bot)
   ══════════════════════════════════════════════════════════════════════ */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { WebSocketServer } = require('ws');
const Core = require('./lib/core.js');
const { GAMES } = require('./lib/catalog.js');

const PORT = +process.env.PORT || 3000;
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC = path.join(__dirname, 'public');
fs.mkdirSync(DATA_DIR, { recursive:true });

/* ── crypto ── */
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const codeHash = c => sha('gamevault:' + c);
// Admin / Moderator access codes only work if you set them as secret settings. There are no built-in codes.
const CODE_HASHES = {};
if (process.env.ADMIN_CODE) CODE_HASHES.admin = codeHash(process.env.ADMIN_CODE);
if (process.env.MOD_CODE) CODE_HASHES.mod = codeHash(process.env.MOD_CODE);
function hashPass(name, pw) { const salt = crypto.randomBytes(16).toString('hex'); return `s1$${salt}$${crypto.scryptSync(String(pw), salt, 32).toString('hex')}`; }
function checkPass(name, pw, stored) {
  if (!stored || !stored.startsWith('s1$')) return false;
  const [, salt, hash] = stored.split('$'), test = crypto.scryptSync(String(pw), salt, 32);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}
const core = Core.createCore({ games:GAMES, hashPass, checkPass, codeHash, codeHashes:CODE_HASHES, uid:() => crypto.randomBytes(8).toString('hex'),
  // Discord sync (filled in by discord-bot.js when it runs inside this server)
  discordLevel: id => (global.GV_BOT && global.GV_BOT.levelOf ? global.GV_BOT.levelOf(id) : 0),
  onTraining: (evt, r, by) => { if (global.GV_BOT && global.GV_BOT.onTraining) global.GV_BOT.onTraining(evt, r, by); },
  onDuty: (name, on, discordId, mins) => { if (global.GV_BOT && global.GV_BOT.onDuty) global.GV_BOT.onDuty(name, on, discordId, mins); } });

/* ── storage ── */
const DB_FILE = path.join(DATA_DIR, 'db.json'), SESS_FILE = path.join(DATA_DIR, 'sessions.json');
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return d; } };
let db = Core.migrate(readJSON(DB_FILE, null));
let sessions = readJSON(SESS_FILE, {});                 // token -> { name, at }
const oneTime = () => crypto.randomBytes(6).toString('base64url');
const ethanPassword = process.env.ETHAN_PASSWORD || oneTime(), gamevaultPassword = process.env.GAMEVAULT_PASSWORD || oneTime();
const seeded = core.seed(db, { ethanPassword, gamevaultPassword, gamevaultFixed:!!process.env.GAMEVAULT_PASSWORD, ethanFixed:!!process.env.ETHAN_PASSWORD });
if (seeded.ethanCreated || seeded.gamevaultCreated) {
  // Only shown the very first time the accounts are created. Both must be changed at first sign-in.
  let msg = 'First sign-in passwords (each account is asked to change it straight away):\n';
  if (seeded.gamevaultCreated) msg += `  GameVault  (Owner):            ${process.env.GAMEVAULT_PASSWORD ? '(the GAMEVAULT_PASSWORD you set)' : gamevaultPassword}\n`;
  if (seeded.ethanCreated) msg += `  EthanH2905 (protected Owner):  ${process.env.ETHAN_PASSWORD ? '(the ETHAN_PASSWORD you set)' : ethanPassword}\n`;
  fs.writeFileSync(path.join(DATA_DIR, 'FIRST_LOGIN.txt'), msg + 'Delete this file after you have signed in.\n');
  console.log('\n' + '═'.repeat(64) + '\n' + msg + '═'.repeat(64) + '\n');
}
if (!CODE_HASHES.admin && !CODE_HASHES.mod) console.log('Access codes are off. Set ADMIN_CODE / MOD_CODE to enable them.');
let saveTimer = null;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    for (const [f, data] of [[DB_FILE, db], [SESS_FILE, sessions]]) { const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(data)); fs.renameSync(tmp, f); }
  }, 400);
}
persist();
/* cloud save: keeps members safe when Render wipes the disk (see cloud-save.js) */
const cloud = require('./cloud-save.js');
cloud.start(() => ({ db, sessions }));

/* ── HTTP ── */
const TYPES = { '.html':'text/html; charset=utf-8', '.js':'application/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.ico':'image/x-icon', '.json':'application/json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  // frame-ancestors lets GameVault run inside Discord (as a Discord Activity) but nowhere else
  const headers = { 'X-Content-Type-Options':'nosniff', 'Referrer-Policy':'same-origin', 'Content-Security-Policy':"frame-ancestors 'self' https://discord.com https://*.discord.com https://*.discordsays.com" };
  if (url === '/api/bot' && req.method === 'POST') return botApi(req, res, headers);
  if (url === '/api/health') { res.writeHead(200, { ...headers, 'Content-Type':'application/json' }); return res.end(JSON.stringify({ ok:true, online:online().length, members:Object.keys(db.accounts).length })); }
  let file = path.normalize(path.join(PUBLIC, url === '/' ? 'index.html' : url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403, headers); return res.end('Forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) file = path.join(PUBLIC, 'index.html');      // single-page app
    fs.readFile(file, (e, buf) => {
      if (e) { res.writeHead(404, headers); return res.end('Not found'); }
      res.writeHead(200, { ...headers, 'Content-Type':TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control':'no-cache' });
      res.end(buf);
    });
  });
});

/* ── the Discord bot running on a PC asks the site to verify people ──
   Each request is signed with the bot token, which the site also has as DISCORD_TOKEN. Nothing else can call it. */
/* Discord commands that act in the game: they run as the member's linked GameVault account, so the site's own rank rules decide what's allowed */
const BOT_OPS = new Set(['chat', 'warn', 'unwarn', 'mute', 'unmute', 'kick', 'gameKick', 'gameBan', 'gameUnban', 'suspend', 'ban', 'unban', 'announce', 'slow', 'lockdown', 'clearChat',
  'staffChat', 'trainingRequest', 'trainingAct', 'trainingStep', 'trainingHost', 'trainingJoin', 'trainingSection', 'trainingGrade', 'trainingCancelSession', 'trainingCtl', 'trainingCmd']);
function botAct(discordId, op, args) {
  const a = Object.values(db.accounts).find(x => x.discordId && String(x.discordId) === String(discordId || ''));
  if (!a) return { err:'Your Discord isn’t linked to a GameVault account yet. Use /verify first.' };
  if (!BOT_OPS.has(op)) return { err:'That can’t be done from Discord.' };
  args = args && typeof args === 'object' ? args : {};
  if (op === 'chat') args = { text:String(args.text || '').replace(/^\/+/, '').slice(0, 300) };   // plain chat only, no site commands
  if (op === 'trainingCmd') { op = 'chat'; args = { text:'/training ' + String(args.text || '').replace(/^\/+/, '').slice(0, 200) }; }   // only /training … site commands
  const res = core.run(db, { name:a.name }, op, args, { online:online() });
  if (res.kick) kick(res.kick, res.msg);
  if (res.gameKick) gameKick(res.gameKick.name, res.gameKick.game, res.msg || res.reply);
  persist(); pushAll();
  return res;
}
// only one copy of the Discord bot may act at a time (website copy or a PC copy): the newest live one keeps the lease
let botLease = null;
function leaseBot(id, force) {
  const t = Date.now(); id = String(id || '').slice(0, 80);
  if (force || !botLease || botLease.id === id || t - botLease.at > 90000) { botLease = { id, at:t }; return { leader:true }; }
  return { leader:false, other:botLease.id };
}
function botApi(req, res, headers) {
  const out = (code, obj) => { res.writeHead(code, { ...headers, 'Content-Type':'application/json' }); res.end(JSON.stringify(obj)); };
  const key = String(process.env.DISCORD_TOKEN || '').replace(/^Bot\s+/i, '').trim();
  if (!key) return out(503, { err:'The website has no DISCORD_TOKEN set on Render.' });
  let body = '';
  req.on('data', d => { body += d; if (body.length > 8000) req.destroy(); });
  req.on('end', () => {
    const want = crypto.createHmac('sha256', key).update(body).digest('hex'), got = String(req.headers['x-gv-sig'] || '');
    if (got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return out(401, { err:'Bad signature.' });
    let m; try { m = JSON.parse(body); } catch (_) { return out(400, { err:'Bad request.' }); }
    if (!m || Math.abs(Date.now() - (+m.t || 0)) > 5 * 60000) return out(401, { err:'Request too old.' });
    const a = m.args || {}; let r;
    if (m.op === 'verifyStart') r = core.verifyStart(db, String(a.name || '').slice(0, 30), String(a.discordId || ''), String(a.tag || '').slice(0, 40));
    else if (m.op === 'verifyFinish') r = core.verifyFinish(db, String(a.discordId || ''), String(a.code || '').slice(0, 10));
    else if (m.op === 'linkCode') r = core.linkCode(db, String(a.discordId || ''), String(a.tag || '').slice(0, 40));
    else if (m.op === 'lease') return out(200, leaseBot(a.id, false));
    else if (m.op === 'gvInfo') return out(200, core.botInfo(db, String(a.what || ''), String(a.q || '').slice(0, 40), online()));
    else if (m.op === 'gvAct') return out(200, botAct(a.discordId, String(a.op || ''), a.args));
    else if (m.op === 'meetFeed') return out(200, { meetings:core.meetFeed(db), siteBot:!!global.GV_BOT });
    else if (m.op === 'meetAct') r = core.meetDiscord(db, String(a.discordId || ''), String(a.op || ''), a.args && typeof a.args === 'object' ? a.args : {});
    else return out(400, { err:'Unknown request.' });
    persist(); pushAll(); out(200, r);
  });
}

/* ── WebSocket ── */
const wss = new WebSocketServer({ server, path:'/ws', maxPayload:128 * 1024 });
const conns = new Set(), fails = new Map();
const send = (c, m) => { if (c.ws.readyState === 1) c.ws.send(JSON.stringify(m)); };
const actorOf = c => ({ name:c.name, codeRole:c.codeRole });
function online() {
  const seen = new Map();
  for (const c of conns) if (c.name && db.accounts[Core.key(c.name)]) seen.set(Core.key(c.name), { name:db.accounts[Core.key(c.name)].name, where:c.where || '', rank:db.accounts[Core.key(c.name)].rank });
  return [...seen.values()];
}
let pushTimer = null;
function pushAll() {                      // send every client its own filtered view (debounced)
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { const on = online(); for (const c of conns) send(c, { t:'state', state:core.view(db, actorOf(c), { online:on, server:true }) }); }, 60);
}
function kick(name, why) {
  const k = Core.key(name);
  for (const [tok, s] of Object.entries(sessions)) if (Core.key(s.name) === k) delete sessions[tok];
  for (const c of conns) if (c.name && Core.key(c.name) === k) { send(c, { t:'kicked', why }); c.name = null; c.codeRole = null; }
}
function gameKick(name, game, why) {   // pull someone out of a game (or every game) without signing them out
  const k = Core.key(name);
  for (const c of conns) if (c.name && Core.key(c.name) === k && (game === '*' || (c.pos && c.pos.w === game) || c.where === game)) { send(c, { t:'gamekick', game, why }); if (game === '*' || (c.pos && c.pos.w === game)) c.pos = null; }
}
wss.on('connection', (ws, req) => {
  const c = { ws, name:null, codeRole:null, where:'', pos:null, bucket:30, last:Date.now(), alive:true, sb:60, sl:Date.now() };
  conns.add(c);
  ws.on('pong', () => { c.alive = true; });
  ws.on('message', raw => {
    // rate limit: 30 messages burst, refills 6/s (position updates are cheap and excluded)
    let m; try { m = JSON.parse(raw); } catch (_) { return; }
    if (m.t !== 'pos' && m.t !== 'sync') { const t = Date.now(); c.bucket = Math.min(30, c.bucket + (t - c.last) / 1000 * 6); c.last = t; if (c.bucket < 1) return send(c, { t:'res', id:m.id, res:{ err:'Slow down a little.' } }); c.bucket--; }
    if (m.t === 'hello') {
      const s = m.token && sessions[m.token];
      if (s && db.accounts[Core.key(s.name)]) c.name = db.accounts[Core.key(s.name)].name;
      send(c, { t:'welcome', name:c.name });
      return pushAll();
    }
    if (m.t === 'where') { c.where = String(m.where || '').slice(0, 40); return pushAll(); }
    // shared worlds: relay game events to everyone else in the same world (the world's host runs the monsters)
    if (m.t === 'sync') {
      if (!c.name || !c.pos || String(m.w || '') !== c.pos.w) return;
      const t = Date.now(); c.sb = Math.min(60, c.sb + (t - c.sl) / 1000 * 30); c.sl = t; if (c.sb < 1) return; c.sb--;
      if (m.d && m.d.k === 'chat') {   // Training Center chat: relayed live to people in the center, never saved
        const a = db.accounts[Core.key(c.name)], txt = String(m.d.text || '').replace(/[<>]/g, '').trim().slice(0, 200);
        if (!a || a.status !== 'active' || (a.mutedUntil || 0) > Date.now() || !txt) return;
        m.d = { k:'chat', text:Core.maskBad ? Core.maskBad(txt) : txt };
      }
      const d = JSON.stringify(m.d === undefined ? null : m.d); if (d.length > 8000) return;
      const out = JSON.stringify({ t:'sync', w:c.pos.w, from:c.name, d:m.d });
      for (const o of conns) if (o !== c && o.name && o.pos && o.pos.w === c.pos.w && t - o.pos.at < IDLE_MS && o.ws.readyState === 1) o.ws.send(out);
      return;
    }
    if (m.t === 'pos' && c.name && m.w && core.gameBanOf(db, c.name, String(m.w).slice(0, 40))) {   // banned from this game: no position, no sync
      c.pos = null; const t = Date.now(); if (!c.gkAt || t - c.gkAt > 4000) { c.gkAt = t; send(c, { t:'gamekick', game:String(m.w).slice(0, 40), why:'You are banned from this game.' }); } return;
    }
    if (m.t === 'pos' && m.leave) { c.pos = null; return; }   // left the game
    if (m.t === 'pos') { const who = pn(c); if (who && m.w) { const fresh = !c.pos || c.pos.w !== String(m.w).slice(0, 40) || Date.now() - c.pos.at > 8000; c.since = fresh ? Date.now() : c.since; } if (who && m.w && c.name && !c.pos) for (const o of conns) if (o !== c && o.name === c.name && o.pos) { c.since = o.since || c.since; o.pos = null; }   // came back on a new connection (phones): drop the old ghost
    if (who && m.w) c.pos = { w:String(m.w).slice(0, 40), x:+m.x || 0, y:+m.y || 0, z:+m.z || 0, f:+m.f || 0, mv:!!m.mv, sw:!!m.sw, fp:!!m.fp, s:String(m.s || '').slice(0, 80), at:Date.now(), moved:(() => { const o = c.pos, now = Date.now(); if (!o || o.w !== String(m.w).slice(0, 40) || m.mv || Math.abs(o.x - (+m.x || 0)) + Math.abs(o.z - (+m.z || 0)) + Math.abs(o.f - (+m.f || 0)) > 0.05 || m.act) return now; return o.moved || now; })() }; return; }
    if (m.t !== 'op') return;
    const { id, op } = m, args = m.args || {};
    if (op === 'signout') { if (m.token) delete sessions[m.token]; c.name = null; c.codeRole = null; persist(); send(c, { t:'res', id, res:{ ok:true } }); return pushAll(); }
    if (op === 'codeLogout') { c.codeRole = null; send(c, { t:'res', id, res:{ ok:true } }); return pushAll(); }
    if (op === 'signin' || op === 'codeLogin') {          // brute-force protection per account / per connection
      const k = op === 'signin' ? 'u:' + Core.key(args.name) : 'c:' + (req.socket.remoteAddress || '');
      const f = fails.get(k); if (f && f.until > Date.now()) return send(c, { t:'res', id, res:{ err:`Too many failed attempts. Try again in ${Math.ceil((f.until - Date.now()) / 60000)} min.` } });
    }
    const res = core.run(db, actorOf(c), op, args, { online:online() });
    if ((op === 'signin' || op === 'codeLogin') && res.err) {
      const k = op === 'signin' ? 'u:' + Core.key(args.name) : 'c:' + (req.socket.remoteAddress || '');
      const f = fails.get(k) || { n:0, until:0 }; f.n++; if (f.n >= 8) { f.until = Date.now() + 5 * 60000; f.n = 0; } fails.set(k, f);
    }
    if (res.ok && (op === 'signin' || op === 'signup')) {
      c.name = res.data.name; const token = crypto.randomBytes(24).toString('hex');
      sessions[token] = { name:c.name, at:Date.now() }; res.data.token = token;
    }
    if (res.ok && op === 'codeLogin') c.codeRole = res.data.role;
    if (res.kick) kick(res.kick, res.msg);
    if (res.gameKick) gameKick(res.gameKick.name, res.gameKick.game, res.msg || res.reply);
    if (res.resetAll) { sessions = Object.fromEntries(Object.entries(sessions).filter(([, s]) => db.accounts[Core.key(s.name)])); for (const x of conns) if (x.name && !db.accounts[Core.key(x.name)]) x.name = null; }
    send(c, { t:'res', id, res });
    if (res.alert) for (const x of conns) if (x !== c && core.who(db, actorOf(x)).lvl >= 1) send(x, { t:'alert', text:res.alert });
    persist(); pushAll();
  });
  ws.on('close', () => { conns.delete(c); pushAll(); });
});
/* live player positions: 10 times a second, each world gets everyone else's position.
   Players stay visible to everyone while they're in the game, even with the tab in the background;
   only 20 minutes without moving takes them out (and tells them why). */
const IDLE_MS = 20 * 60000;
// guests (not signed in) are shown too, as “Guest 1234”
function pn(c) { return c.name || c.guest || (c.guest = 'Guest ' + (1000 + Math.floor(Math.random() * 9000))); }
setInterval(() => {
  const worlds = new Map(), t = Date.now();
  for (const c of conns) if (c.pos && pn(c) && (t - c.pos.at > IDLE_MS || t - (c.pos.moved || c.pos.at) > IDLE_MS)) { send(c, { t:'gamekick', game:'*', why:'💤 You were idle for 20 minutes, so you left the game. Come back any time!' }); c.pos = null; }
  for (const c of conns) if (c.pos && pn(c)) { if (!worlds.has(c.pos.w)) worlds.set(c.pos.w, []); worlds.get(c.pos.w).push(c); }
  for (const [w, list] of worlds) for (const c of list) {
    const host = (list.filter(o => o.name).length ? list.filter(o => o.name) : list).reduce((a, b) => ((a.since || 0) <= (b.since || 0) ? a : b));   // guests can't run the world
    const others = list.filter(o => o !== c && Core.key(pn(o)) !== Core.key(pn(c))).map(o => { const a = o.name && db.accounts[Core.key(o.name)]; return { n:a ? a.name : pn(o), guest:!o.name, r:a ? a.rank : 'member', av:a && a.avatar, ...o.pos, idle:t - (o.pos.moved || o.pos.at) > 120000 }; });
    const ha = host.name && db.accounts[Core.key(host.name)];
    send(c, { t:'players', w, list:others, host:ha ? ha.name : pn(host) });
  }
}, 100);
/* training: 15-minute reminders and closing requests nobody picked up in 7 days */
setInterval(() => { try { if (core.tick(db)) { persist(); pushAll(); } } catch (e) { console.error('training tick', e); } }, 30000);
/* heartbeat + refresh every 30s (mutes expiring, "x min ago") */
setInterval(() => { for (const c of conns) { if (!c.alive) { c.ws.terminate(); conns.delete(c); continue; } c.alive = false; try { c.ws.ping(); } catch (_) {} } pushAll(); }, 30000);

server.listen(PORT, () => console.log(`GameVault running on http://localhost:${PORT}  (data: ${DATA_DIR})`));
process.on('SIGTERM', async () => {
  clearTimeout(saveTimer); fs.writeFileSync(DB_FILE, JSON.stringify(db)); fs.writeFileSync(SESS_FILE, JSON.stringify(sessions));
  setTimeout(() => process.exit(0), 20000).unref();          // never hang a shutdown
  await cloud.save(() => ({ db, sessions }), 'shutting down');
  process.exit(0);
});
/* Discord bot: runs alongside the site when DISCORD_TOKEN is set (see discord-bot.js) */
if (process.env.DISCORD_TOKEN) {
  global.GV_HOOKS = { get db() { return db; }, core, persist:() => { persist(); pushAll(); }, online:() => online(), act:botAct, lease:leaseBot };   // lets the bot share training, /link and its data with the site
  try { require('./discord-bot.js'); console.log('Discord bot starting…'); }
  catch (e) { console.log('Discord bot could not start: ' + e.message); }
}
module.exports = { server };
