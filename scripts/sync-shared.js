#!/usr/bin/env node
/* Copies shared/*.js to the places that need them (functions deploy only packages functions/). Run before deploy/tests. */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const targets = ['functions/src/shared', 'web/public/js/shared'];
for (const t of targets) {
  fs.mkdirSync(path.join(root, t), { recursive: true });
  for (const f of fs.readdirSync(path.join(root, 'shared')).filter(f => f.endsWith('.js')))
    fs.copyFileSync(path.join(root, 'shared', f), path.join(root, t, f));
}
console.log('shared synced ->', targets.join(', '));
