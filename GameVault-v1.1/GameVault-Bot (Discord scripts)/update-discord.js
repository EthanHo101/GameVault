// GameVault: make the Discord server match the December website update.
//  1. Adds 📘・training-guides to 🛠️ STAFF HQ (same permissions as 📖・staff-handbook: all staff read, leaders post)
//     and posts the trainer guide there: how sessions work, the 8 session roles, host controls,
//     a guide for every section with interview questions, and chat presets. The first post is pinned.
//     Running it again replaces the bot's own old posts in that channel, so it never doubles up.
//  2. Updates the topic of #training-requests (new requests ping the host rank + @Management Team)
//     and #training-request (how to join a session and pick a role).
//  Nothing else is changed, nothing is deleted except the bot's own old guide posts.
// Run:  cd ~/Downloads/GameVault-Bot && node update-discord.js
const fs = require('fs'), path = require('path'), readline = require('readline');
const GUILD = '1578529737532383253';
const API = 'https://discord.com/api/v10';
const SITE = 'https://gamevault-z516.onrender.com';
const PURPLE = 0x7C3AED, GREEN = 0x22C55E, BLUE = 0x0EA5E9, GOLD = 0xF5B300;

let token = process.env.DISCORD_TOKEN;
if (!token) { try { const m = fs.readFileSync(path.join(__dirname, '.env'), 'utf8').match(/DISCORD_TOKEN=(.+)/); if (m) token = m[1].trim(); } catch (_) {} }
if (!token) { console.log('❌ No token found. Put this file in the GameVault-Bot folder (next to .env).'); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function api(method, route, body) {
  for (;;) {
    const res = await fetch(API + route, { method, headers:{ Authorization:'Bot ' + token, 'Content-Type':'application/json', 'X-Audit-Log-Reason':'GameVault December update' }, body: body ? JSON.stringify(body) : undefined });
    if (res.status === 429) { const j = await res.json().catch(() => ({})); await sleep(Math.ceil((j.retry_after || 1) * 1000) + 250); continue; }
    const data = res.status === 204 ? {} : await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${res.status} ${data && data.message || ''}`);
    return data;
  }
}
const ask = q => new Promise(r => { const rl = readline.createInterface({ input:process.stdin, output:process.stdout }); rl.question(q, a => { rl.close(); r(a.trim()); }); });
const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

/* ── the guide posts ── */
const E = (title, description, color = PURPLE, fields) => ({ title, description, color, ...(fields ? { fields } : {}) });
const GUIDE = [
  E('📘 Trainer & host guide', [
    'Everything for running staff training on the website. Read this before you host.',
    '',
    '**How a session works**',
    `1. Host it from the mod panel → 🎓 Training, from Coach Rex in the Training Center, or with \`/training host all\` in website chat.`,
    '2. Trainees join with `/training join` (or the 🎭 role picker). Staff can join to help with a role.',
    '3. Run the sections in order: 👋 Intro → 📝 Rules quiz → 🎯 Practice yard → 🧭 Situations → 🎤 Interview.',
    '4. Grade everyone. **Pass** gives the new rank on the website and on Discord.',
    '',
    '**The session panel** (opens on its own, or 📋 in the Training Center)',
    '🎛️ **Run**: start/end sections, 📣 announce, 💬 chat presets, host controls',
    '👥 **People**: who has which role, trainee scores, remove someone',
    '📘 **Guide**: the steps for every section (also below)',
    '🗒️ **Notes**: private notes, saved on your device',
    '',
    'New training requests in #training-requests now ping the host rank **and** @Management Team.',
  ].join('\n'), PURPLE),
  E('🎭 Session roles', 'Staff can join any live session with a role. Pick one from the 🎭 role picker (mod panel → Training, or talk to Coach Rex), or type `/training join <role>`.', BLUE, [
    { name:'🤝 Co-host', value:'Runs every section and can send announcements. *Head Moderator+*', inline:true },
    { name:'🎖️ Ranker', value:'Grades trainees and gives the new rank when they pass. One per session. *Head Moderator+*', inline:true },
    { name:'🎤 Interviewer', value:'Runs the Interview section. One per session. *Head Moderator+*', inline:true },
    { name:'🎯 Practice Lead', value:'Runs the Practice yard. One per session. *Moderator+*', inline:true },
    { name:'📝 Grader', value:'Sees everyone\'s scores live to help grade. *Moderator+*', inline:true },
    { name:'🗒️ Note-taker', value:'Writes notes for the host. *Trial Moderator+*', inline:true },
    { name:'🎓 Mentor', value:'Supports trainees and answers questions. *Trial Moderator+*', inline:true },
    { name:'👀 Observer', value:'Watches the session. *Helper+*', inline:true },
    { name:'🎓 Trainee', value:'Takes the training. Helpers → Trial, Trial Mods → Ride Along, Head Mods → Admin Training.', inline:true },
  ]),
  E('🎛️ Host controls', [
    'Use the buttons in the session panel, or type these in website chat:',
    '`/training lock` · `/training unlock`: stop or allow new trainees joining',
    '`/training roles close` · `/training roles open`: stop or allow staff picking roles',
    '`/training kick <name>`: remove someone (a trainee\'s request goes back to waiting)',
    '`/training announce <message>`: show a banner to everyone in the session (host + co-host)',
    '`/startsection <name>` · `/endsection` · `/graderesults` · `/cancel training`',
    '',
    'Only the host or the 🎖️ Ranker can grade. The host can always do everything.',
  ].join('\n'), GOLD),
  E('📘 Section guides', 'Follow these and every training goes the same way.', GREEN, [
    { name:'👋 Introduction', value:'Greet everyone and introduce your helpers. Explain the sections and that everyone gets feedback. Check everyone can see the training panel.' },
    { name:'📝 Rules quiz', value:'Start it and tell trainees it\'s open. Watch the scores fill in. End it when everyone is done (about 5 minutes). 6/8 or better is a solid pass.' },
    { name:'🎯 Practice yard', value:'Send everyone to the Practice Yard (left side). Ask for at least 5 cases each. Look out for over-punishing. 70%+ is good.' },
    { name:'🧭 Situations', value:'Open it and give them a few minutes. Talk through any wrong answers afterwards.' },
    { name:'🎤 Interview', value:'Take each trainee to an interview room. Ask 3 to 5 questions (below). Look for calm, fair, honest answers.' },
    { name:'🎓 Results', value:'Pass if they did well overall, not perfect in everything. For "Not yet", always write clear, kind feedback.' },
    { name:'Interview questions', value:'• Why do you want this rank?\n• Someone breaks a rule and says "everyone does it". What do you do?\n• A friend asks you to unmute them early. What do you say?\n• How would you handle a player who is upset and arguing with you?\n• You made a mistake punishing someone. What do you do?\n• How active can you be each week?\n• What would you do if you saw another staff member abusing their powers?' },
  ]),
  E('💬 Chat presets', 'These are one tap in the session panel. Copy them here if you\'re hosting from Discord voice.', PURPLE, [
    { name:'Start', value:'• Welcome to your training! I\'m your host today. We\'ll do a rules quiz, situations, the practice yard and an interview.\n• Please be honest and take your time. Nobody fails for asking a question.' },
    { name:'Quiz / Situations', value:'• The Rules quiz is now open in your training panel. Answer every question, no rush.\n• No looking up answers please. This is about what YOU would do.' },
    { name:'Practice yard', value:'• Head to the Practice Yard on the left. Walk up to a practice player and press E.\n• Try to do at least 5 cases. Your score is sent to me live.' },
    { name:'Interview', value:'• Interview time. Please come to your interview room when I call your name.\n• Thanks, that\'s the interview done. Wait in the hall for results.' },
    { name:'Results', value:'• Grading now. You\'ll get a notification with your result and feedback.\n• Congratulations to everyone who passed! 🎉\n• If you didn\'t pass this time, read your feedback and request again when ready. You\'ve got this!' },
  ]),
];
const TOPICS = [
  ['training-requests', 'New training requests land here and ping the host rank + @Management Team. Accept, host or deny on the website mod panel.'],
  ['training-request', `Request staff training here. Live sessions: type /training join on ${SITE} (staff can pick a helper role like Ranker or Co-host).`],
];

