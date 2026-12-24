#!/usr/bin/env node
// Dependency-free governance checks. Run with: npm run validate:governance
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const invite = 'https://discord.gg/mbAgnsdsG';
const inviteUrl = new URL(invite);
const failures = [];
const check = (condition, message) => {
  if (!condition) failures.push(message);
};
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const exists = (relative) => fs.existsSync(path.join(root, relative));
const hasOfficialInvite = (text) => {
  const candidates = text.match(/https:\/\/[^\s<>()"']+/g) ?? [];
  return candidates.some((candidate) => {
    // Accept punctuation around a plain URL, but never accept a different host,
    // path, query, fragment, port, or userinfo as the official invitation.
    const normalized = candidate.replace(/[.,;\]]+$/, '');
    try {
      const url = new URL(normalized);
      return url.origin === inviteUrl.origin && url.pathname === inviteUrl.pathname &&
        url.search === '' && url.hash === '' && url.username === '' && url.password === '';
    } catch {
      return false;
    }
  });
};

const required = [
  'LICENSE', 'LICENSE-DOCS', 'NOTICE', 'TRADEMARKS.md', 'README.md',
  'CONTRIBUTING.md', 'CODE_OF_CONDUCT.md', 'GOVERNANCE.md', 'SECURITY.md',
  'SUPPORT.md', 'CONTRIBUTORS.md', 'docs/COMMUNITY.md', 'docs/LICENSING.md',
];
for (const file of required) check(exists(file) && read(file).trim().length > 0, `${file}: missing or empty`);

const attribution = [
  'SE7ENX — Founded and Created by Abdelkhalek Mammeri',
  'Founder & Project Lead: @Ab40D',
  'Copyright © 2026 Abdelkhalek Mammeri',
];
const attributedFiles = [
  ...required,
  'docs/GOOD_FIRST_ISSUES.md', 'docs/launch/ANNOUNCEMENT.md', 'docs/PRESS_KIT.md',
];
for (const file of attributedFiles) {
  if (!exists(file)) continue;
  const text = read(file);
  for (const identity of attribution) {
    check(text.includes(identity), `${file}: missing attribution: ${identity}`);
  }
}

const apache = read('LICENSE');
check(apache.includes('Apache License') && apache.includes('TERMS AND CONDITIONS FOR USE'), 'LICENSE: Apache-2.0 terms are incomplete');
const docsLicense = read('LICENSE-DOCS');
check(docsLicense.includes('Creative Commons Attribution-NonCommercial-ShareAlike 4.0 International'), 'LICENSE-DOCS: CC BY-NC-SA 4.0 title missing');
check(docsLicense.includes('Section 8 – Interpretation.'), 'LICENSE-DOCS: complete license text missing');

// This is the verbatim MIT text from the existing v0.1.0 tag. Keep it in sync with NOTICE.
const historicalMIT = `MIT License

Copyright (c) 2026 Abdelkhalek Mammeri

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
check(read('NOTICE').includes(historicalMIT), 'NOTICE: historical MIT text is not preserved verbatim');
check(read('NOTICE').includes('5a5353d599c111e10410d94fd0c4fdf66ea15443'), 'NOTICE: v0.1.0 tag commit is not recorded');

const pkg = JSON.parse(read('package.json'));
const lock = JSON.parse(read('package-lock.json'));
check(pkg.license === 'Apache-2.0', 'package.json: license must be Apache-2.0');
check(lock.packages?.['']?.license === 'Apache-2.0', 'package-lock.json: root license must be Apache-2.0');
check(/license\s*=\s*["']Apache-2\.0["']/.test(read('bridge/pyproject.toml')), 'bridge/pyproject.toml: license must be Apache-2.0');
check(read('Dockerfile').includes('org.opencontainers.image.licenses="Apache-2.0"'), 'Dockerfile: image license label must be Apache-2.0');
check(read('Dockerfile').includes('COPY LICENSE NOTICE LICENSE-DOCS TRADEMARKS.md /app/licenses/'), 'Dockerfile: distribution notices are not copied into the image');
const dockerignore = read('.dockerignore');
for (const file of ['LICENSE', 'NOTICE', 'LICENSE-DOCS', 'TRADEMARKS.md']) {
  check(dockerignore.includes(`!${file}`), `.dockerignore: ${file} must be included for the appliance notices`);
}

const discordFiles = [
  'README.md', 'CONTRIBUTING.md', 'SUPPORT.md', 'docs/COMMUNITY.md',
  'docs/GOOD_FIRST_ISSUES.md', 'docs/launch/ANNOUNCEMENT.md',
  'docs/PRESS_KIT.md', '.github/ISSUE_TEMPLATE/config.yml',
];
const templateDir = path.join(root, '.github/ISSUE_TEMPLATE');
for (const entry of fs.readdirSync(templateDir)) {
  if (entry.endsWith('.yml') && entry !== 'config.yml') discordFiles.push(`.github/ISSUE_TEMPLATE/${entry}`);
}
for (const file of discordFiles) {
  if (!exists(file)) {
    failures.push(`${file}: missing Discord integration file`);
    continue;
  }
  check(hasOfficialInvite(read(file)), `${file}: official Discord invite missing`);
}
for (const file of discordFiles) {
  if (!exists(file)) continue;
  const text = read(file);
  for (const stale of ['being prepared — no official link exists yet', 'Discord invite will be added', 'blocked until the official server exists']) {
    check(!text.includes(stale), `${file}: stale Discord blocker remains`);
  }
}

const skipDirs = new Set(['.git', 'node_modules', '.next', '.nuxt', '.output', '.venv', 'dist', 'build', 'out', 'coverage', 'test-results', 'playwright-report', '__pycache__', '.cache', '.arena']);
const markdownFiles = [];
const walk = (directory) => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) walk(path.join(directory, entry.name));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      markdownFiles.push(path.join(directory, entry.name));
    }
  }
};
walk(root);

for (const file of markdownFiles) {
  const relative = path.relative(root, file).split(path.sep).join('/');
  const lines = read(relative).split(/\r?\n/);
  let fence = null;
  for (const line of lines) {
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (fence === marker[1][0]) fence = null;
      continue;
    }
    if (fence) continue;
    const withoutInlineCode = line.replace(/`[^`]*`/g, '');
    for (const match of withoutInlineCode.matchAll(/!?\[[^\]]*\]\(([^)]+)\)/g)) {
      let target = match[1].trim();
      if (target.startsWith('<')) target = target.slice(1, target.indexOf('>'));
      else target = target.split(/\s+/)[0];
      target = target.split('#')[0];
      if (!target || target.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
      try { target = decodeURIComponent(target); } catch { /* leave the literal path for the existence check */ }
      const resolved = target.startsWith('/')
        ? path.join(root, target.slice(1))
        : path.resolve(path.dirname(file), target);
      check(fs.existsSync(resolved), `${relative}: broken internal link ${match[0]}`);
    }
  }
  check(fence === null, `${relative}: unclosed Markdown code fence`);
}

if (failures.length) {
  console.error(`Governance validation failed (${failures.length} issue${failures.length === 1 ? '' : 's'}):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log(`Governance validation passed: ${required.length} required files, ${attributedFiles.length} attribution files, ${discordFiles.length} Discord entry points, ${markdownFiles.length} Markdown files.`);
