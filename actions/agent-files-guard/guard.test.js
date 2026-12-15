'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('./guard.js');

test('protected paths', () => {
  for (const p of [
    'AGENTS.md', 'pkg/AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.cursorrules',
    '.agents/rules/x.md', '.claude/settings.json', '.claude/skills/a/SKILL.md', '.codex/hooks.json',
    '.cursor/rules/a.mdc', '.devin/config.json', 'sub/.claude/x', 'skills/attest/SKILL.md',
    'claude-plugin/.claude-plugin/plugin.json', '.mcp.json', '.github/copilot-instructions.md',
    '.github/instructions/go.instructions.md', '.github/workflows/agent-files-guard.yml', '.amp/settings.json',
  ]) assert.ok(g.isProtectedPath(p), p);
  for (const p of ['README.md', 'docs/agents.md', 'src/claude.ts', 'internal/skillset/x.go', '.github/workflows/ci.yml', 'AGENTS.md.bak/x']) {
    assert.ok(!g.isProtectedPath(p), p);
  }
});

test('references: links, @imports, backtick docs, hook scripts', () => {
  const md = [
    'Read [DESIGN.md](DESIGN.md) and [spec](./docs/specs/a.md#part "t").',
    'See `.claude/rules/endpoints.md` and `internal/config/x.go`.',
    '@docs/extra.md and email me@example.com and @sageox/pkg',
    '[web](https://sageox.ai) [anchor](#x) [up](../outside.md)',
    '[ref]: docs/ref.md',
  ].join('\n');
  const refs = g.extractReferences('AGENTS.md', md);
  for (const r of ['DESIGN.md', 'docs/specs/a.md', '.claude/rules/endpoints.md', 'docs/extra.md', 'docs/ref.md']) {
    assert.ok(refs.has(r), r);
  }
  for (const r of ['internal/config/x.go', 'example.com', 'sageox/pkg', 'outside.md']) assert.ok(!refs.has(r), r);

  const nested = g.extractReferences('pkg/AGENTS.md', '[x](notes.md)');
  assert.ok(nested.has('pkg/notes.md'));

  const hooks = g.extractReferences('.claude/settings.json', JSON.stringify({
    hooks: { SessionStart: [{ hooks: [{ command: '"$CLAUDE_PROJECT_DIR"/scripts/agent/start.sh --x' }, { command: 'bash ./tools/check.py' }] }] },
  }));
  assert.ok(hooks.has('scripts/agent/start.sh'));
  assert.ok(hooks.has('tools/check.py'));
});

test('resolveReferences keeps only paths in the base tree', () => {
  const r = g.resolveReferences(new Set(['DESIGN.md', 'missing.md', 'docs/specs']), new Set(['DESIGN.md']), new Set(['docs/specs']));
  assert.deepEqual([...r.files], ['DESIGN.md']);
  assert.deepEqual([...r.dirs], ['docs/specs/']);
});

test('protectedChanges flags direct, referenced, and renamed-away files', () => {
  const refs = { files: new Set(['DESIGN.md']), dirs: new Set(['docs/specs/']) };
  const hits = g.protectedChanges([
    { filename: 'AGENTS.md' },
    { filename: 'DESIGN.md' },
    { filename: 'docs/specs/x.md' },
    { filename: 'src/main.go' },
    { filename: 'notes/old.md', previous_filename: '.agents/rules/a.md' },
  ], refs);
  assert.deepEqual(hits.map((h) => h.path), ['AGENTS.md', 'DESIGN.md', 'docs/specs/x.md', '.agents/rules/a.md']);
});

function fakeGithub({ publicMembers = [], tree = [], contents = {}, files = [], commits = [], comments = [] }) {
  const calls = { created: [], updated: [] };
  const github = {
    paginate: async (fn, args) => fn(args).then((r) => r.data),
    request: async (_route, { username }) => {
      if (publicMembers.includes(username)) return { status: 204 };
      const e = new Error('Not Found'); e.status = 404; throw e;
    },
    rest: {
      pulls: { listCommits: async () => ({ data: commits }), listFiles: async () => ({ data: files }) },
      git: { getTree: async () => ({ data: { tree, truncated: false } }) },
      repos: {
        getContent: async ({ path }) => ({ data: { encoding: 'base64', size: 10, content: Buffer.from(contents[path] || '').toString('base64') } }),
      },
      issues: {
        listComments: async () => ({ data: comments }),
        createComment: async (a) => calls.created.push(a),
        updateComment: async (a) => calls.updated.push(a),
      },
    },
  };
  return { github, calls };
}

function fakeCore() {
  const core = { failed: null, infos: [], warnings: [] };
  core.info = (m) => core.infos.push(m);
  core.warning = (m) => core.warnings.push(m);
  core.setFailed = (m) => { core.failed = m; };
  const summary = { addHeading: () => summary, addRaw: () => summary, addList: () => summary, write: async () => {} };
  core.summary = summary;
  return core;
}

const baseTree = [
  { path: 'AGENTS.md', type: 'blob' },
  { path: 'DESIGN.md', type: 'blob' },
  { path: 'src', type: 'tree' },
  { path: 'src/main.go', type: 'blob' },
];
const baseContents = { 'AGENTS.md': 'Read [design](DESIGN.md) first.' };

