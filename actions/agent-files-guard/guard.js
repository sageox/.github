'use strict';

const path = require('node:path');

const PROTECTED_FILE_NAMES = new Set([
  'AGENTS.md',
  'AGENT.md',
  'CLAUDE.md',
  'CLAUDE.local.md',
  'GEMINI.md',
  'SKILL.md',
  '.cursorrules',
  '.windsurfrules',
  '.clinerules',
  '.mcp.json',
  'mcp.json',
]);

const PROTECTED_DIR_NAMES = new Set([
  '.agents',
  '.amp',
  '.claude',
  '.claude-plugin',
  'claude-plugin',
  '.clinerules',
  '.codex',
  '.continue',
  '.cursor',
  '.cursor-plugin',
  'cursor-plugin',
  '.devin',
  '.gemini',
  '.goose',
  '.roo',
  '.windsurf',
  'skills',
]);

const PROTECTED_EXACT = new Set([
  '.github/copilot-instructions.md',
  '.github/workflows/agent-files-guard.yml',
]);

const PROTECTED_PREFIXES = ['.github/instructions/', '.github/prompts/', '.github/agents/', 'actions/agent-files-guard/'];

const DEFAULT_TRUSTED_BOTS = ['devin-ai-integration[bot]'];

function isProtectedPath(p) {
  if (PROTECTED_EXACT.has(p)) return true;
  if (PROTECTED_PREFIXES.some((pre) => p.startsWith(pre))) return true;
  const parts = p.split('/');
  if (PROTECTED_FILE_NAMES.has(parts[parts.length - 1])) return true;
  return parts.slice(0, -1).some((d) => PROTECTED_DIR_NAMES.has(d));
}

// Text files whose links, @imports and hook commands make other files "directly referenced".
function isInstructionSource(p) {
  return isProtectedPath(p) && /\.(md|mdc|txt|json|jsonc|toml|ya?ml)$|(^|\/)\.(cursor|windsurf|cline)rules$/.test(p);
}

function normalize(p) {
  const n = path.posix.normalize(p).replace(/^\.\//, '').replace(/\/+$/, '');
  return n === '.' || n.startsWith('../') || n.startsWith('/') ? null : n;
}

function extractReferences(file, content) {
  const raw = new Set();
  for (const m of content.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) raw.add(m[1]);
  for (const m of content.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm)) raw.add(m[1]);
  for (const m of content.matchAll(/(?:^|[\s(`'"])@([\w.~\-/]+\.[A-Za-z0-9]+)/g)) raw.add(m[1]);
  for (const m of content.matchAll(/`([\w.\-/]+\.(?:md|mdc))`/g)) raw.add(m[1]);
  if (/\.(json|jsonc|toml|ya?ml)$/.test(file)) {
    for (const m of content.matchAll(/(?<![\w.\-])(?:\$\{?[A-Z_]*(?:PROJECT|REPO|WORKSPACE)[A-Z_]*\}?\/|\.\/)?((?:[\w.\-]+\/)*[\w.\-]+\.(?:sh|bash|zsh|py|js|mjs|cjs|ts|rb|pl|ps1|md))/g)) raw.add(m[1]);
  }
  const dir = path.posix.dirname(file);
  const out = new Set();
  for (let r of raw) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(r) || r.startsWith('#')) continue;
    r = decodeURIComponentSafe(r.split('#')[0].split('?')[0]);
    if (!r) continue;
    const candidates = r.startsWith('/') ? [r.slice(1)] : [path.posix.join(dir, r), r];
    for (const c of candidates) {
      const n = normalize(c);
      if (n) out.add(n);
    }
  }
  return out;
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

// Keep only references that exist in the base tree; a directory reference protects everything under it.
function resolveReferences(candidates, treePaths, treeDirs) {
  const files = new Set();
  const dirs = new Set();
  for (const c of candidates) {
    if (treePaths.has(c)) files.add(c);
    else if (treeDirs.has(c)) dirs.add(c + '/');
  }
  return { files, dirs };
}

function protectedChanges(changedFiles, refs) {
  const hits = [];
  for (const f of changedFiles) {
    for (const p of [f.filename, f.previous_filename].filter(Boolean)) {
      if (isProtectedPath(p)) hits.push({ path: p, why: 'agent instruction file' });
      else if (refs.files.has(p) || [...refs.dirs].some((d) => p.startsWith(d))) {
        hits.push({ path: p, why: 'referenced by agent instructions' });
      }
    }
  }
  const seen = new Set();
  return hits.filter((h) => !seen.has(h.path) && seen.add(h.path));
}

const MAX_SOURCES = 500;
const MAX_LISTED_COMMITS = 250;
const MAX_LISTED_FILES = 3000;

const MARKER = '<!-- sageox:agent-files-guard -->';

function commentBody(hits, untrusted) {
  const files = hits.map((h) => `- \`${h.path}\` (${h.why})`).join('\n');
  return `${MARKER}
Thanks for the contribution! For security, SageOx only accepts changes to agent instruction files (\`AGENTS.md\`, \`CLAUDE.md\`, \`.agents/\`, \`.claude/\`, skills, MCP config, and files they reference) from SageOx maintainers.

Please drop the changes to these files from this PR and we'll review the rest:

${files}

If you think the agent instructions need an update, open an issue describing it and a maintainer will make the change.

<sub>Untrusted author(s): ${untrusted.map((u) => `\`${u}\``).join(', ')}</sub>`;
}

async function isOrgMember(github, org, login, memberToken) {
  try {
    const r = await github.request('GET /orgs/{org}/public_members/{username}', { org, username: login });
    if (r.status === 204) return true;
  } catch (e) {
    if (e.status !== 404) throw e;
  }
  if (!memberToken) return false;
  const res = await fetch(`https://api.github.com/orgs/${org}/members/${encodeURIComponent(login)}`, {
    headers: { authorization: `Bearer ${memberToken}`, accept: 'application/vnd.github+json' },
    redirect: 'manual',
  });
  return res.status === 204;
}

