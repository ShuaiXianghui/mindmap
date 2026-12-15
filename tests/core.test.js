const test = require('node:test');
const assert = require('node:assert/strict');
const Core = require('../app.js');

// ===== markdownToNodeData =====
test('markdownToNodeData parses headings and nested bullets', () => {
  const md = [
    '# Python Learning',
    '## Basics',
    '- Variables',
    '  - int & str',
    '  - list & dict',
    '- Control Flow',
    '## Advanced',
    '### Async',
    '1. asyncio',
    '2. aiohttp',
  ].join('\n');

  const root = Core.markdownToNodeData(md, 'Fallback');
  assert.ok(root);
  assert.equal(root.topic, 'Python Learning');
  assert.equal(root.children.length, 2);

  const basics = root.children[0];
  assert.equal(basics.topic, 'Basics');
  assert.equal(basics.children.length, 2);
  assert.equal(basics.children[0].topic, 'Variables');
  assert.deepEqual(
    basics.children[0].children.map((c) => c.topic),
    ['int & str', 'list & dict']
  );
  assert.equal(basics.children[1].topic, 'Control Flow');

  const adv = root.children[1];
  assert.equal(adv.topic, 'Advanced');
  assert.equal(adv.children[0].topic, 'Async');
  assert.deepEqual(
    adv.children[0].children.map((c) => c.topic),
    ['asyncio', 'aiohttp']
  );
});

test('markdownToNodeData handles plain indented outlines and tabs', () => {
  const outline = [
    'Project Plan',
    '\tDesign',
    '\t\tWireframes',
    '\tBuild',
  ].join('\n');

  const root = Core.markdownToNodeData(outline, 'Fallback');
  assert.equal(root.topic, 'Project Plan');
  assert.equal(root.children.length, 2);
  assert.equal(root.children[0].topic, 'Design');
  assert.equal(root.children[0].children[0].topic, 'Wireframes');
  assert.equal(root.children[1].topic, 'Build');
});

test('markdownToNodeData returns null on empty or whitespace-only input', () => {
  assert.equal(Core.markdownToNodeData(''), null);
  assert.equal(Core.markdownToNodeData('   \n\t\n  '), null);
});

test('markdownToNodeData uses defaultTitle when starting with list items', () => {
  const root = Core.markdownToNodeData('- Item A\n- Item B', 'My Default');
  assert.equal(root.topic, 'My Default');
  assert.deepEqual(root.children.map((c) => c.topic), ['Item A', 'Item B']);
});

// ===== normalizeNode =====
test('normalizeNode maps topic/link/note aliases and recurses children', () => {
  const raw = {
    name: 'Root Node',
    url: 'https://example.com',
    description: 'Root notes',
    expanded: false,
    children: [
      { title: 'Child A', link: 'https://a.test', notes: 'Note A' },
      { text: 'Child B', hyperlink: 'https://b.test', direction: 1 },
      null,
      ['ignored-array'],
    ],
  };

  const norm = Core.normalizeNode(raw, { v: 0 }, 'Untitled');
  assert.equal(norm.topic, 'Root Node');
  assert.equal(norm.hyperLink, 'https://example.com');
  assert.equal(norm.note, 'Root notes');
  assert.equal(norm.expanded, false);
  assert.equal(norm.children.length, 2);
  assert.equal(norm.children[0].topic, 'Child A');
  assert.equal(norm.children[0].hyperLink, 'https://a.test');
  assert.equal(norm.children[0].note, 'Note A');
  assert.equal(norm.children[0].expanded, true);
  assert.equal(norm.children[1].topic, 'Child B');
  assert.equal(norm.children[1].hyperLink, 'https://b.test');
  assert.equal(norm.children[1].direction, 1);
});

test('normalizeNode rejects invalid root inputs and applies fallback topic', () => {
  assert.equal(Core.normalizeNode(null), null);
  assert.equal(Core.normalizeNode([1, 2]), null);
  assert.equal(Core.normalizeNode('string'), null);
  const emptyObj = Core.normalizeNode({}, { v: 0 }, '未命名');
  assert.equal(emptyObj.topic, '未命名');
  assert.equal(emptyObj.expanded, true);
});

// ===== contentHashOf =====
test('contentHashOf ignores volatile id and expanded state', () => {
  const treeA = {
    id: 'id-1',
    topic: 'Roadmap',
    expanded: true,
    children: [
      { id: 'c-1', topic: 'Q1', note: 'Ship MVP', expanded: false },
    ],
  };
  const treeB = {
    id: 'totally-different-id',
    topic: 'Roadmap',
    expanded: false,
    children: [
      { id: 'c-999', topic: 'Q1', note: 'Ship MVP', expanded: true },
    ],
  };
  assert.equal(Core.contentHashOf(treeA), Core.contentHashOf(treeB));
});