function ctx(author, association) {
  return {
    repo: { owner: 'sageox', repo: 'ox' },
    payload: { pull_request: { number: 7, user: { login: author }, author_association: association, base: { sha: 'base' } } },
  };
}

test('outsider changing a referenced file is blocked and told which file', async () => {
  const { github, calls } = fakeGithub({
    tree: baseTree, contents: baseContents,
    files: [{ filename: 'DESIGN.md' }, { filename: 'src/main.go' }],
    commits: [{ sha: 'aaaaaaaaaaaa', author: { login: 'mallory' } }],
  });
  const core = fakeCore();
  await g.run({ github, context: ctx('mallory', 'CONTRIBUTOR'), core });
  assert.match(core.failed, /DESIGN\.md \(referenced by agent instructions\)/);
  assert.equal(calls.created.length, 1);
  assert.match(calls.created[0].body, /`mallory`/);
});

test('outsider changing only code passes', async () => {
  const { github } = fakeGithub({
    tree: baseTree, contents: baseContents,
    files: [{ filename: 'src/main.go' }],
    commits: [{ sha: 'aaaaaaaaaaaa', author: { login: 'mallory' } }],
  });
  const core = fakeCore();
  await g.run({ github, context: ctx('mallory', 'NONE'), core });
  assert.equal(core.failed, null);
});

test('org member passes, even on AGENTS.md', async () => {
  const { github } = fakeGithub({ files: [{ filename: 'AGENTS.md' }], commits: [{ sha: 'b'.repeat(12), author: { login: 'ryan' } }] });
  const core = fakeCore();
  await g.run({ github, context: ctx('ryan', 'MEMBER'), core });
  assert.equal(core.failed, null);
});

test('member PR carrying an outsider commit is blocked', async () => {
  const { github } = fakeGithub({
    tree: baseTree, contents: baseContents,
    files: [{ filename: '.agents/rules/new.md' }],
    commits: [{ sha: 'c'.repeat(12), author: { login: 'ryan' } }, { sha: 'd'.repeat(12), author: { login: 'mallory' } }],
  });
  const core = fakeCore();
  await g.run({ github, context: ctx('ryan', 'MEMBER'), core });
  assert.match(core.failed, /\.agents\/rules\/new\.md/);
});

test('commit with no linked GitHub account is untrusted', async () => {
  const { github } = fakeGithub({ tree: baseTree, files: [{ filename: 'CLAUDE.md' }], commits: [{ sha: 'e'.repeat(12), author: null }] });
  const core = fakeCore();
  await g.run({ github, context: ctx('ryan', 'MEMBER'), core });
  assert.match(core.failed, /CLAUDE\.md/);
});

test('trusted bot passes; other bots do not', async () => {
  const files = [{ filename: 'AGENTS.md' }];
  let f = fakeGithub({ tree: baseTree, files, commits: [{ sha: 'f'.repeat(12), author: { login: 'devin-ai-integration[bot]' } }] });
  let core = fakeCore();
  await g.run({ github: f.github, context: ctx('devin-ai-integration[bot]', 'NONE'), core });
  assert.equal(core.failed, null);

  f = fakeGithub({ tree: baseTree, files, commits: [{ sha: 'f'.repeat(12), author: { login: 'renovate[bot]' } }] });
  core = fakeCore();
  await g.run({ github: f.github, context: ctx('renovate[bot]', 'NONE'), core });
  assert.match(core.failed, /AGENTS\.md/);
});

test('public org member co-author is trusted', async () => {
  const { github } = fakeGithub({
    publicMembers: ['alex'], tree: baseTree, files: [{ filename: 'AGENTS.md' }],
    commits: [{ sha: '1'.repeat(12), author: { login: 'ryan' } }, { sha: '2'.repeat(12), author: { login: 'alex' } }],
  });
  const core = fakeCore();
  await g.run({ github, context: ctx('ryan', 'MEMBER'), core });
  assert.equal(core.failed, null);
});

test('re-run updates the existing comment instead of adding another', async () => {
  const { github, calls } = fakeGithub({
    tree: baseTree, files: [{ filename: 'AGENTS.md' }],
    commits: [{ sha: '3'.repeat(12), author: { login: 'mallory' } }],
    comments: [{ id: 42, body: `${g.MARKER}\nold` }],
  });
  const core = fakeCore();
  await g.run({ github, context: ctx('mallory', 'FIRST_TIME_CONTRIBUTOR'), core });
  assert.equal(calls.created.length, 0);
  assert.equal(calls.updated[0].comment_id, 42);
});

