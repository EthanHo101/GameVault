[README.md](https://github.com/user-attachments/files/35921618/README.md)
# GameVault 1.0

Free 3D worlds, live chat, multiplayer, announcements and full moderation, with a real server behind it.

```
gamevault-server/
├── server.js          ← the server (Node.js)
├── lib/core.js        ← every rule of the site (ranks, bans, chat commands…), enforced on the server
├── lib/catalog.js     ← the list of games
├── public/index.html  ← the website (the same file also works offline as a demo)
├── package.json
├── Dockerfile         ← optional: run anywhere with Docker
└── render.yaml        ← optional: one-click deploy on Render
```

## Run it on your computer

1. Install **Node.js 18 or newer** from https://nodejs.org
2. Open a terminal in this folder and run:
   ```
   npm install
   npm start
   ```
3. Open **http://localhost:3000**. Anyone on your Wi-Fi can join at `http://YOUR-COMPUTER-IP:3000`.

The first time it starts, the terminal shows the **first sign-in passwords** for the two Owner accounts (also saved in `data/FIRST_LOGIN.txt`).

## Built-in accounts

Two Owner accounts are created automatically the first time the server starts: **GameVault** and **EthanH2905** (EthanH2905 is protected and can never be demoted, banned, muted, warned or kicked).

- Their first passwords come from the secret settings `GAMEVAULT_PASSWORD` and `ETHAN_PASSWORD`. If you don't set them, the server makes random one-time passwords and shows them **once**, in the server log and in `data/FIRST_LOGIN.txt`. Delete that file after signing in.
- Both accounts are asked to choose a new password at their first sign-in.
- Owner, Co-Owner and Superadmin are account ranks with no access code. Give ranks with `/rank Name superadmin` in chat or from the moderation panel.
- Admin and Moderator access codes are **off** unless you set `ADMIN_CODE` / `MOD_CODE`.

## Put it online (so anyone can join)

Any host that runs Node.js and supports WebSockets works. Pick one:

**Render (easiest)**
1. Put this folder in a GitHub repository.
2. On https://render.com choose **New → Blueprint** and pick the repo. It reads `render.yaml`, including a 1 GB disk for the data.
3. Fill in the secret settings when asked: `GAMEVAULT_PASSWORD`, `ETHAN_PASSWORD`, and (optionally) `ADMIN_CODE` / `MOD_CODE`.

A persistent disk needs a paid Render plan. Without a disk, data resets whenever the server restarts.

**Railway / Fly.io:** deploy the folder as a Node app (or use the Dockerfile). Attach a volume and set `DATA_DIR` to its path.

**Your own server or VPS:** `docker build -t gamevault . && docker run -d -p 3000:3000 -v gamevault-data:/data gamevault`. Put it behind HTTPS (for example Caddy or Nginx) so passwords are encrypted in transit.

## Settings (environment variables)

| Name | What it does | Default |
|---|---|---|
| `PORT` | Port to listen on | `3000` |
| `DATA_DIR` | Where `db.json` and `sessions.json` are saved | `./data` |
| `GAMEVAULT_PASSWORD` | First password for the GameVault Owner account (only used when it's first created) | random, shown once |
| `ETHAN_PASSWORD` | First password for EthanH2905 (only used when it's first created) | random, shown once |
| `ADMIN_CODE` | Access code for the Admin rank | off |
| `MOD_CODE` | Access code for the Moderator rank | off |

Keep these secret: set them in your host's settings, never in files you share.

## What the server does

- **Accounts:** passwords are hashed with scrypt and a per-user salt. Sessions are random tokens. Sign-in is throttled after 8 wrong tries.
- **Rules on the server:** every action (ranks, bans, mutes, lockdown, announcements, gifts, reviews, chat) is checked on the server by `lib/core.js`, so editing the page in a browser can't grant powers. Each person is only sent what they're allowed to see; password hashes never leave the server.
- **Live updates:** chat, announcements, lockdown, rank changes and the online list reach everyone instantly over WebSockets.
- **Multiplayer:** people in the same 3D world see each other's heroes (with their avatars, name tags and chat bubbles).
- **Moderation:** staff can **kick** people (disconnects them and signs them out). Banning also kicks.
- **Data:** everything is saved to `DATA_DIR/db.json`. Back that file up to keep your site safe.
- **Health check:** `GET /api/health`.

## Offline demo

Opening `public/index.html` straight from disk (no server) runs the same site in **offline demo** mode: everything works, but it's saved only in that browser and nobody else can see it. The top bar shows **Offline demo** vs **N online**.

## Notes

- The 3D engine (Three.js) loads from a public CDN the first time a world is opened, so players need internet access.
- Scores and game saves are reported by the player's browser, so a determined cheater could fake a high score. Ranks, bans and moderation can't be faked.
