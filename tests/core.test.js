const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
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

// ===== ZIP Helper for XMind Tests =====
function buildZipBuffer(entries) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(String(entry.data), 'utf8');
    const method = entry.method === 0 ? 0 : 8;
    const compBuf = method === 8 ? zlib.deflateRawSync(rawBuf) : rawBuf;
    const flags = (entry.flags || 0) | 0x0800; // UTF-8 filename flag
    const useDataDesc = !!(flags & 0x08);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(flags, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(0, 14); // CRC32 omitted for parser test
    lh.writeUInt32LE(useDataDesc ? 0 : compBuf.length, 18);
    lh.writeUInt32LE(useDataDesc ? 0 : rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const dd = useDataDesc ? Buffer.alloc(16) : Buffer.alloc(0);
    if (useDataDesc) {
      dd.writeUInt32LE(0x08074b50, 0);
      dd.writeUInt32LE(0, 4);
      dd.writeUInt32LE(compBuf.length, 8);
      dd.writeUInt32LE(rawBuf.length, 12);
    }

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(0, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(entry.fakeUncompSize ?? rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);

    localParts.push(lh, nameBuf, compBuf, dd);
    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length + dd.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return new Uint8Array(Buffer.concat([...localParts, cdBuf, eocd]));
}

// ===== Zero-Dependency ZIP Reader Tests =====
test('unzipEntries extracts Stored and Deflate entries including data-descriptor flags', async () => {
  const zip = buildZipBuffer([
    { name: 'stored.txt', data: 'Hello 思维导图', method: 0 },
    { name: 'dir/content.json', data: '{"ok":true}', method: 8, flags: 0x08 },
    { name: 'Thumbnails/thumbnail.png', data: Buffer.alloc(1024, 7), method: 8 },
  ]);

  const out = await Core.unzipEntries(zip, {
    filter: (name) => !name.startsWith('Thumbnails/'),
  });
  const dec = new TextDecoder('utf-8');
  assert.equal(dec.decode(out['stored.txt']), 'Hello 思维导图');
  assert.equal(dec.decode(out['dir/content.json']), '{"ok":true}');
  assert.equal(out['Thumbnails/thumbnail.png'], undefined);
});

test('unzipEntries rejects invalid, encrypted, and oversized archives', async () => {
  await assert.rejects(
    () => Core.unzipEntries(new Uint8Array([1, 2, 3, 4])),
    /XMIND_INVALID_ZIP/
  );

  const encryptedZip = buildZipBuffer([
    { name: 'content.json', data: '[]', method: 8, flags: 0x01 },
  ]);
  await assert.rejects(
    () => Core.unzipEntries(encryptedZip),
    /XMIND_ENCRYPTED/
  );

  const hugeZip = buildZipBuffer([
    { name: 'content.json', data: '[]', method: 0, fakeUncompSize: 50 * 1024 * 1024 },
  ]);
  await assert.rejects(
    () => Core.unzipEntries(hugeZip, { maxBytes: 1024 }),
    /XMIND_TOO_LARGE/
  );
});

// ===== XMind content.json Parser Tests =====
test('parseXMindJson maps multi-sheet tree, notes, links, tags, markers, arrows, summaries, and floating topics', () => {
  const contentJson = [
    {
      id: 'sheet-1',
      title: '产品规划',
      rootTopic: {
        id: 'root-1',
        title: 'Mind Map 2.0',
        labels: ['Roadmap', '2026'],
        markers: [{ markerId: 'priority-1' }, { markerId: 'star-yellow' }],
        image: { src: 'xap:resources/cover.png' },
        notes: { plain: { content: '主路线图备注' } },
        children: {
          attached: [
            {
              id: 't-a',
              title: '核心功能',
              branch: 'folded',
              href: 'https://example.com/spec',
              notes: { realHTML: { content: '<p>第一行<br/>第二行 &amp; 细节</p>' } },
              children: {
                callout: [{ id: 'co-1', title: '重要提醒' }],
                attached: [
                  { id: 't-a1', title: 'XMind 导入', href: 'javascript:alert(1)' },
                ],
              },
            },
            {
              id: 't-b',
              title: '发布计划',
              notes: { ops: { ops: [{ insert: 'Q1 发布\n' }, { insert: 'Q2 迭代' }] } },
              markers: [{ markerId: 'task-done' }],
            },
          ],
          summary: [
            { id: 'sum-topic-1', title: '上半年重点' },
          ],
          detached: [
            { id: 'float-1', title: '灵感备忘' },
          ],
        },
        summaries: [
          { id: 'sum-1', range: '(0,1)', topicId: 'sum-topic-1' },
        ],
      },
      relationships: [
        { id: 'rel-1', end1Id: 't-a', end2Id: 't-b', title: '依赖' },
        { id: 'rel-bad', end1Id: 't-a', end2Id: 'missing-id', title: '无效' },
      ],
    },
    {
      id: 'sheet-2',
      title: '第二画布',
      rootTopic: {
        id: 'root-2',
        title: '第二主题',
        children: { attached: [{ id: 's2-1', title: '分支 1' }] },
      },
    },
  ];

  const sheets = Core.parseXMindJson(contentJson, {
    untitled: '未命名',
    floatingLabel: '自由主题',
    summaryFallback: '摘要',
  });

  assert.equal(sheets.length, 2);

  const s1 = sheets[0];
  assert.equal(s1.sheetTitle, '产品规划');
  assert.equal(s1.skippedImages, 1);
  assert.equal(s1.data.nodeData.topic, 'Mind Map 2.0');
  assert.deepEqual(s1.data.nodeData.tags, ['Roadmap', '2026']);
  assert.deepEqual(s1.data.nodeData.icons, ['1️⃣', '⭐']);
  assert.equal(s1.data.nodeData.note, '主路线图备注');

  // 2 attached + 1 floating group
  assert.equal(s1.data.nodeData.children.length, 3);
  const childA = s1.data.nodeData.children[0];
  assert.equal(childA.expanded, false);
  assert.equal(childA.hyperLink, 'https://example.com/spec');
  assert.match(childA.note, /第一行\n第二行 & 细节/);
  assert.match(childA.note, /> 重要提醒/);
  // Unsafe javascript: href stripped
  assert.equal(childA.children[0].hyperLink, undefined);

  const childB = s1.data.nodeData.children[1];
  assert.equal(childB.note, 'Q1 发布\nQ2 迭代');
  assert.deepEqual(childB.icons, ['✅']);

  const floatingGrp = s1.data.nodeData.children[2];
  assert.equal(floatingGrp.topic, '自由主题');
  assert.equal(floatingGrp.children[0].topic, '灵感备忘');

  // Relationships & Summaries
  assert.equal(s1.data.arrows.length, 1);
  assert.deepEqual(s1.data.arrows[0], { id: 'rel-1', label: '依赖', from: 't-a', to: 't-b' });
  assert.equal(s1.data.summaries.length, 1);
  assert.deepEqual(s1.data.summaries[0], { id: 'sum-1', parent: 'root-1', start: 0, end: 1, label: '上半年重点' });

  // Second sheet
  assert.equal(sheets[1].sheetTitle, '第二画布');
  assert.equal(sheets[1].data.nodeData.children[0].topic, '分支 1');
});

// ===== XMind 8 content.xml Parser Tests =====
test('parseXMindXml parses legacy XMind 8 XML structure cleanly', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
  <xmap-content xmlns="urn:xmind:xmap:xmlns:content:2.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xhtml="http://www.w3.org/1999/xhtml">
    <sheet id="sh1">
      <title>XMind 8 画布</title>
      <topic id="r1">
        <title>中心节点 &amp; 测试</title>
        <xhtml:img xhtml:src="xap:attachments/pic.png"/>
        <labels><label>老版本</label></labels>
        <marker-refs><marker-ref marker-id="flag-red"/></marker-refs>
        <children>
          <topics type="attached">
            <topic id="c1" branch="folded" xlink:href="https://xmind.app">
              <title>分支 A</title>
              <notes><plain>XML 笔记内容</plain></notes>
            </topic>
            <topic id="c2">
              <title>分支 B</title>
            </topic>
          </topics>
          <topics type="summary">
            <topic id="st1"><title>汇总 A-B</title></topic>
          </topics>
          <topics type="detached">
            <topic id="fl1"><title>悬空想法</title></topic>
          </topics>
        </children>
        <summaries>
          <summary id="s1" range="(0,1)" topic-id="st1"/>
        </summaries>
      </topic>
      <relationships>
        <relationship id="rel1" end1="c1" end2="c2"><title>关联</title></relationship>
      </relationships>
    </sheet>
  </xmap-content>`;

  const sheets = Core.parseXMindXml(xml, { floatingLabel: '自由主题' });
  assert.equal(sheets.length, 1);
  const s = sheets[0];
  assert.equal(s.sheetTitle, 'XMind 8 画布');
  assert.equal(s.skippedImages, 1);
  assert.equal(s.data.nodeData.topic, '中心节点 & 测试');
  assert.deepEqual(s.data.nodeData.tags, ['老版本']);
  assert.deepEqual(s.data.nodeData.icons, ['🚩']);
  assert.equal(s.data.nodeData.children[0].expanded, false);
  assert.equal(s.data.nodeData.children[0].hyperLink, 'https://xmind.app/');
  assert.equal(s.data.nodeData.children[0].note, 'XML 笔记内容');
  assert.equal(s.data.nodeData.children[2].topic, '自由主题');
  assert.equal(s.data.nodeData.children[2].children[0].topic, '悬空想法');
  assert.deepEqual(s.data.arrows, [{ id: 'rel1', label: '关联', from: 'c1', to: 'c2' }]);
  assert.deepEqual(s.data.summaries, [{ id: 's1', parent: 'r1', start: 0, end: 1, label: '汇总 A-B' }]);
});

test('parseXMindBytes prefers content.json over stub content.xml and falls back to XML', async () => {
  const modernArchive = buildZipBuffer([
    {
      name: 'content.json',
      data: JSON.stringify([{ id: 's1', title: 'Modern', rootTopic: { id: 'r1', title: 'Modern Root' } }]),
      method: 8,
    },
    {
      name: 'content.xml',
      data: '<xmap-content><sheet id="s"><topic id="r"><title>Stub Warning</title></topic></sheet></xmap-content>',
      method: 8,
    },
  ]);

  const resModern = await Core.parseXMindBytes(modernArchive);
  assert.equal(resModern.format, 'json');
  assert.equal(resModern.sheets[0].data.nodeData.topic, 'Modern Root');

  const legacyArchive = buildZipBuffer([
    {
      name: 'content.xml',
      data: '<xmap-content><sheet id="s"><title>Legacy</title><topic id="r"><title>Legacy Root</title></topic></sheet></xmap-content>',
      method: 8,
    },
  ]);

  const resLegacy = await Core.parseXMindBytes(legacyArchive);
  assert.equal(resLegacy.format, 'xml');
  assert.equal(resLegacy.sheets[0].data.nodeData.topic, 'Legacy Root');
});