test('same-repo merge-queue branch is skipped; a fork with that branch name is not', async () => {
  const files = [{ filename: 'AGENTS.md' }];
  const commits = [{ sha: '4'.repeat(12), author: { login: 'mallory' } }];
  const queue = ctx('trunk-io[bot]', 'NONE');
  queue.payload.pull_request.head = { ref: 'trunk-merge/pr-12/abc', repo: { full_name: 'sageox/ox' } };
  let f = fakeGithub({ tree: baseTree, files, commits });
  let core = fakeCore();
  await g.run({ github: f.github, context: queue, core });
  assert.equal(core.failed, null);

  const fork = ctx('mallory', 'NONE');
  fork.payload.pull_request.head = { ref: 'trunk-merge/pr-12/abc', repo: { full_name: 'mallory/ox' } };
  f = fakeGithub({ tree: baseTree, files, commits });
  core = fakeCore();
  await g.run({ github: f.github, context: fork, core });
  assert.match(core.failed, /AGENTS\.md/);
});

test('guard action itself is protected', () => {
  assert.ok(g.isProtectedPath('actions/agent-files-guard/guard.js'));
  assert.ok(g.isProtectedPath('actions/agent-files-guard/action.yml'));
});

test('root-level hook scripts are references', () => {
  const refs = g.extractReferences('.claude/settings.json', JSON.stringify({
    hooks: { Stop: [{ hooks: [{ command: 'bash hook.sh' }, { command: '"$CLAUDE_PROJECT_DIR"/check.py' }] }] },
  }));
  assert.ok(refs.has('hook.sh'));
  assert.ok(refs.has('check.py'));
});

test('lists GitHub caps or truncates fail closed for outsiders', async () => {
  const commits = [{ sha: '5'.repeat(12), author: { login: 'mallory' } }];
  let f = fakeGithub({ tree: baseTree, contents: baseContents, files: [{ filename: 'src/main.go' }], commits });
  let core = fakeCore();
  const c = ctx('mallory', 'NONE');
  c.payload.pull_request.changed_files = 3500;
  await g.run({ github: f.github, context: c, core });
  assert.match(core.failed, /more files than GitHub lists/);

  f = fakeGithub({ tree: baseTree, contents: baseContents, files: [{ filename: 'src/main.go' }], commits });
  f.github.rest.git.getTree = async () => ({ data: { tree: baseTree, truncated: true } });
  core = fakeCore();
  await g.run({ github: f.github, context: ctx('mallory', 'NONE'), core });
  assert.match(core.failed, /base tree too large/);
});

test('member PR with more commits than GitHub lists is not trusted blindly', async () => {
  const { github } = fakeGithub({ tree: baseTree, files: [{ filename: 'AGENTS.md' }], commits: [{ sha: '6'.repeat(12), author: { login: 'ryan' } }] });
  const core = fakeCore();
  const c = ctx('ryan', 'MEMBER');
  c.payload.pull_request.commits = 300;
  await g.run({ github, context: c, core });
  assert.match(core.failed, /AGENTS\.md/);
});

test('a protected or referenced symlink protects its target', async () => {
  const tree = [
    { path: 'AGENTS.md', type: 'blob', mode: '100644' },
    { path: 'CHANGELOG.md', type: 'blob', mode: '120000', sha: 'link-sha' },
    { path: 'cmd', type: 'tree' },
    { path: 'cmd/ox', type: 'tree' },
    { path: 'cmd/ox/release_notes.md', type: 'blob', mode: '100644' },
  ];
  const { github } = fakeGithub({
    tree, contents: { 'AGENTS.md': 'See [changes](CHANGELOG.md).' },
    files: [{ filename: 'cmd/ox/release_notes.md' }],
    commits: [{ sha: '7'.repeat(12), author: { login: 'mallory' } }],
  });
  github.rest.git.getBlob = async ({ file_sha }) => {
    assert.equal(file_sha, 'link-sha');
    return { data: { encoding: 'base64', content: Buffer.from('cmd/ox/release_notes.md').toString('base64') } };
  };
  const core = fakeCore();
  await g.run({ github, context: ctx('mallory', 'NONE'), core });
  assert.match(core.failed, /cmd\/ox\/release_notes\.md/);
});

test('outside PR never uses the members token', async () => {
  let looked = 0;
  const realFetch = global.fetch;
  global.fetch = async () => { looked += 1; return { status: 204 }; };
  try {
    const { github } = fakeGithub({ tree: baseTree, files: [{ filename: 'AGENTS.md' }], commits: [{ sha: '8'.repeat(12), author: { login: 'priv' } }] });
    const core = fakeCore();
    await g.run({ github, context: ctx('mallory', 'NONE'), core, memberToken: 't' });
    assert.equal(looked, 0);
    assert.match(core.failed, /AGENTS\.md/);
  } finally {
    global.fetch = realFetch;
  }
});

test('trusted bot PR still checks private members with the token', async () => {
  const realFetch = global.fetch;
  global.fetch = async () => ({ status: 204 });
  try {
    const { github } = fakeGithub({
      tree: baseTree, files: [{ filename: 'AGENTS.md' }],
      commits: [{ sha: '9'.repeat(12), author: { login: 'devin-ai-integration[bot]' } }, { sha: 'a'.repeat(12), author: { login: 'priv' } }],
    });
    const core = fakeCore();
    await g.run({ github, context: ctx('devin-ai-integration[bot]', 'NONE'), core, memberToken: 't' });
    assert.equal(core.failed, null);
  } finally {
    global.fetch = realFetch;
  }
});