(async () => {
  console.log('\n🎓 GameVault Discord update\n');
  const me = await api('GET', '/users/@me');
  let channels = await api('GET', `/guilds/${GUILD}/channels`);
  const cat = channels.find(c => c.type === 4 && norm(c.name).includes('staffhq'));
  const handbook = channels.find(c => c.type === 0 && norm(c.name).includes('staffhandbook'));
  let guides = channels.find(c => c.type === 0 && norm(c.name).includes('trainingguides'));
  const topicHits = TOPICS.map(([w, t]) => [channels.find(c => c.type === 0 && norm(c.name).endsWith(norm(w))), t]);

  console.log(`📘・training-guides: ${guides ? 'found, the guide posts will be replaced' : `will be created in ${cat ? cat.name : '(no STAFF HQ found, top of the list)'}`}`);
  for (const [c, t] of topicHits) console.log(`${c ? '# ' + c.name : '⏭️  channel not found'}${c ? ' → new topic' : ''}`);
  if ((await ask('\nType yes to continue: ')).toLowerCase() !== 'yes') { console.log('Cancelled. Nothing changed.'); return; }

  let ok = 0, fail = 0;
  const step = async (label, fn) => { try { await fn(); console.log('  ✅ ' + label); ok++; } catch (e) { console.log(`  ⚠️  ${label}: ${e.message}`); fail++; } };

  /* 1. the channel */
  const overwrites = handbook ? handbook.permission_overwrites : cat ? cat.permission_overwrites : undefined;
  const topic = 'How to host and help with staff training: session roles, host controls, section guides and chat presets.';
  if (!guides) await step('created 📘・training-guides', async () => {
    guides = await api('POST', `/guilds/${GUILD}/channels`, { name:'📘・training-guides', type:0, topic, parent_id:cat ? cat.id : undefined, permission_overwrites:overwrites,
      position:handbook ? handbook.position + 1 : undefined });
  });
  else await step('# ' + guides.name, () => api('PATCH', `/channels/${guides.id}`, { topic }));

  /* 2. replace the bot's old posts, then post + pin the guide */
  if (guides) {
    const old = (await api('GET', `/channels/${guides.id}/messages?limit=50`)).filter(m => m.author && m.author.id === me.id);
    for (const m of old) await api('DELETE', `/channels/${guides.id}/messages/${m.id}`).catch(() => {});
    if (old.length) console.log(`  🧹 removed ${old.length} old guide post(s)`);
    let first = null;
    for (const e of GUIDE) await step('posted ' + e.title, async () => { const m = await api('POST', `/channels/${guides.id}/messages`, { embeds:[e] }); if (!first) first = m; });
    if (first) await step('pinned the guide', () => api('PUT', `/channels/${guides.id}/pins/${first.id}`));
  }

  /* 3. topics */
  for (const [c, t] of topicHits) if (c) await step('topic for #' + c.name, () => api('PATCH', `/channels/${c.id}`, { topic:t }));

  console.log(`\n🎉 Done. ${ok} done, ${fail} skipped.` + (fail ? ' Send the ⚠️ lines to Claude if you want them fixed.' : ''));
})().catch(e => { console.log('\n❌ ' + e.message + '\nSend this to Claude.'); process.exit(1); });