async function untrustedAuthors({ github, org, pr, commits, trustedBots, memberToken }) {
  const prAuthor = pr.user.login;
  const trusted = new Set(trustedBots);
  if (['OWNER', 'MEMBER'].includes(pr.author_association)) trusted.add(prAuthor);
  // An outside PR fails on its author alone; skipping private lookups keeps public output from revealing private members.
  if (!trusted.has(prAuthor)) memberToken = '';
  const logins = new Set([prAuthor]);
  const unlinked = [];
  for (const c of commits) {
    if (c.author && c.author.login) logins.add(c.author.login);
    else unlinked.push(`${c.sha.slice(0, 9)} (author not linked to a GitHub account)`);
  }
  const bad = [];
  for (const login of logins) {
    if (trusted.has(login)) continue;
    if (login.endsWith('[bot]') || !(await isOrgMember(github, org, login, memberToken))) bad.push(login);
  }
  return [...bad, ...unlinked];
}

async function listTree(github, owner, repo, sha) {
  const { data } = await github.rest.git.getTree({ owner, repo, tree_sha: sha, recursive: 'true' });
  const files = new Set();
  const dirs = new Set();
  const symlinks = new Map();
  for (const e of data.tree) {
    (e.type === 'tree' ? dirs : files).add(e.path);
    if (e.mode === '120000') symlinks.set(e.path, e.sha);
  }
  return { files, dirs, symlinks, truncated: data.truncated };
}

async function referencedByInstructions(github, owner, repo, baseSha) {
  const tree = await listTree(github, owner, repo, baseSha);
  const sources = [...tree.files].filter(isInstructionSource);
  if (tree.truncated || sources.length > MAX_SOURCES) return null;
  const candidates = new Set();
  for (const f of sources) {
    const { data } = await github.rest.repos.getContent({ owner, repo, path: f, ref: baseSha });
    if (data.encoding !== 'base64' || data.size > 1_000_000) continue;
    const text = Buffer.from(data.content, 'base64').toString('utf8');
    for (const r of extractReferences(f, text)) candidates.add(r);
  }
  const refs = resolveReferences(candidates, tree.files, tree.dirs);
  // A protected symlink (e.g. CHANGELOG.md -> cmd/ox/release_notes.md) protects the file it points to.
  // The contents API follows in-repo symlinks, so read the link's blob, whose content is the target path.
  for (const [link, sha] of tree.symlinks) {
    if (!isProtectedPath(link) && !refs.files.has(link)) continue;
    const { data } = await github.rest.git.getBlob({ owner, repo, file_sha: sha });
    const target = normalize(path.posix.join(path.posix.dirname(link), Buffer.from(data.content, 'base64').toString('utf8').trim()));
    if (!target) continue;
    const more = resolveReferences([target], tree.files, tree.dirs);
    for (const f of more.files) refs.files.add(f);
    for (const d of more.dirs) refs.dirs.add(d);
  }
  return refs;
}