test('contentHashOf changes when topic, link, note, or children change', () => {
  const base = { topic: 'Root', children: [{ topic: 'A' }] };
  const diffTopic = { topic: 'Root 2', children: [{ topic: 'A' }] };
  const diffNote = { topic: 'Root', note: 'hello', children: [{ topic: 'A' }] };
  const diffLink = { topic: 'Root', hyperLink: 'https://x.com', children: [{ topic: 'A' }] };

  const hBase = Core.contentHashOf(base);
  assert.ok(hBase && hBase.startsWith('h'));
  assert.notEqual(hBase, Core.contentHashOf(diffTopic));
  assert.notEqual(hBase, Core.contentHashOf(diffNote));
  assert.notEqual(hBase, Core.contentHashOf(diffLink));
  assert.equal(Core.contentHashOf(null), null);
});

// ===== normalizeSafeUrl =====
test('normalizeSafeUrl allows http/https, auto-prepends https, and blocks unsafe schemes', () => {
  assert.equal(Core.normalizeSafeUrl(''), '');
  assert.equal(Core.normalizeSafeUrl('example.com/docs'), 'https://example.com/docs');
  assert.equal(Core.normalizeSafeUrl('http://localhost:8765/test'), 'http://localhost:8765/test');
  assert.equal(Core.normalizeSafeUrl('javascript:alert(1)'), null);
  assert.equal(Core.normalizeSafeUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(Core.normalizeSafeUrl('vbscript:msgbox(1)'), null);
});

// ===== renderNoteMarkdown =====
test('renderNoteMarkdown formats markdown and neutralizes XSS payloads', () => {
  const md = [
    '# Heading 1',
    '**Bold** and *italic* and `code`',
    '- [x] Done task',
    '- [ ] Open task',
    '[Safe](https://example.com) and [Evil](javascript:alert(1))',
    '<script>alert("xss")</script>',
    '```js',
    'const x = 1 < 2;',
    '```',
  ].join('\n');

  const html = Core.renderNoteMarkdown(md);
  assert.match(html, /<h1>Heading 1<\/h1>/);
  assert.match(html, /<strong>Bold<\/strong>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<code>code<\/code>/);
  assert.match(html, /class="md-check checked"/);
  assert.match(html, /href="https:\/\/example\.com\/"/);
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<pre><code>const x = 1 &lt; 2;<\/code><\/pre>/);
});

// ===== Backup & Sort =====
test('buildBackupPayload and parseBackupPayload round-trip cleanly and strip theme', () => {
  const maps = [
    { id: 'm1', name: 'Alpha', createdAt: 100, updatedAt: 200, pinned: true },
    { id: 'm2', name: 'Beta', createdAt: 150, updatedAt: 180, pinned: false },
  ];
  const dataById = {
    m1: { nodeData: { id: 'r1', topic: 'Alpha', children: [] }, theme: { name: 'old' } },
    m2: { nodeData: { id: 'r2', topic: 'Beta', children: [{ id: 'c1', topic: 'Sub' }] } },
  };

  const backup = Core.buildBackupPayload(maps, dataById);
  assert.equal(backup.format, 'mindmap-backup');
  assert.equal(backup.maps.length, 2);
  assert.equal(backup.data.m1.theme, undefined);

  const parsed = Core.parseBackupPayload(backup);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].meta.pinned, true);
  assert.equal(parsed[1].data.nodeData.children[0].topic, 'Sub');

  // Regular single-map JSON must NOT be detected as backup
  assert.equal(Core.parseBackupPayload({ nodeData: { id: 'r1', topic: 'Single' } }), null);
});

test('sortMapsList keeps pinned maps on top and respects sort mode', () => {
  const maps = [
    { id: 'a', name: 'Zebra', createdAt: 300, updatedAt: 100, pinned: false },
    { id: 'b', name: 'Alpha', createdAt: 100, updatedAt: 200, pinned: false },
    { id: 'c', name: 'PinnedLow', createdAt: 50, updatedAt: 50, pinned: true },
  ];

  assert.deepEqual(Core.sortMapsList(maps, 'updated').map((m) => m.id), ['c', 'b', 'a']);
  assert.deepEqual(Core.sortMapsList(maps, 'created').map((m) => m.id), ['c', 'a', 'b']);
  assert.deepEqual(Core.sortMapsList(maps, 'name').map((m) => m.id), ['c', 'b', 'a']);
});
