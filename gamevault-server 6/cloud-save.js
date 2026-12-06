/* GameVault cloud save
   Render's free plan wipes the disk on every restart, so the members file is also kept in a
   private GitHub Gist and loaded back when the server starts.
   · Needs GITHUB_TOKEN (a token with only the "gist" scope) in Render → Environment.
   · The backup is encrypted (AES-256-GCM) with a key made from that token, so the Gist alone is unreadable.
   · Saves every 2 minutes when something changed, and right before Render stops the server.
   Without GITHUB_TOKEN this file does nothing and the site works exactly as before. */
const crypto = require('crypto');
const zlib = require('zlib');
const fs = require('fs');

const TOKEN = process.env.GITHUB_TOKEN || '';
const DESC = 'GameVault data backup (automatic, encrypted). Do not edit.';
const FILE = 'gamevault-backup.json';
const API = process.env.GITHUB_API || 'https://api.github.com';
let gistId = process.env.GIST_ID || null;
let disabled = !TOKEN;
let lastHash = '';

const key = () => crypto.createHash('sha256').update('gamevault-cloud-save:' + (process.env.BACKUP_KEY || TOKEN)).digest();
const gh = async (method, route, body) => {
  const r = await fetch(API + route, { method, headers:{ Authorization:'Bearer ' + TOKEN, Accept:'application/vnd.github+json', 'User-Agent':'GameVault', 'Content-Type':'application/json' }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`GitHub ${r.status} ${(await r.text()).slice(0, 120)}`);
  return r.status === 204 ? null : r.json();
};

function seal(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([c.update(zlib.gzipSync(JSON.stringify(obj))), c.final()]);
  return JSON.stringify({ v:1, at:new Date().toISOString(), iv:iv.toString('base64'), tag:c.getAuthTag().toString('base64'), data:data.toString('base64') });
}
function open(text) {
  const p = JSON.parse(text), d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(p.iv, 'base64'));
  d.setAuthTag(Buffer.from(p.tag, 'base64'));
  return { at:p.at, ...JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(Buffer.from(p.data, 'base64')), d.final()])).toString('utf8')) };
}

async function findGist() {
  if (gistId) return gistId;
  for (let page = 1; page <= 10; page++) {
    const list = await gh('GET', `/gists?per_page=100&page=${page}`);
    const hit = list.find(g => g.description === DESC && g.files && g.files[FILE]);
    if (hit) return (gistId = hit.id);
    if (list.length < 100) break;
  }
  return null;
}

/* Called before the server reads its data files: puts the saved members back on disk. */
async function restore(dbFile, sessFile) {
  if (disabled) { console.log('☁️  Cloud save is off (no GITHUB_TOKEN). Members reset when Render restarts.'); return; }
  try {
    const id = await findGist();
    if (!id) { console.log('☁️  Cloud save: no backup yet. One will be made in a couple of minutes.'); return; }
    const g = await gh('GET', `/gists/${id}`), f = g.files[FILE];
    const text = f.truncated ? await (await fetch(f.raw_url)).text() : f.content;
    let saved;
    try { saved = open(text); }
    catch (_) {
      disabled = true;   // never overwrite a backup we can't read
      console.log('☁️  Cloud save: the backup can\'t be unlocked (the GITHUB_TOKEN changed?). Cloud saving is paused so it isn\'t overwritten. Set BACKUP_KEY to the old token to unlock it.');
      return;
    }
    if (saved.db) fs.writeFileSync(dbFile, JSON.stringify(saved.db));
    if (saved.sessions) fs.writeFileSync(sessFile, JSON.stringify(saved.sessions));
    lastHash = crypto.createHash('sha1').update(JSON.stringify({ db:saved.db, sessions:saved.sessions })).digest('hex');
    console.log(`☁️  Cloud save: restored ${Object.keys((saved.db && saved.db.accounts) || {}).length} accounts (saved ${saved.at}).`);
  } catch (e) {
    disabled = true;   // if we couldn't read the backup, never replace it with an empty one
    console.log('☁️  Cloud save: could not load the backup: ' + e.message + '. Cloud saving is paused for this run so the backup isn\'t overwritten. Check GITHUB_TOKEN, then restart.');
  }
}

/* Uploads the current data if anything changed since the last upload. */
async function save(getData, why = '') {
  if (disabled) return false;
  const data = getData(), json = JSON.stringify(data), hash = crypto.createHash('sha1').update(json).digest('hex');
  if (hash === lastHash) return true;
  try {
    const content = seal(data), id = await findGist();
    if (id) await gh('PATCH', `/gists/${id}`, { files:{ [FILE]:{ content } } });
    else gistId = (await gh('POST', '/gists', { description:DESC, public:false, files:{ [FILE]:{ content } } })).id;
    lastHash = hash;
    console.log(`☁️  Cloud save: saved ${Object.keys((data.db && data.db.accounts) || {}).length} accounts${why ? ` (${why})` : ''}.`);
    return true;
  } catch (e) { console.log('☁️  Cloud save failed: ' + e.message); return false; }
}

function start(getData, everyMs = 120000) {
  if (disabled) return;
  setInterval(() => save(getData), everyMs).unref();
}

module.exports = { restore, save, start, get enabled() { return !disabled; } };