// Only people with push access can create branches in the base repo, so a fork cannot fake this.
function isSameRepoMergeQueue(pr, owner, repo) {
  const head = pr.head || {};
  return Boolean(head.repo && head.repo.full_name === `${owner}/${repo}` && /^(trunk-merge|gh-readonly-queue)\//.test(head.ref || ''));
}

async function run({ github, context, core, trustedBots = DEFAULT_TRUSTED_BOTS, memberToken = '', comment = true }) {
  const pr = context.payload.pull_request;
  if (!pr) {
    core.info('Not a pull request; nothing to check.');
    return;
  }
  const { owner, repo } = context.repo;
  const org = owner;
  const pull_number = pr.number;

  if (isSameRepoMergeQueue(pr, owner, repo)) {
    core.info(`Merge-queue candidate ${pr.head.ref}; its PRs were checked on their own.`);
    return;
  }

  const commits = await github.paginate(github.rest.pulls.listCommits, { owner, repo, pull_number, per_page: 100 });
  const untrusted = await untrustedAuthors({ github, org, pr, commits, trustedBots, memberToken });
  if (commits.length >= MAX_LISTED_COMMITS || (pr.commits && commits.length < pr.commits)) {
    untrusted.push(`commits beyond the first ${commits.length} (GitHub lists at most ${MAX_LISTED_COMMITS})`);
  }
  if (untrusted.length === 0) {
    core.info(`All authors are ${org} members or trusted bots.`);
    return;
  }
  core.info(`Untrusted author(s): ${untrusted.join(', ')}`);

  const files = await github.paginate(github.rest.pulls.listFiles, { owner, repo, pull_number, per_page: 100 });
  const refs = await referencedByInstructions(github, owner, repo, pr.base.sha);
  const incomplete = [];
  if (files.length >= MAX_LISTED_FILES || (pr.changed_files && files.length < pr.changed_files)) {
    incomplete.push(`PR changes more files than GitHub lists (${files.length} listed)`);
  }
  if (!refs) incomplete.push(`base tree too large to scan for references (truncated or over ${MAX_SOURCES} instruction files)`);
  const hits = protectedChanges(files, refs || { files: new Set(), dirs: new Set() });
  for (const why of incomplete) hits.push({ path: '(could not verify)', why });

  if (hits.length === 0) {
    core.info('No agent instruction files or files they reference are changed.');
    return;
  }

  const list = hits.map((h) => `${h.path} (${h.why})`).join('\n  ');
  await core.summary
    .addHeading('Agent files guard: blocked', 2)
    .addRaw(`Only ${org} members may change agent instruction files or files they reference.\n\n`)
    .addList(hits.map((h) => `${h.path} (${h.why})`))
    .addRaw(`\nUntrusted author(s): ${untrusted.join(', ')}\n`)
    .write();

  if (comment) {
    try {
      const comments = await github.paginate(github.rest.issues.listComments, { owner, repo, issue_number: pull_number, per_page: 100 });
      const existing = comments.find((c) => c.body && c.body.includes(MARKER));
      const body = commentBody(hits, untrusted);
      if (existing) await github.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
      else await github.rest.issues.createComment({ owner, repo, issue_number: pull_number, body });
    } catch (e) {
      core.warning(`Could not comment on the PR: ${e.message}`);
    }
  }

  core.setFailed(`Changes by non-${org} authors touch agent instruction files:\n  ${list}`);
}

module.exports = {
  isProtectedPath,
  isInstructionSource,
  extractReferences,
  resolveReferences,
  protectedChanges,
  untrustedAuthors,
  isSameRepoMergeQueue,
  commentBody,
  run,
  MARKER,
};
