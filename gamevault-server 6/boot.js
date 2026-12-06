/* Starts GameVault: first loads the cloud save (if GITHUB_TOKEN is set), then runs the server. */
const fs = require('fs'), path = require('path');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive:true });
require('./cloud-save.js')
  .restore(path.join(DATA_DIR, 'db.json'), path.join(DATA_DIR, 'sessions.json'))
  .finally(() => require('./server.js'));
