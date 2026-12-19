// ── Pure Core Logic (DOM-free, shared by browser App and Node unit tests) ──
const MindMapCore = (() => {
  function escapeHtmlStr(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeFilename(name) {
    var s = String(name || 'mindmap').trim();
    s = s.replace(/[\/\\?%*:|"<>]/g, '-').replace(/\s+/g, ' ').slice(0, 80);
    return s || 'mindmap';
  }

  function normalizeSafeUrl(raw) {
    var s = String(raw || '').trim();
    if (!s) return '';
    if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(s)) {
      s = 'https://' + s;
    }
    try {
      var parsed = new URL(s);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.href;
      }
      return null;
    } catch (e) {
      return null;
    }
  }

  // Convert generic JSON tree to Mind Elixir node data format
  function normalizeNode(node, idCounter, untitledFallback) {
    if (!node || typeof node !== 'object') return null;
    if (Array.isArray(node)) return null;
    var c = idCounter || { v: 0 };
    var fallback = untitledFallback || 'Untitled';
    var rawTopic = node.topic !== undefined ? node.topic
      : node.name !== undefined ? node.name
      : node.title !== undefined ? node.title
      : node.text !== undefined ? node.text
      : fallback;
    var topicStr = String(rawTopic).trim() || fallback;
    var n = {
      topic: topicStr,
      id: node.id ? String(node.id) : ('n_' + Date.now() + '_' + (c.v++)),
      expanded: node.expanded !== false,
    };
    if (node.direction !== undefined && node.direction !== null) {
      n.direction = node.direction;
    }
    var link = node.hyperLink || node.hyperlink || node.link || node.url;
    if (link) {
      n.hyperLink = String(link);
    }
    var note = node.note || node.notes || node.description;
    if (note) {
      n.note = String(note);
    }
    if (node.children && Array.isArray(node.children)) {
      var kids = [];
      for (var i = 0; i < node.children.length; i++) {
        var kid = normalizeNode(node.children[i], c, fallback);
        if (kid) kids.push(kid);
      }
      n.children = kids;
    }
    return n;
  }

  // Stable fingerprint of node content (ignores volatile ids / expanded flags)
  function contentFingerprint(node) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
    function walk(n) {
      if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
      var kids = Array.isArray(n.children)
        ? n.children.map(walk).filter(Boolean)
        : [];
      return {
        t: String(n.topic || n.name || n.title || n.text || ''),
        l: String(n.hyperLink || n.hyperlink || n.link || n.url || ''),
        n: String(n.note || n.notes || n.description || ''),
        c: kids,
      };
    }
    return JSON.stringify(walk(node));
  }

  function hashString(str) {
    // djb2-ish 32-bit hash — good enough for import dedup
    var h = 5381;
    for (var i = 0; i < str.length; i++) {
      h = ((h << 5) + h) ^ str.charCodeAt(i);
    }
    return 'h' + (h >>> 0).toString(36);
  }

  function contentHashOf(nodeData) {
    var fp = contentFingerprint(nodeData);
    return fp ? hashString(fp) : null;
  }

  // Parse Markdown headings / indented bullets into a node tree
  // Conventions:
  //   # Title          -> root topic
  //   ## / ###         -> depth 0 / 1 / ... under root
  //   - item           -> nests under the last heading (or root)
  //   indented lines   -> 2 spaces per level under root
  function markdownToNodeData(text, defaultTitle) {
    var fallbackTitle = defaultTitle || 'Imported map';
    var lines = String(text || '').replace(/\t/g, '  ').split(/\r?\n/);
    var root = { topic: fallbackTitle, id: 'md_' + Date.now(), expanded: true, children: [] };
    var stack = [{ depth: -1, node: root }];
    var idc = 0;
    var hasContent = false;
    var lastHeadingDepth = -1;

    function makeNode(topic) {
      return { topic: topic, id: 'mdn_' + Date.now() + '_' + (idc++), expanded: true, children: [] };
    }

    function attach(depth, topic) {
      if (!topic) return;
      hasContent = true;
      while (stack.length > 1 && stack[stack.length - 1].depth >= depth) {
        stack.pop();
      }
      var parent = stack[stack.length - 1].node;
      var node = makeNode(topic);
      if (!parent.children) parent.children = [];
      parent.children.push(node);
      stack.push({ depth: depth, node: node });
    }

    for (var i = 0; i < lines.length; i++) {
      var rawLine = lines[i];
      if (!rawLine.trim()) continue;

      var heading = rawLine.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        var hLevel = heading[1].length;
        var hTopic = heading[2].trim();
        if (!hTopic) continue;
        if (hLevel === 1 && !hasContent && root.children.length === 0 &&
            root.topic === fallbackTitle) {
          root.topic = hTopic;
          hasContent = true;
          lastHeadingDepth = -1;
          stack = [{ depth: -1, node: root }];
          continue;
        }
        var hDepth = Math.max(0, hLevel - 2);
        if (hLevel === 1) hDepth = 0;
        attach(hDepth, hTopic);
        lastHeadingDepth = hDepth;
        continue;
      }

      var list = rawLine.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
      if (list) {
        var listIndent = list[1].length;
        var listDepth = lastHeadingDepth + 1 + Math.floor(listIndent / 2);
        attach(listDepth, list[3].trim());
        continue;
      }

      var plain = rawLine.match(/^(\s*)(.*\S)\s*$/);
      if (!plain) continue;
      var indent = plain[1].length;
      var pTopic = plain[2].trim();
      if (indent === 0 && !hasContent && root.children.length === 0 &&
          root.topic === fallbackTitle) {
        root.topic = pTopic;
        hasContent = true;
        lastHeadingDepth = -1;
        stack = [{ depth: -1, node: root }];
        continue;
      }
      var pDepth = indent === 0 ? 0 : Math.max(0, Math.floor(indent / 2) - 1);
      attach(pDepth, pTopic);
    }

    return hasContent ? root : null;
  }

  function nodeToMarkdown(node, depth, untitledFallback) {
    depth = depth || 0;
    var fallback = untitledFallback || 'Untitled';
    var level = Math.min(depth + 1, 6);
    var lines = [Array(level + 1).join('#') + ' ' + (node.topic || fallback)];
    if (node.note) {
      lines.push('');
      lines.push(String(node.note));
    }
    if (node.hyperLink) {
      lines.push('');
      lines.push('<' + node.hyperLink + '>');
    }
    var kids = node.children || [];
    for (var i = 0; i < kids.length; i++) {
      lines.push('');
      lines.push(nodeToMarkdown(kids[i], depth + 1, fallback));
    }
    return lines.join('\n');
  }

  function stripNodeForExport(node, untitledFallback) {
    var fallback = untitledFallback || 'Untitled';
    var out = { topic: node.topic || fallback };
    if (node.hyperLink) out.hyperLink = node.hyperLink;
    if (node.note) out.note = node.note;
    if (node.children && node.children.length) {
      out.children = node.children.map(function(child) {
        return stripNodeForExport(child, fallback);
      });
    }
    return out;
  }

  // Lightweight, XSS-safe Markdown -> HTML renderer for node notes
  function renderNoteMarkdown(md) {
    var src = String(md || '').replace(/\r\n/g, '\n');
    if (!src.trim()) return '';

    // 1. Extract fenced code blocks before escaping/inline parsing
    var codeBlocks = [];
    src = src.replace(/```[^\n]*\n([\s\S]*?)```/g, function(_, code) {
      var idx = codeBlocks.length;
      codeBlocks.push('<pre><code>' + escapeHtmlStr(code.replace(/\n$/, '')) + '</code></pre>');
      return '\u0000CODEBLOCK' + idx + '\u0000';
    });

    function formatInline(raw) {
      var inlineCodes = [];
      var s = escapeHtmlStr(raw);
      // Protect inline code spans
      s = s.replace(/`([^`]+)`/g, function(_, code) {
        var idx = inlineCodes.length;
        inlineCodes.push('<code>' + code + '</code>');
        return '\u0000ICODE' + idx + '\u0000';
      });
      // Markdown links [label](url) — validate protocol
      s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function(_, label, rawUrl) {
        var unescapedUrl = rawUrl.replace(/&amp;/g, '&');
        var safe = normalizeSafeUrl(unescapedUrl);
        if (!safe) return label;
        return '<a href="' + escapeHtmlStr(safe) + '" target="_blank" rel="noopener noreferrer">' + label + '</a>';
      });
      // Bold, italic, strikethrough
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
      s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      s = s.replace(/(^|[^\w*])\*([^*\n]+)\*(?=[^\w*]|$)/g, '$1<em>$2</em>');
      // Restore inline code
      s = s.replace(/\u0000ICODE(\d+)\u0000/g, function(_, idx) {
        return inlineCodes[Number(idx)] || '';
      });
      return s;
    }

    var lines = src.split('\n');
    var html = [];
    var listType = null; // 'ul' | 'ol'
    var para = [];

    function flushPara() {
      if (!para.length) return;
      html.push('<p>' + para.map(formatInline).join('<br>') + '</p>');
      para = [];
    }
    function closeList() {
      if (!listType) return;
      html.push('</' + listType + '>');
      listType = null;
    }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var trimmed = line.trim();

      var cbMatch = trimmed.match(/^\u0000CODEBLOCK(\d+)\u0000$/);
      if (cbMatch) {
        flushPara();
        closeList();
        html.push(codeBlocks[Number(cbMatch[1])] || '');
        continue;
      }

      if (!trimmed) {
        flushPara();
        closeList();
        continue;
      }

      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        flushPara();
        closeList();
        html.push('<hr>');
        continue;
      }

      var hMatch = line.match(/^(#{1,3})\s+(.*)$/);
      if (hMatch) {
        flushPara();
        closeList();
        var lvl = hMatch[1].length;
        html.push('<h' + lvl + '>' + formatInline(hMatch[2].trim()) + '</h' + lvl + '>');
        continue;
      }

      var bqMatch = line.match(/^>\s?(.*)$/);
      if (bqMatch) {
        flushPara();
        closeList();
        html.push('<blockquote>' + formatInline(bqMatch[1]) + '</blockquote>');
        continue;
      }

      var taskMatch = line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/);
      if (taskMatch) {
        flushPara();
        if (listType !== 'ul') { closeList(); html.push('<ul>'); listType = 'ul'; }
        var checked = taskMatch[1].toLowerCase() === 'x';
        html.push('<li class="md-task"><span class="md-check' + (checked ? ' checked' : '') + '">' + (checked ? '✓' : '') + '</span><span>' + formatInline(taskMatch[2]) + '</span></li>');
        continue;
      }

      var ulMatch = line.match(/^\s*[-*+]\s+(.*)$/);
      if (ulMatch) {
        flushPara();
        if (listType !== 'ul') { closeList(); html.push('<ul>'); listType = 'ul'; }
        html.push('<li>' + formatInline(ulMatch[1]) + '</li>');
        continue;
      }

      var olMatch = line.match(/^\s*\d+\.\s+(.*)$/);
      if (olMatch) {
        flushPara();
        if (listType !== 'ol') { closeList(); html.push('<ol>'); listType = 'ol'; }
        html.push('<li>' + formatInline(olMatch[1]) + '</li>');
        continue;
      }

      closeList();
      para.push(line);
    }

    flushPara();
    closeList();
    return html.join('');
  }

  // Full multi-map backup serialization & validation
  function buildBackupPayload(maps, dataById) {
    var cleanMaps = [];
    var cleanData = {};
    var list = Array.isArray(maps) ? maps : [];
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || !m.id) continue;
      var raw = dataById && dataById[m.id];
      var wrapped = raw && raw.nodeData ? Object.assign({}, raw) : (raw ? { nodeData: raw } : null);
      if (!wrapped || !wrapped.nodeData) continue;
      delete wrapped.theme;
      cleanMaps.push({
        id: m.id,
        name: m.name || wrapped.nodeData.topic || 'Untitled',
        createdAt: m.createdAt || Date.now(),
        updatedAt: m.updatedAt || m.createdAt || Date.now(),
        pinned: !!m.pinned,
        contentHash: m.contentHash || contentHashOf(wrapped.nodeData),
      });
      cleanData[m.id] = wrapped;
    }
    return {
      format: 'mindmap-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      maps: cleanMaps,
      data: cleanData,
    };
  }

  function parseBackupPayload(raw, untitledFallback) {
    if (!raw || typeof raw !== 'object' || raw.format !== 'mindmap-backup') return null;
    if (!Array.isArray(raw.maps) || !raw.data || typeof raw.data !== 'object') return null;
    var entries = [];
    var idCounter = { v: 0 };
    for (var i = 0; i < raw.maps.length; i++) {
      var m = raw.maps[i];
      if (!m || !m.id) continue;
      var mapData = raw.data[m.id];
      if (!mapData || typeof mapData !== 'object') continue;
      var rootRaw = mapData.nodeData || mapData;
      var nodeData = (rootRaw && rootRaw.topic && rootRaw.id)
        ? rootRaw
        : normalizeNode(rootRaw, idCounter, untitledFallback);
      if (!nodeData || !nodeData.topic) continue;
      var wrapped = Object.assign({}, mapData.nodeData ? mapData : { nodeData: nodeData });
      wrapped.nodeData = nodeData;
      delete wrapped.theme;
      entries.push({
        meta: {
          name: m.name || nodeData.topic,
          createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
          updatedAt: typeof m.updatedAt === 'number' ? m.updatedAt : Date.now(),
          pinned: !!m.pinned,
        },
        data: wrapped,
        contentHash: contentHashOf(nodeData),
      });
    }
    return entries.length > 0 ? entries : null;
  }

  function sortMapsList(maps, sortBy) {
    var mode = sortBy || 'updated';
    return (Array.isArray(maps) ? maps.slice() : []).sort(function(a, b) {
      var pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
      if (pinDiff !== 0) return pinDiff;
      if (mode === 'created') {
        return (b.createdAt || b.updatedAt || 0) - (a.createdAt || a.updatedAt || 0);
      }
      if (mode === 'name') {
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, { numeric: true, sensitivity: 'base' });
      }
      return (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0);
    });
  }

  // ===== Zero-Dependency ZIP Reader & XMind (.xmind) Parsers =====
  function decodeXmlEntities(str) {
    return String(str == null ? '' : str)
      .replace(/&#x([0-9a-fA-F]+);/g, function(_, hex) {
        var cp = parseInt(hex, 16);
        return isNaN(cp) ? '' : String.fromCodePoint(cp);
      })
      .replace(/&#(\d+);/g, function(_, dec) {
        var cp = parseInt(dec, 10);
        return isNaN(cp) ? '' : String.fromCodePoint(cp);
      })
      .replace(/&nbsp;/g, ' ')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function stripHtmlToText(html) {
    var s = String(html || '');
    s = s.replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, '');
    s = decodeXmlEntities(s).replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n');
    return s.trim();
  }

  async function inflateRawBytes(compressed, maxBytes) {
    if (typeof process !== 'undefined' && process.versions && process.versions.node && typeof require === 'function') {
      var zlib = require('zlib');
      var buf = zlib.inflateRawSync(compressed, { maxOutputLength: maxBytes });
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
    if (typeof DecompressionStream !== 'function') {
      throw new Error('XMIND_UNSUPPORTED_BROWSER');
    }
    var ds = new DecompressionStream('deflate-raw');
    var writer = ds.writable.getWriter();
    var writeErr = null;
    var writePromise = writer.write(compressed)
      .then(function() { return writer.close(); })
      .catch(function(err) { writeErr = err; });
    var reader = ds.readable.getReader();
    var chunks = [];
    var total = 0;
    try {
      while (true) {
        var res = await reader.read();
        if (res.done) break;
        total += res.value.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch (e) {}
          throw new Error('XMIND_TOO_LARGE');
        }
        chunks.push(res.value);
      }
    } finally {
      await writePromise;
    }
    if (writeErr) throw writeErr;
    var out = new Uint8Array(total);
    var offset = 0;
    for (var i = 0; i < chunks.length; i++) {
      out.set(chunks[i], offset);
      offset += chunks[i].byteLength;
    }
    return out;
  }

  // Reads ZIP Central Directory cleanly (supports Stored & Deflate-Raw + data descriptors)
  async function unzipEntries(inputBytes, opts) {
    opts = opts || {};
    var maxBytes = opts.maxBytes || (20 * 1024 * 1024);
    var filter = typeof opts.filter === 'function' ? opts.filter : null;
    var bytes = inputBytes instanceof Uint8Array
      ? inputBytes
      : (inputBytes instanceof ArrayBuffer ? new Uint8Array(inputBytes) : null);
    if (!bytes || bytes.byteLength < 22) {
      throw new Error('XMIND_INVALID_ZIP');
    }

    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // Locate End of Central Directory (EOCD: 0x06054b50)
    var minPos = Math.max(0, bytes.byteLength - 65557);
    var eocdPos = -1;
    for (var pos = bytes.byteLength - 22; pos >= minPos; pos--) {
      if (dv.getUint32(pos, true) === 0x06054b50) {
        var commentLen = dv.getUint16(pos + 20, true);
        if (pos + 22 + commentLen === bytes.byteLength) {
          eocdPos = pos;
          break;
        }
      }
    }
    if (eocdPos === -1) {
      throw new Error('XMIND_INVALID_ZIP');
    }

    var entryCount = dv.getUint16(eocdPos + 10, true);
    var cdSize = dv.getUint32(eocdPos + 12, true);
    var cdOffset = dv.getUint32(eocdPos + 16, true);
    if (cdOffset + cdSize > bytes.byteLength) {
      throw new Error('XMIND_INVALID_ZIP');
    }

    var decoder = new TextDecoder('utf-8');
    var result = Object.create(null);
    var p = cdOffset;
    var cdEnd = cdOffset + cdSize;

    for (var idx = 0; idx < entryCount && p + 46 <= cdEnd; idx++) {
      if (dv.getUint32(p, true) !== 0x02014b50) {
        throw new Error('XMIND_INVALID_ZIP');
      }
      var flags = dv.getUint16(p + 8, true);
      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var uncompSize = dv.getUint32(p + 24, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var cmtLen = dv.getUint16(p + 32, true);
      var localOffset = dv.getUint32(p + 42, true);
      if (p + 46 + nameLen > cdEnd) {
        throw new Error('XMIND_INVALID_ZIP');
      }
      var entryName = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen)).replace(/\\/g, '/');
      p += 46 + nameLen + extraLen + cmtLen;

      if (entryName.endsWith('/')) continue;
      if (filter && !filter(entryName)) continue;

      if (flags & 1) {
        throw new Error('XMIND_ENCRYPTED');
      }
      if (uncompSize > maxBytes) {
        throw new Error('XMIND_TOO_LARGE');
      }
      if (localOffset + 30 > bytes.byteLength || dv.getUint32(localOffset, true) !== 0x04034b50) {
        throw new Error('XMIND_INVALID_ZIP');
      }
      var lhNameLen = dv.getUint16(localOffset + 26, true);
      var lhExtraLen = dv.getUint16(localOffset + 28, true);
      var dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
      var dataEnd = dataStart + compSize;
      if (dataEnd > bytes.byteLength) {
        throw new Error('XMIND_INVALID_ZIP');
      }
      var compSlice = bytes.subarray(dataStart, dataEnd);

      if (method === 0) {
        if (compSlice.byteLength > maxBytes) throw new Error('XMIND_TOO_LARGE');
        result[entryName] = compSlice.slice();
      } else if (method === 8) {
        result[entryName] = await inflateRawBytes(compSlice, maxBytes);
      } else {
        throw new Error('XMIND_UNSUPPORTED_METHOD');
      }
    }

    return result;
  }

  var XMIND_MARKER_MAP = {
    'priority-1': '1️⃣',
    'priority-2': '2️⃣',
    'priority-3': '3️⃣',
    'priority-4': '4️⃣',
    'priority-5': '5️⃣',
    'priority-6': '6️⃣',
    'priority-7': '7️⃣',
    'priority-8': '8️⃣',
    'priority-9': '9️⃣',
    'task-start': '⭕',
    'task-oct': '◔',
    'task-quarter': '◔',
    'task-3oct': '◑',
    'task-half': '◑',
    'task-5oct': '◕',
    'task-3quar': '◕',
    'task-7oct': '◕',
    'task-done': '✅',
    'task-pause': '⏸️',
    'flag-red': '🚩',
    'flag-orange': '🟧',
    'flag-yellow': '🟨',
    'flag-green': '🟩',
    'flag-blue': '🟦',
    'flag-purple': '🟪',
    'flag-dark-blue': '🟦',
    'flag-gray': '🏳️',
    'smiley-smile': '😊',
    'smiley-laugh': '😄',
    'smiley-angry': '😠',
    'smiley-cry': '😢',
    'smiley-surprise': '😮',
    'smiley-boring': '😐',
    'symbol-question': '❓',
    'symbol-exclam': '❗',
    'symbol-info': 'ℹ️',
    'symbol-right': '✔️',
    'symbol-wrong': '❌',
    'symbol-plus': '➕',
    'symbol-minus': '➖',
    'symbol-heart': '❤️',
    'symbol-idea': '💡',
    'other-lightbulb': '💡',
    'other-calendar': '📅',
    'other-clock': '⏰',
    'other-yes': '👍',
    'other-no': '👎',
    'other-fire': '🔥',
  };

  function mapXMindMarker(markerId) {
    if (!markerId) return null;
    var key = String(markerId).trim();
    if (XMIND_MARKER_MAP[key]) return XMIND_MARKER_MAP[key];
    if (key.indexOf('star-') === 0) return '⭐';
    if (key.indexOf('flag-') === 0) return '🚩';
    if (key.indexOf('people-') === 0) return '👤';
    if (key.indexOf('arrow-') === 0) return '➡️';
    return null;
  }

  function parseXMindRange(rangeStr) {
    var m = String(rangeStr || '').match(/^\(\s*(\d+)\s*,\s*(\d+)\s*\)$/);
    if (!m) return null;
    var start = parseInt(m[1], 10);
    var end = parseInt(m[2], 10);
    if (isNaN(start) || isNaN(end) || start < 0 || end < start) return null;
    return { start: start, end: end };
  }

  function extractXMindNoteFromJson(notes) {
    if (!notes || typeof notes !== 'object') return '';
    if (notes.plain && typeof notes.plain.content === 'string' && notes.plain.content.trim()) {
      return notes.plain.content.trim();
    }
    if (notes.realHTML && typeof notes.realHTML.content === 'string' && notes.realHTML.content.trim()) {
      return stripHtmlToText(notes.realHTML.content);
    }
    if (notes.ops && Array.isArray(notes.ops.ops)) {
      var joined = notes.ops.ops.map(function(op) {
        return typeof op.insert === 'string' ? op.insert : '';
      }).join('').trim();
      if (joined) return joined;
    }
    return '';
  }

  function parseXMindJson(raw, opts) {
    opts = opts || {};
    var fallback = opts.untitled || 'Untitled';
    var floatingLabel = opts.floatingLabel || 'Floating Topics';
    var summaryFallback = opts.summaryFallback || 'Summary';

    var rawSheets = Array.isArray(raw)
      ? raw
      : (raw && Array.isArray(raw.sheets) ? raw.sheets : (raw && raw.rootTopic ? [raw] : []));
    var parsedSheets = [];

    for (var sIdx = 0; sIdx < rawSheets.length; sIdx++) {
      var sheet = rawSheets[sIdx];
      if (!sheet || !sheet.rootTopic || typeof sheet.rootTopic !== 'object') continue;

      var validIds = new Set();
      var summaries = [];
      var arrows = [];
      var skippedImages = 0;
      var nodeCount = 0;
      var idSeq = 0;

      function allocId(rawId) {
        var base = rawId ? String(rawId) : ('xm_' + sIdx + '_' + (idSeq++));
        var candidate = base;
        var dup = 1;
        while (validIds.has(candidate)) {
          candidate = base + '_' + (dup++);
        }
        validIds.add(candidate);
        return candidate;
      }

      function convertTopic(topic) {
        if (!topic || typeof topic !== 'object') return null;
        nodeCount++;
        var id = allocId(topic.id);
        var titleStr = topic.title != null && String(topic.title).trim() !== ''
          ? String(topic.title).trim()
          : fallback;

        var node = {
          id: id,
          topic: titleStr,
          expanded: !(topic.branch === 'folded' || topic.folded === true),
        };

        // Hyperlink (strictly http/https)
        if (topic.href) {
          var safeHref = normalizeSafeUrl(topic.href);
          if (safeHref) node.hyperLink = safeHref;
        }

        // Notes (+ callouts appended cleanly)
        var noteParts = [];
        var mainNote = extractXMindNoteFromJson(topic.notes);
        if (mainNote) noteParts.push(mainNote);

        var childrenObj = topic.children && typeof topic.children === 'object' ? topic.children : null;
        if (childrenObj && Array.isArray(childrenObj.callout) && childrenObj.callout.length) {
          for (var ci = 0; ci < childrenObj.callout.length; ci++) {
            var co = childrenObj.callout[ci];
            if (co && co.title && String(co.title).trim()) {
              noteParts.push('> ' + String(co.title).trim());
            }
          }
        }
        if (noteParts.length) {
          node.note = noteParts.join('\n\n');
        }

        // Labels -> Mind Elixir tags
        if (Array.isArray(topic.labels)) {
          var tags = [];
          for (var li = 0; li < topic.labels.length; li++) {
            var lbl = String(topic.labels[li] || '').trim();
            if (lbl) tags.push(lbl);
          }
          if (tags.length) node.tags = tags;
        }

        // Markers -> Mind Elixir icons
        if (Array.isArray(topic.markers)) {
          var icons = [];
          for (var mi = 0; mi < topic.markers.length; mi++) {
            var mObj = topic.markers[mi];
            var emoji = mapXMindMarker(typeof mObj === 'string' ? mObj : (mObj && mObj.markerId));
            if (emoji && icons.indexOf(emoji) === -1) icons.push(emoji);
          }
          if (icons.length) node.icons = icons;
        }

        // Track embedded images (skipped for localStorage safety)
        if (topic.image && topic.image.src) {
          skippedImages++;
        }

        // Attached children
        var attachedNodes = [];
        if (childrenObj && Array.isArray(childrenObj.attached)) {
          for (var ai = 0; ai < childrenObj.attached.length; ai++) {
            var kid = convertTopic(childrenObj.attached[ai]);
            if (kid) attachedNodes.push(kid);
          }
        }

        // Summaries (range indexes into attached children)
        if (Array.isArray(topic.summaries) && attachedNodes.length > 0) {
          var summaryTitles = Object.create(null);
          if (childrenObj && Array.isArray(childrenObj.summary)) {
            for (var si = 0; si < childrenObj.summary.length; si++) {
              var st = childrenObj.summary[si];
              if (st && st.id) summaryTitles[String(st.id)] = st.title != null ? String(st.title).trim() : '';
            }
          }
          for (var sumIdx = 0; sumIdx < topic.summaries.length; sumIdx++) {
            var sum = topic.summaries[sumIdx];
            if (!sum) continue;
            var parsedRange = parseXMindRange(sum.range);
            if (!parsedRange) continue;
            if (parsedRange.end >= attachedNodes.length) continue;
            var sumLabel = (sum.topicId && summaryTitles[String(sum.topicId)]) || summaryFallback;
            summaries.push({
              id: sum.id ? String(sum.id) : ('xms_' + sIdx + '_' + summaries.length),
              parent: node.id,
              start: parsedRange.start,
              end: parsedRange.end,
              label: sumLabel,
            });
          }
        }

        // Detached / floating topics grouped under a dedicated branch so content is preserved
        var allChildren = attachedNodes.slice();
        if (childrenObj && Array.isArray(childrenObj.detached) && childrenObj.detached.length > 0) {
          var floatingKids = [];
          for (var fi = 0; fi < childrenObj.detached.length; fi++) {
            var fk = convertTopic(childrenObj.detached[fi]);
            if (fk) floatingKids.push(fk);
          }
          if (floatingKids.length > 0) {
            nodeCount++;
            allChildren.push({
              id: allocId(node.id + '_floating'),
              topic: floatingLabel,
              expanded: true,
              children: floatingKids,
            });
          }
        }

        if (allChildren.length > 0) {
          node.children = allChildren;
        }
        return node;
      }

      var rootNode = convertTopic(sheet.rootTopic);
      if (!rootNode) continue;
      if (!rootNode.children) rootNode.children = [];

      // Relationships -> Mind Elixir arrows
      if (Array.isArray(sheet.relationships)) {
        for (var ri = 0; ri < sheet.relationships.length; ri++) {
          var rel = sheet.relationships[ri];
          if (!rel) continue;
          var fromId = rel.end1Id ? String(rel.end1Id) : '';
          var toId = rel.end2Id ? String(rel.end2Id) : '';
          if (!fromId || !toId || fromId === toId) continue;
          if (!validIds.has(fromId) || !validIds.has(toId)) continue;
          arrows.push({
            id: rel.id ? String(rel.id) : ('xma_' + sIdx + '_' + arrows.length),
            label: rel.title ? String(rel.title).trim() : '',
            from: fromId,
            to: toId,
          });
        }
      }

      var sheetTitle = (sheet.title && String(sheet.title).trim()) || rootNode.topic || fallback;
      var mapData = { nodeData: rootNode };
      if (arrows.length) mapData.arrows = arrows;
      if (summaries.length) mapData.summaries = summaries;

      parsedSheets.push({
        sheetTitle: sheetTitle,
        data: mapData,
        nodeCount: nodeCount,
        skippedImages: skippedImages,
      });
    }

    return parsedSheets;
  }

  // Lightweight DOM-free XML parser (works identically in Browser & Node unit tests)
  function parseSimpleXml(xmlText) {
    var src = String(xmlText || '')
      .replace(/^\uFEFF/, '')
      .replace(/<\?[\s\S]*?\?>/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<!DOCTYPE[\s\S]*?>/gi, '');

    var root = { tag: '#root', attrs: {}, children: [], text: '' };
    var stack = [root];
    var tokenRe = /<!\[CDATA\[([\s\S]*?)\]\]>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g;
    var attrRe = /([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;

    while ((m = tokenRe.exec(src)) !== null) {
      var cur = stack[stack.length - 1];
      if (m[1] !== undefined) {
        cur.text += m[1];
      } else if (m[2] !== undefined) {
        var closeTag = m[2];
        for (var k = stack.length - 1; k >= 1; k--) {
          if (stack[k].tag === closeTag) {
            stack.length = k;
            break;
          }
        }
      } else if (m[3] !== undefined) {
        var tagName = m[3];
        var attrStr = m[4] || '';
        var selfClosing = m[5] === '/';
        var attrs = Object.create(null);
        var am;
        attrRe.lastIndex = 0;
        while ((am = attrRe.exec(attrStr)) !== null) {
          attrs[am[1]] = decodeXmlEntities(am[2] !== undefined ? am[2] : am[3]);
        }
        var elem = { tag: tagName, attrs: attrs, children: [], text: '' };
        cur.children.push(elem);
        if (!selfClosing) stack.push(elem);
      } else if (m[6] !== undefined) {
        cur.text += decodeXmlEntities(m[6]);
      }
    }
    return root;
  }

  function parseXMindXml(xmlText, opts) {
    opts = opts || {};
    var fallback = opts.untitled || 'Untitled';
    var floatingLabel = opts.floatingLabel || 'Floating Topics';
    var summaryFallback = opts.summaryFallback || 'Summary';

    var doc = parseSimpleXml(xmlText);
    function localName(tag) {
      var idx = tag.indexOf(':');
      return idx === -1 ? tag : tag.slice(idx + 1);
    }
    function directChildren(el, name) {
      var out = [];
      for (var i = 0; i < el.children.length; i++) {
        if (localName(el.children[i].tag) === name) out.push(el.children[i]);
      }
      return out;
    }
    function firstChild(el, name) {
      for (var i = 0; i < el.children.length; i++) {
        if (localName(el.children[i].tag) === name) return el.children[i];
      }
      return null;
    }
    function collectText(el) {
      if (!el) return '';
      var parts = [];
      if (el.text) parts.push(el.text);
      for (var i = 0; i < el.children.length; i++) {
        var childText = collectText(el.children[i]);
        if (childText) parts.push(childText);
      }
      return parts.join('\n').trim();
    }

    var xmap = firstChild(doc, 'xmap-content') || doc;
    var sheetEls = directChildren(xmap, 'sheet');
    var parsedSheets = [];

    for (var sIdx = 0; sIdx < sheetEls.length; sIdx++) {
      var sheetEl = sheetEls[sIdx];
      var rootTopicEl = firstChild(sheetEl, 'topic');
      if (!rootTopicEl) continue;

      var validIds = new Set();
      var summaries = [];
      var arrows = [];
      var skippedImages = 0;
      var nodeCount = 0;
      var idSeq = 0;

      function allocId(rawId) {
        var base = rawId ? String(rawId) : ('xmx_' + sIdx + '_' + (idSeq++));
        var candidate = base;
        var dup = 1;
        while (validIds.has(candidate)) {
          candidate = base + '_' + (dup++);
        }
        validIds.add(candidate);
        return candidate;
      }

      function convertXmlTopic(topicEl) {
        nodeCount++;
        var id = allocId(topicEl.attrs.id);
        var titleEl = firstChild(topicEl, 'title');
        var titleText = titleEl && titleEl.text.trim() ? titleEl.text.trim() : fallback;

        var node = {
          id: id,
          topic: titleText,
          expanded: topicEl.attrs.branch !== 'folded',
        };

        var href = topicEl.attrs['xlink:href'] || topicEl.attrs.href;
        if (href) {
          var safeHref = normalizeSafeUrl(href);
          if (safeHref) node.hyperLink = safeHref;
        }

        // Notes
        var notesEl = firstChild(topicEl, 'notes');
        if (notesEl) {
          var plainEl = firstChild(notesEl, 'plain');
          var htmlEl = firstChild(notesEl, 'html');
          var noteText = (plainEl && plainEl.text.trim()) || (htmlEl && collectText(htmlEl)) || '';
          if (noteText) node.note = noteText;
        }

        // Labels -> tags
        var labelsEl = firstChild(topicEl, 'labels');
        if (labelsEl) {
          var labelEls = directChildren(labelsEl, 'label');
          var tags = [];
          for (var li = 0; li < labelEls.length; li++) {
            var lbl = labelEls[li].text.trim();
            if (lbl) tags.push(lbl);
          }
          if (tags.length) node.tags = tags;
        }

        // Marker refs -> icons
        var markersEl = firstChild(topicEl, 'marker-refs');
        if (markersEl) {
          var mRefs = directChildren(markersEl, 'marker-ref');
          var icons = [];
          for (var mi = 0; mi < mRefs.length; mi++) {
            var emoji = mapXMindMarker(mRefs[mi].attrs['marker-id']);
            if (emoji && icons.indexOf(emoji) === -1) icons.push(emoji);
          }
          if (icons.length) node.icons = icons;
        }

        // Embedded image tracking
        if (firstChild(topicEl, 'img')) {
          skippedImages++;
        }

        // Children groups (<children><topics type="attached|detached|summary">)
        var attachedNodes = [];
        var floatingKids = [];
        var summaryTitles = Object.create(null);
        var childrenWrap = firstChild(topicEl, 'children');
        if (childrenWrap) {
          var topicGroups = directChildren(childrenWrap, 'topics');
          for (var gi = 0; gi < topicGroups.length; gi++) {
            var grp = topicGroups[gi];
            var grpType = grp.attrs.type || 'attached';
            var subTopics = directChildren(grp, 'topic');
            if (grpType === 'attached') {
              for (var ai = 0; ai < subTopics.length; ai++) {
                attachedNodes.push(convertXmlTopic(subTopics[ai]));
              }
            } else if (grpType === 'detached') {
              for (var di = 0; di < subTopics.length; di++) {
                floatingKids.push(convertXmlTopic(subTopics[di]));
              }
            } else if (grpType === 'summary') {
              for (var si = 0; si < subTopics.length; si++) {
                var st = subTopics[si];
                var stTitleEl = firstChild(st, 'title');
                if (st.attrs.id) {
                  summaryTitles[st.attrs.id] = stTitleEl ? stTitleEl.text.trim() : '';
                }
              }
            }
          }
        }

        // Summaries
        var sumsEl = firstChild(topicEl, 'summaries');
        if (sumsEl && attachedNodes.length > 0) {
          var sumEls = directChildren(sumsEl, 'summary');
          for (var sumIdx = 0; sumIdx < sumEls.length; sumIdx++) {
            var sEl = sumEls[sumIdx];
            var parsedRange = parseXMindRange(sEl.attrs.range);
            if (!parsedRange || parsedRange.end >= attachedNodes.length) continue;
            var tid = sEl.attrs['topic-id'];
            summaries.push({
              id: sEl.attrs.id || ('xmxs_' + sIdx + '_' + summaries.length),
              parent: node.id,
              start: parsedRange.start,
              end: parsedRange.end,
              label: (tid && summaryTitles[tid]) || summaryFallback,
            });
          }
        }

        var allChildren = attachedNodes.slice();
        if (floatingKids.length > 0) {
          nodeCount++;
          allChildren.push({
            id: allocId(node.id + '_floating'),
            topic: floatingLabel,
            expanded: true,
            children: floatingKids,
          });
        }
        if (allChildren.length > 0) node.children = allChildren;
        return node;
      }

      var rootNode = convertXmlTopic(rootTopicEl);
      if (!rootNode.children) rootNode.children = [];

      // Relationships
      var relsEl = firstChild(sheetEl, 'relationships');
      if (relsEl) {
        var relEls = directChildren(relsEl, 'relationship');
        for (var ri = 0; ri < relEls.length; ri++) {
          var relEl = relEls[ri];
          var end1 = relEl.attrs.end1 || '';
          var end2 = relEl.attrs.end2 || '';
          if (!end1 || !end2 || end1 === end2) continue;
          if (!validIds.has(end1) || !validIds.has(end2)) continue;
          var rTitleEl = firstChild(relEl, 'title');
          arrows.push({
            id: relEl.attrs.id || ('xmxa_' + sIdx + '_' + arrows.length),
            label: rTitleEl ? rTitleEl.text.trim() : '',
            from: end1,
            to: end2,
          });
        }
      }

      var sTitleEl = firstChild(sheetEl, 'title');
      var sheetTitle = (sTitleEl && sTitleEl.text.trim()) || rootNode.topic || fallback;
      var mapData = { nodeData: rootNode };
      if (arrows.length) mapData.arrows = arrows;
      if (summaries.length) mapData.summaries = summaries;

      parsedSheets.push({
        sheetTitle: sheetTitle,
        data: mapData,
        nodeCount: nodeCount,
        skippedImages: skippedImages,
      });
    }

    return parsedSheets;
  }

  async function parseXMindBytes(bytes, opts) {
    opts = opts || {};
    var entries = await unzipEntries(bytes, {
      maxBytes: opts.maxBytes || (20 * 1024 * 1024),
      filter: function(name) {
        var lower = name.toLowerCase();
        return lower === 'content.json' || lower === 'content.xml' ||
          lower.endsWith('/content.json') || lower.endsWith('/content.xml');
      },
    });

    var keys = Object.keys(entries);
    var jsonKey = keys.find(function(k) { return k.toLowerCase() === 'content.json'; }) ||
      keys.find(function(k) { return k.toLowerCase().endsWith('/content.json'); });
    var xmlKey = keys.find(function(k) { return k.toLowerCase() === 'content.xml'; }) ||
      keys.find(function(k) { return k.toLowerCase().endsWith('/content.xml'); });

    var decoder = new TextDecoder('utf-8');
    // Always prefer content.json over content.xml (modern XMind includes a placeholder content.xml)
    if (jsonKey) {
      var rawJson = JSON.parse(decoder.decode(entries[jsonKey]));
      var jsonSheets = parseXMindJson(rawJson, opts);
      if (jsonSheets.length > 0) {
        return { format: 'json', sheets: jsonSheets };
      }
    }
    if (xmlKey) {
      var xmlText = decoder.decode(entries[xmlKey]);
      var xmlSheets = parseXMindXml(xmlText, opts);
      if (xmlSheets.length > 0) {
        return { format: 'xml', sheets: xmlSheets };
      }
    }
    throw new Error('XMIND_EMPTY');
  }

  return {
    escapeHtmlStr,
    sanitizeFilename,
    normalizeSafeUrl,
    normalizeNode,
    contentFingerprint,
    hashString,
    contentHashOf,
    markdownToNodeData,
    nodeToMarkdown,
    stripNodeForExport,
    renderNoteMarkdown,
    buildBackupPayload,
    parseBackupPayload,
    sortMapsList,
    unzipEntries,
    parseSimpleXml,
    mapXMindMarker,
    parseXMindJson,
    parseXMindXml,
    parseXMindBytes,
  };
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = MindMapCore;
}

// ── Browser Application ──
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.MindMapCore = MindMapCore;

  window.App = (() => {
    const STORAGE_KEY = 'mindmap_app';
    const MAP_PREFIX = 'mindmap_data_';

    let mei = null;
    let state = { maps: [], currentMapId: null, theme: 'light', sidebarCollapsed: false, sortBy: 'updated' };
    let saveTimer = null;
    let noteTimer = null;
    let iframeTimer = null;
    let lastPreviewUrl = '';
    let selectedNode = null;
    let panelTab = 'link';
    let noteMode = 'edit'; // 'edit' | 'preview'
    let panelVisible = false;
    let mapListQuery = '';
    let nodeSearchHits = [];
    let nodeSearchIndex = -1;
    let dragDepth = 0;
    let histLen = 0;
    let histIdx = -1;
    let confirmResolver = null;
    let pendingXMindImport = null;
    let deferredInstallPrompt = null;
    let pendingBadgeFrame = null;
    const IFRAME_DEBOUNCE_MS = 400;
    const SHARE_MAX_JSON_CHARS = 2 * 1024 * 1024; // 2MB uncompressed
    const MAP_DOT_COLORS = ['#0071e3', '#5e5ce6', '#bf5af2', '#ff2d55', '#ff9f0a', '#30d158', '#64d2ff', '#ac8e68'];

    // ===== Storage =====
    function safeSetItem(key, value) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch (e) {
        console.error('[storage] setItem failed:', key, e);
        toast(t('storageFull'), 'err');
        return false;
      }
    }

    function loadState() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) state = JSON.parse(raw);
      } catch (e) { /* ignore */ }
      if (!state.maps) state.maps = [];
      if (!state.theme) state.theme = 'light';
      if (state.sidebarCollapsed === undefined) state.sidebarCollapsed = false;
      if (!state.sortBy || ['updated', 'created', 'name'].indexOf(state.sortBy) === -1) {
        state.sortBy = 'updated';
      }
    }

    function saveState() {
      return safeSetItem(STORAGE_KEY, JSON.stringify(state));
    }

    function loadMapData(id) {
      try {
        const raw = localStorage.getItem(MAP_PREFIX + id);
        return raw ? JSON.parse(raw) : null;
      } catch (e) { return null; }
    }

    function saveMapData(id, data) {
      return safeSetItem(MAP_PREFIX + id, JSON.stringify(data));
    }

    function deleteMapData(id) {
      localStorage.removeItem(MAP_PREFIX + id);
    }

    // ===== Toast =====
    function toast(msg, kind) {
      var stack = document.getElementById('toast-stack');
      if (!stack) {
        stack = document.createElement('div');
        stack.id = 'toast-stack';
        document.body.appendChild(stack);
      }
      const el = document.createElement('div');
      el.className = 'toast toast-' + (kind || 'ok');
      el.textContent = msg;
      stack.appendChild(el);
      setTimeout(() => el.remove(), 2100);
    }

    // ===== Custom Apple-style Confirm Modal =====
    function showConfirm(opts) {
      opts = opts || {};
      var overlay = document.getElementById('confirm-modal-overlay');
      var titleEl = document.getElementById('confirm-modal-title');
      var msgEl = document.getElementById('confirm-modal-message');
      var iconEl = document.getElementById('confirm-modal-icon');
      var cancelBtn = document.getElementById('confirm-modal-cancel');
      var okBtn = document.getElementById('confirm-modal-ok');
      if (!overlay || !okBtn) {
        return Promise.resolve(window.confirm(opts.message || ''));
      }
      // Resolve any previously pending dialog as cancelled
      if (confirmResolver) {
        confirmResolver(false);
        confirmResolver = null;
      }
      if (titleEl) titleEl.textContent = opts.title || t('confirm');
      if (msgEl) msgEl.textContent = opts.message || '';
      if (cancelBtn) cancelBtn.textContent = opts.cancelText || t('cancel');
      okBtn.textContent = opts.confirmText || t('confirm');
      okBtn.className = opts.danger ? 'danger' : 'primary';
      if (iconEl) {
        iconEl.classList.toggle('danger', !!opts.danger);
        iconEl.innerHTML = opts.danger
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
      }
      overlay.classList.remove('hidden');
      setTimeout(() => okBtn.focus(), 30);
      return new Promise((resolve) => {
        confirmResolver = resolve;
      });
    }

    function resolveConfirm(result) {
      var overlay = document.getElementById('confirm-modal-overlay');
      if (overlay) overlay.classList.add('hidden');
      if (confirmResolver) {
        var r = confirmResolver;
        confirmResolver = null;
        r(!!result);
      }
    }

    // ===== Mind Elixir init =====
    const ME = () => typeof MindElixir === 'function' ? MindElixir : MindElixir.default;
    const meNew = (topic) => {
      const fn = MindElixir.new || (MindElixir.default && MindElixir.default.new);
      if (fn) return fn(topic);
      return { nodeData: { topic, id: 'n_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8), children: [] } };
    };

    function buildAppTheme(isDark) {
      // In Mind Elixir, --panel-color is foreground text/icon color, --panel-bgcolor is background.
      var base = isDark
        ? (MindElixir.DARK_THEME ? Object.assign({}, MindElixir.DARK_THEME) : {})
        : (MindElixir.THEME ? Object.assign({}, MindElixir.THEME) : {});
      var name = isDark ? 'app-dark' : 'app-light';
      var palette = isDark
        ? {
            name: name,
            type: 'dark',
            palette: ['#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ff9f0a', '#30d158', '#64d2ff', '#ffd60a'],
            cssVar: Object.assign({}, base.cssVar || {}, {
              '--root-color': '#f5f5f7',
              '--root-bgcolor': '#2c2c2e',
              '--root-border-color': 'rgba(255, 255, 255, 0.16)',
              '--main-color': '#f5f5f7',
              '--main-bgcolor': '#1c1c1e',
              '--main-bgcolor-transparent': 'rgba(28, 28, 30, 0.88)',
              '--color': '#f5f5f7',
              '--bgcolor': '#000000',
              '--panel-color': '#f5f5f7',
              '--panel-bgcolor': '#1c1c1e',
              '--panel-border-color': 'rgba(255, 255, 255, 0.12)',
              '--selected': '#0a84ff',
              '--accent-color': '#0a84ff',
            }),
          }
        : {
            name: name,
            type: 'light',
            palette: ['#0071e3', '#5e5ce6', '#af52de', '#ff2d55', '#ff9f0a', '#34c759', '#5ac8fa', '#ac8e68'],
            cssVar: Object.assign({}, base.cssVar || {}, {
              '--root-color': '#ffffff',
              '--root-bgcolor': '#1d1d1f',
              '--root-border-color': 'rgba(0, 0, 0, 0)',
              '--main-color': '#1d1d1f',
              '--main-bgcolor': '#ffffff',
              '--main-bgcolor-transparent': 'rgba(255, 255, 255, 0.88)',
              '--color': '#1d1d1f',
              '--bgcolor': '#f2f2f7',
              '--panel-color': '#1d1d1f',
              '--panel-bgcolor': '#ffffff',
              '--panel-border-color': 'rgba(0, 0, 0, 0.08)',
              '--selected': '#0071e3',
              '--accent-color': '#0071e3',
            }),
          };
      return Object.assign({}, base, palette);
    }

    function updateHistoryButtons() {
      var undoBtn = document.getElementById('btn-undo');
      var redoBtn = document.getElementById('btn-redo');
      if (undoBtn) undoBtn.disabled = histIdx < 0;
      if (redoBtn) redoBtn.disabled = histIdx >= histLen - 1;
    }

    function updateZoomReadout(scaleVal) {
      var el = document.querySelector('#map #zoom-readout');
      if (!el) return;
      var val = typeof scaleVal === 'number' && !isNaN(scaleVal) ? scaleVal : (mei && mei.scaleVal) || 1;
      el.textContent = Math.round(val * 100) + '%';
    }

    function enhanceCanvasToolbar() {
      var rb = document.querySelector('#map .mind-elixir-toolbar.rb');
      if (!rb) return;
      // Add Fit-to-screen button after #toCenter
      if (!rb.querySelector('#scaleFit')) {
        var fitBtn = document.createElement('span');
        fitBtn.id = 'scaleFit';
        fitBtn.innerHTML = '<svg class="me-stroke-icon" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/></svg>';
        fitBtn.onclick = function() {
          if (mei && typeof mei.scaleFit === 'function') mei.scaleFit();
        };
        var toCenter = rb.querySelector('#toCenter');
        if (toCenter && toCenter.nextSibling) {
          rb.insertBefore(fitBtn, toCenter.nextSibling);
        } else {
          rb.appendChild(fitBtn);
        }
      }
      // Add Zoom percentage readout between #zoomout and #zoomin
      if (!rb.querySelector('#zoom-readout')) {
        var zoomReadout = document.createElement('span');
        zoomReadout.id = 'zoom-readout';
        zoomReadout.className = 'zoom-readout';
        zoomReadout.textContent = '100%';
        zoomReadout.onclick = function() {
          if (!mei) return;
          if (typeof mei.scale === 'function') mei.scale(1);
          if (typeof mei.toCenter === 'function') mei.toCenter();
        };
        var zoomIn = rb.querySelector('#zoomin');
        if (zoomIn) {
          rb.insertBefore(zoomReadout, zoomIn);
        } else {
          rb.appendChild(zoomReadout);
        }
      }
    }

    function syncCanvasToolbarUI() {
      var mapEl = document.getElementById('map');
      if (!mapEl) return;
      var tips = {
        tbltl: 'layoutLeft',
        tbltr: 'layoutRight',
        tblts: 'layoutSide',
        fullscreen: 'fullscreen',
        toCenter: 'centerMap',
        scaleFit: 'fitScreen',
        zoomout: 'zoomOut',
        'zoom-readout': 'resetZoom',
        zoomin: 'zoomIn',
      };
      Object.keys(tips).forEach(function(id) {
        var el = mapEl.querySelector('#' + id);
        if (el) el.title = t(tips[id]);
      });
      if (mei) {
        var dir = mei.direction;
        var dirIds = { 0: 'tbltl', 1: 'tbltr', 2: 'tblts' };
        ['tbltl', 'tbltr', 'tblts'].forEach(function(id) {
          var el = mapEl.querySelector('#' + id);
          if (el) el.classList.toggle('active-dir', dirIds[dir] === id);
        });
        updateZoomReadout(mei.scaleVal);
      }
    }

    // ===== Canvas Node Note Badges =====
    function scheduleSyncNoteBadges() {
      if (pendingBadgeFrame) cancelAnimationFrame(pendingBadgeFrame);
      pendingBadgeFrame = requestAnimationFrame(function() {
        pendingBadgeFrame = null;
        syncNodeNoteBadges();
      });
    }

    function syncNodeNoteBadges() {
      var mapEl = document.getElementById('map');
      if (!mapEl) return;
      var tpcs = mapEl.querySelectorAll('me-tpc');
      for (var i = 0; i < tpcs.length; i++) {
        var tpc = tpcs[i];
        var obj = tpc.nodeObj;
        var noteStr = obj && obj.note ? String(obj.note).trim() : '';
        var existing = tpc.querySelector(':scope > .node-note-badge');
        if (noteStr) {
          var snippet = noteStr.replace(/\s+/g, ' ').slice(0, 60);
          var tip = t('nodeHasNote') + ': ' + snippet + (noteStr.length > 60 ? '…' : '');
          if (!existing) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'node-note-badge';
            btn.title = tip;
            btn.setAttribute('aria-label', t('nodeHasNote'));
            btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="14" y1="17" x2="8" y2="17"/></svg>';
            (function(targetTpc) {
              btn.addEventListener('click', function(ev) {
                ev.stopPropagation();
                ev.preventDefault();
                if (mei && typeof mei.selectNode === 'function') mei.selectNode(targetTpc);
                onNodeSelected(targetTpc.nodeObj);
                setPanelTab('note');
                if (!panelVisible) toggleRightPanel();
              });
            })(tpc);
            tpc.appendChild(btn);
          } else {
            existing.title = tip;
          }
        } else if (existing) {
          existing.remove();
        }
      }
    }

    function onAfterHistoryChange() {
      updateHistoryButtons();
      syncCanvasToolbarUI();
      scheduleSyncNoteBadges();
      autoSave();
      var currentObj = mei && mei.currentNode && mei.currentNode.nodeObj ? mei.currentNode.nodeObj : null;
      if (currentObj) {
        selectedNode = currentObj;
        updatePanelContent();
      } else {
        selectedNode = null;
        updatePanelEmpty();
      }
    }

    function hookHistoryMethods() {
      if (!mei) return;
      if (typeof mei.undo === 'function') {
        var origUndo = mei.undo.bind(mei);
        mei.undo = function() {
          if (histIdx < 0) return;
          origUndo();
          histIdx--;
          onAfterHistoryChange();
        };
      }
      if (typeof mei.redo === 'function') {
        var origRedo = mei.redo.bind(mei);
        mei.redo = function() {
          if (histIdx >= histLen - 1) return;
          origRedo();
          histIdx++;
          onAfterHistoryChange();
        };
      }
      if (typeof mei.clearHistory === 'function') {
        var origClear = mei.clearHistory.bind(mei);
        mei.clearHistory = function() {
          origClear();
          histLen = 0;
          histIdx = -1;
          updateHistoryButtons();
        };
      }
      histLen = 0;
      histIdx = -1;
      updateHistoryButtons();
    }

    function undo() {
      if (mei && typeof mei.undo === 'function') mei.undo();
    }

    function redo() {
      if (mei && typeof mei.redo === 'function') mei.redo();
    }

    function fitCanvas() {
      if (mei && typeof mei.scaleFit === 'function') mei.scaleFit();
    }

    function initMindElixir(data) {
      if (mei) return;
      mei = new (ME())({
        el: '#map',
        direction: MindElixir.SIDE ?? 2,
        theme: buildAppTheme(state.theme === 'dark'),
        contextMenu: {
          focus: true,
          link: true,
        },
      });
      mei.init(data);
      hookHistoryMethods();
      enhanceCanvasToolbar();
      syncCanvasToolbarUI();
      scheduleSyncNoteBadges();

      mei.bus.addListener('operation', (op) => {
        if (op && op.name !== 'beginEdit') {
          histLen = histIdx + 2;
          histIdx = histLen - 1;
          updateHistoryButtons();
        }
        autoSave();
        scheduleSyncNoteBadges();
        // Clear panel selection if selected node was removed (Mind Elixir v5 fires removeNodes)
        if (op && (op.name === 'removeNodes' || op.name === 'removeNode') && selectedNode) {
          var removed = Array.isArray(op.objs) && op.objs.some(o => o && o.id === selectedNode.id);
          if (removed || !mei.findEle || !mei.findEle(selectedNode.id)) {
            clearTimeout(noteTimer);
            selectedNode = null;
            updatePanelEmpty();
          }
        }
        // Keep right-panel node title synced after inline topic edits
        if (op && op.name === 'finishEdit' && selectedNode && op.obj && op.obj.id === selectedNode.id) {
          var topicEl = document.getElementById('panel-node-topic');
          if (topicEl) topicEl.textContent = selectedNode.topic || t('untitled');
        }
      });
      mei.bus.addListener('changeDirection', () => {
        syncCanvasToolbarUI();
        scheduleSyncNoteBadges();
        autoSave();
      });
      mei.bus.addListener('expandNode', () => {
        scheduleSyncNoteBadges();
        autoSave();
      });
      mei.bus.addListener('scale', (val) => {
        updateZoomReadout(val);
      });
      mei.bus.addListener('selectNodes', (nodes) => {
        if (nodes && nodes.length > 0) {
          onNodeSelected(nodes[0]);
        } else {
          onNodeSelected(null);
        }
      });
      mei.bus.addListener('unselectNodes', () => {
        setTimeout(() => {
          if (!mei || !mei.currentNodes || mei.currentNodes.length === 0) {
            onNodeSelected(null);
          }
        }, 0);
      });
      mei.bus.addListener('selectNewNode', (node) => {
        onNodeSelected(node);
      });
      mei.bus.addListener('showContextMenu', () => {
        setTimeout(() => translateContextMenuDOM(), 10);
      });
    }

    function loadMindMap(id) {
      clearTimeout(noteTimer);
      selectedNode = null;
      updatePanelEmpty();
      closeNodeSearch();

      let data = loadMapData(id);
      if (data && data.nodeData && data.nodeData.nodeData) {
        data = data.nodeData;
      }
      const wrapped = (data && data.nodeData) ? Object.assign({}, data) : meNew(t('centralTopic'));
      delete wrapped.theme;
      if (!mei) {
        initMindElixir(wrapped);
      } else {
        if (mei.isFocusMode && typeof mei.cancelFocus === 'function') {
          try { mei.cancelFocus(); } catch (e) {}
        }
        mei.refresh(wrapped);
        if (typeof mei.clearHistory === 'function') mei.clearHistory();
        if (typeof mei.scale === 'function') mei.scale(1);
        if (typeof mei.toCenter === 'function') mei.toCenter();
        syncCanvasToolbarUI();
        scheduleSyncNoteBadges();
      }
    }

    function wrapData(raw) {
      if (!raw) return null;
      return raw.nodeData ? raw : { nodeData: raw };
    }

    // ===== Auto-save (debounced) =====
    function flushPendingNote() {
      clearTimeout(noteTimer);
      if (!selectedNode || !selectedNode.id) return;
      var noteInput = document.getElementById('node-note-input');
      if (!noteInput) return;
      var noteText = noteInput.value || '';
      if (noteText) {
        selectedNode.note = noteText;
      } else {
        delete selectedNode.note;
      }
      scheduleSyncNoteBadges();
    }

    function flushSave(opts) {
      opts = opts || {};
      if (!state.currentMapId) return false;
      flushPendingNote();
      clearTimeout(saveTimer);
      if (!mei) return false;
      const data = wrapData(mei.getData());
      if (!data) return false;
      delete data.theme;
      const ok = saveMapData(state.currentMapId, data);
      if (ok) {
        const map = state.maps.find(m => m.id === state.currentMapId);
        if (map && data.nodeData) {
          map.contentHash = MindMapCore.contentHashOf(data.nodeData);
        }
        updateMapTimestamp(state.currentMapId, { quiet: !!opts.quiet });
      }
      return ok;
    }

    function autoSave() {
      if (!state.currentMapId) return;
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        flushSave({ quiet: true });
      }, 500);
    }

    function saveCurrentMap() {
      if (!state.currentMapId) return;
      if (flushSave()) toast(t('saved'));
    }

    function updateMapTimestamp(id, opts) {
      opts = opts || {};
      const map = state.maps.find(m => m.id === id);
      if (map) {
        map.updatedAt = Date.now();
        saveState();
        if (!opts.quiet) renderMapList();
      }
    }

    // ===== Right Panel =====
    function clearLinkPreview() {
      clearTimeout(iframeTimer);
      iframeTimer = null;
      lastPreviewUrl = '';
      var linkIframe = document.getElementById('link-preview-iframe');
      if (linkIframe) {
        try { linkIframe.src = 'about:blank'; } catch (e) {}
      }
    }

    function scheduleLinkPreview(url) {
      clearTimeout(iframeTimer);
      var safeUrl = MindMapCore.normalizeSafeUrl(url);
      if (!safeUrl) {
        clearLinkPreview();
        return;
      }
      if (safeUrl === lastPreviewUrl) return;
      iframeTimer = setTimeout(function() {
        iframeTimer = null;
        var linkIframe = document.getElementById('link-preview-iframe');
        if (!linkIframe) return;
        if (safeUrl === lastPreviewUrl) return;
        lastPreviewUrl = safeUrl;
        try { linkIframe.src = safeUrl; } catch (e) {}
      }, IFRAME_DEBOUNCE_MS);
    }

    function onNodeSelected(node) {
      if (selectedNode && (!node || !node.id || node.id !== selectedNode.id)) {
        flushPendingNote();
      }
      if (!node || !node.id) {
        selectedNode = null;
        updatePanelEmpty();
        return;
      }
      selectedNode = node;
      updatePanelContent();
      if (node.hyperLink && !panelVisible) {
        toggleRightPanel();
      }
    }

    function updatePanelIndicators() {
      var tabLink = document.getElementById('tab-link');
      var tabNote = document.getElementById('tab-note');
      if (tabLink) tabLink.classList.toggle('has-content', !!(selectedNode && selectedNode.hyperLink));
      if (tabNote) tabNote.classList.toggle('has-content', !!(selectedNode && selectedNode.note));
    }

    function updateNotePreview() {
      var preview = document.getElementById('node-note-preview');
      if (!preview) return;
      var text = selectedNode ? (document.getElementById('node-note-input')?.value || selectedNode.note || '') : '';
      if (!selectedNode) {
        preview.innerHTML = '<div class="md-empty">' + MindMapCore.escapeHtmlStr(t('selectNodeHint')) + '</div>';
      } else if (!text.trim()) {
        preview.innerHTML = '<div class="md-empty">' + MindMapCore.escapeHtmlStr(t('noNote')) + '</div>';
      } else {
        preview.innerHTML = MindMapCore.renderNoteMarkdown(text);
      }
    }

    function setNoteMode(mode) {
      noteMode = mode === 'preview' ? 'preview' : 'edit';
      var editBtn = document.getElementById('note-mode-edit');
      var prevBtn = document.getElementById('note-mode-preview');
      var textarea = document.getElementById('node-note-input');
      var preview = document.getElementById('node-note-preview');
      if (editBtn) editBtn.classList.toggle('active', noteMode === 'edit');
      if (prevBtn) prevBtn.classList.toggle('active', noteMode === 'preview');
      if (textarea) textarea.classList.toggle('hidden', noteMode !== 'edit');
      if (preview) preview.classList.toggle('hidden', noteMode !== 'preview');
      if (noteMode === 'preview') updateNotePreview();
    }

    function updatePanelContent() {
      if (!selectedNode) {
        updatePanelEmpty();
        return;
      }
      var nodeBar = document.getElementById('panel-node-bar');
      var nodeTopic = document.getElementById('panel-node-topic');
      if (nodeBar) nodeBar.classList.remove('empty');
      if (nodeTopic) nodeTopic.textContent = selectedNode.topic || t('untitled');

      var linkInput = document.getElementById('node-link-input');
      var setBtn = document.getElementById('node-link-set-btn');
      var linkEmpty = document.getElementById('link-empty');
      var linkWrapper = document.getElementById('link-preview-wrapper');
      var openBtn = document.getElementById('node-link-open-btn');
      var link = selectedNode.hyperLink || '';
      var safeLink = MindMapCore.normalizeSafeUrl(link);

      if (linkInput) { linkInput.disabled = false; linkInput.value = link; }
      if (setBtn) setBtn.disabled = false;
      if (safeLink) {
        if (linkEmpty) linkEmpty.style.display = 'none';
        if (linkWrapper) linkWrapper.style.display = '';
        if (openBtn) openBtn.style.display = '';
        scheduleLinkPreview(safeLink);
      } else {
        if (linkEmpty) linkEmpty.style.display = '';
        if (linkWrapper) linkWrapper.style.display = 'none';
        if (openBtn) openBtn.style.display = 'none';
        clearLinkPreview();
      }

      var noteInput = document.getElementById('node-note-input');
      if (noteInput) {
        noteInput.disabled = false;
        noteInput.placeholder = t('notePlaceholder');
        noteInput.value = selectedNode.note || '';
      }
      if (noteMode === 'preview') updateNotePreview();
      updatePanelIndicators();
    }

    function updatePanelEmpty() {
      var nodeBar = document.getElementById('panel-node-bar');
      var nodeTopic = document.getElementById('panel-node-topic');
      var linkInput = document.getElementById('node-link-input');
      var setBtn = document.getElementById('node-link-set-btn');
      var linkEmpty = document.getElementById('link-empty');
      var linkWrapper = document.getElementById('link-preview-wrapper');
      var openBtn = document.getElementById('node-link-open-btn');
      var noteInput = document.getElementById('node-note-input');

      if (nodeBar) nodeBar.classList.add('empty');
      if (nodeTopic) nodeTopic.textContent = t('selectNodeHint');
      if (linkInput) { linkInput.value = ''; linkInput.disabled = true; }
      if (setBtn) setBtn.disabled = true;
      if (linkEmpty) linkEmpty.style.display = '';
      if (linkWrapper) linkWrapper.style.display = 'none';
      if (openBtn) openBtn.style.display = 'none';
      if (noteInput) {
        noteInput.value = '';
        noteInput.disabled = true;
        noteInput.placeholder = t('selectNodeHint');
      }
      if (noteMode === 'preview') updateNotePreview();
      updatePanelIndicators();
      clearLinkPreview();
    }

    function relayoutMap() {
      if (!mei) return;
      try {
        if (typeof mei.layout === 'function') mei.layout();
        if (typeof mei.linkDiv === 'function') mei.linkDiv();
        scheduleSyncNoteBadges();
      } catch (e) {
        console.warn('[layout]', e);
      }
    }

    function toggleRightPanel() {
      var panel = document.getElementById('right-panel');
      var hint = document.getElementById('panel-toggle-hint');
      if (!panel) return;
      panelVisible = !panelVisible;
      if (panelVisible) {
        panel.classList.remove('collapsed');
        if (hint) {
          hint.classList.remove('visible');
          hint.classList.add('panel-open');
          hint.title = t('closePanel');
        }
      } else {
        panel.classList.add('collapsed');
        if (hint) {
          hint.classList.remove('panel-open');
          hint.title = t('openPanel');
        }
      }
      setTimeout(relayoutMap, 280);
    }

    function setPanelTab(tab) {
      panelTab = tab;
      document.querySelectorAll('.panel-tab').forEach(function(el) {
        el.classList.toggle('active', el.getAttribute('data-tab') === tab);
      });
      document.getElementById('panel-link').classList.toggle('hidden', tab !== 'link');
      document.getElementById('panel-note').classList.toggle('hidden', tab !== 'note');
      if (tab === 'note' && noteMode === 'preview') updateNotePreview();
    }

    function setNodeLink() {
      if (!selectedNode || !selectedNode.id) return;
      var linkInput = document.getElementById('node-link-input');
      var rawUrl = (linkInput && linkInput.value.trim()) || '';
      var url = MindMapCore.normalizeSafeUrl(rawUrl);
      if (rawUrl && url === null) {
        toast(t('invalidUrl'), 'warn');
        return;
      }
      var el = mei && typeof mei.findEle === 'function' ? mei.findEle(selectedNode.id) : null;
      if (el && typeof mei.reshapeNode === 'function') {
        mei.reshapeNode(el, { hyperLink: url || undefined });
        if (!url) delete selectedNode.hyperLink;
      } else {
        if (url) selectedNode.hyperLink = url;
        else delete selectedNode.hyperLink;
      }
      scheduleSyncNoteBadges();
      updatePanelContent();
      autoSave();
      toast(url ? t('linkSaved') : t('linkCleared'));
    }

    function saveNodeNote() {
      if (!selectedNode || !selectedNode.id) return;
      var noteInput = document.getElementById('node-note-input');
      var tabNote = document.getElementById('tab-note');
      if (tabNote && noteInput) {
        tabNote.classList.toggle('has-content', !!noteInput.value);
      }
      clearTimeout(noteTimer);
      noteTimer = setTimeout(function() {
        var input = document.getElementById('node-note-input');
        if (!input || !selectedNode || !selectedNode.id) return;
        var noteText = input.value || '';
        if (noteText) {
          selectedNode.note = noteText;
        } else {
          delete selectedNode.note;
        }
        updatePanelIndicators();
        scheduleSyncNoteBadges();
        autoSave();
      }, 450);
    }

    function openLinkExternally() {
      var safeUrl = selectedNode && MindMapCore.normalizeSafeUrl(selectedNode.hyperLink);
      if (safeUrl) {
        if (window.__TAURI__) {
          window.__TAURI__.core.invoke('open_external', { url: safeUrl });
        } else {
          window.open(safeUrl, '_blank', 'noopener,noreferrer');
        }
      }
    }

    function initPanelResize() {
      var handle = document.getElementById('panel-resize-handle');
      var panel = document.getElementById('right-panel');
      if (!handle || !panel) return;

      var startX, startWidth;
      handle.addEventListener('mousedown', function(e) {
        if (panel.classList.contains('collapsed')) return;
        startX = e.clientX;
        startWidth = panel.offsetWidth;
        handle.classList.add('dragging');
        document.body.style.cursor = 'col-resize';
        document.body.style.userSelect = 'none';

        function onMove(ev) {
          var dx = startX - ev.clientX;
          var newWidth = startWidth + dx;
          newWidth = Math.max(280, Math.min(newWidth, window.innerWidth * 0.6));
          panel.style.width = newWidth + 'px';
        }

        function onUp() {
          handle.classList.remove('dragging');
          document.body.style.cursor = '';
          document.body.style.userSelect = '';
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          relayoutMap();
        }

        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    // ===== Map management =====
    function createMap(name) {
      const mapName = name || t('untitledMap');
      const id = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      const nd = meNew(mapName);
      saveMapData(id, nd);
      state.maps.unshift({ id, name: mapName, createdAt: Date.now(), updatedAt: Date.now(), pinned: false });
      saveState();
      switchMap(id);
      toast(t('mapCreated'));
    }

    function duplicateMap(id) {
      const src = state.maps.find(m => m.id === id);
      if (!src) return;
      if (state.currentMapId === id && mei) {
        flushSave({ quiet: true });
      }
      const rawData = loadMapData(id);
      const cloned = rawData ? JSON.parse(JSON.stringify(rawData)) : meNew(src.name);
      delete cloned.theme;
      const newName = src.name + ' (' + t('copySuffix') + ')';
      const newId = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      const now = Date.now();
      if (!saveMapData(newId, cloned)) return;
      state.maps.unshift({
        id: newId,
        name: newName,
        createdAt: now,
        updatedAt: now,
        pinned: false,
        contentHash: cloned.nodeData ? MindMapCore.contentHashOf(cloned.nodeData) : undefined,
      });
      saveState();
      switchMap(newId);
      toast(t('mapDuplicated'));
    }

    function togglePinMap(id) {
      const map = state.maps.find(m => m.id === id);
      if (!map) return;
      map.pinned = !map.pinned;
      saveState();
      renderMapList();
    }

    function setMapSort(sortBy) {
      if (['updated', 'created', 'name'].indexOf(sortBy) === -1) return;
      state.sortBy = sortBy;
      saveState();
      renderMapList();
    }

    function switchMap(id) {
      if (state.currentMapId && mei) {
        flushSave({ quiet: true });
      }
      state.currentMapId = id;
      saveState();
      loadMindMap(id);
      renderMapList();
      var container = document.getElementById('map-container');
      if (container) container.classList.remove('hidden');
    }

    async function deleteMap(id) {
      if (state.maps.length <= 1) {
        toast(t('keepOne'), 'warn');
        return;
      }
      const map = state.maps.find(m => m.id === id);
      const name = (map && map.name) || t('untitledMap');
      const confirmed = await showConfirm({
        title: t('deleteMapTitle'),
        message: t('deleteConfirm').replace('{name}', name),
        confirmText: t('delete'),
        cancelText: t('cancel'),
        danger: true,
      });
      if (!confirmed) return;

      if (state.currentMapId && state.currentMapId !== id) {
        flushSave({ quiet: true });
      } else if (state.currentMapId === id) {
        clearTimeout(saveTimer);
        clearTimeout(noteTimer);
      }

      deleteMapData(id);
      state.maps = state.maps.filter(m => m.id !== id);
      if (state.currentMapId === id) {
        var sorted = MindMapCore.sortMapsList(state.maps, state.sortBy);
        state.currentMapId = sorted[0]?.id || null;
      }
      saveState();
      renderMapList();
      if (state.currentMapId) {
        loadMindMap(state.currentMapId);
      }
      toast(t('mapDeleted'));
    }

    function renameMap(id, newName) {
      const map = state.maps.find(m => m.id === id);
      if (map) {
        map.name = newName;
        saveState();
        renderMapList();
      }
    }

    function startRename(id) {
      const map = state.maps.find(m => m.id === id);
      if (!map) return;
      const nameSpan = document.querySelector(`.map-item[data-id="${id}"] .map-name`);
      if (!nameSpan) return;

      const input = document.createElement('input');
      input.value = map.name;
      input.className = 'map-name-input';

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        const newName = input.value.trim();
        if (newName && newName !== map.name) {
          renameMap(id, newName);
        } else {
          renderMapList();
        }
      };

      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); finish(); }
        if (e.key === 'Escape') { input.value = map.name; finish(); }
      });
      input.addEventListener('blur', finish);

      nameSpan.replaceWith(input);
      input.focus();
      input.select();
    }

    // ===== Context Menu Translation =====
    var CTX_MENU_IDS = {
      'cm-add_child': 'addChild',
      'cm-add_parent': 'addParent',
      'cm-add_sibling': 'addSibling',
      'cm-remove_child': 'deleteNode',
      'cm-fucus': 'focusMode',
      'cm-unfucus': 'cancelFocus',
      'cm-up': 'moveUp',
      'cm-down': 'moveDown',
      'cm-link': 'contextLink',
      'cm-link-bidirectional': 'contextBidirectionalLink',
      'cm-summary': 'contextSummary',
    };

    function translateContextMenuDOM() {
      var menu = document.querySelector('#map .context-menu');
      if (menu) {
        Object.keys(CTX_MENU_IDS).forEach(function(id) {
          var li = menu.querySelector('#' + id);
          if (li && li.firstElementChild) {
            li.firstElementChild.textContent = t(CTX_MENU_IDS[id]);
          }
        });
      }
      document.querySelectorAll('#map .tips').forEach(function(tip) {
        var txt = tip.textContent.trim();
        if (txt === I18N.en.clickTargetNode || txt === I18N.zh.clickTargetNode) {
          tip.textContent = t('clickTargetNode');
        }
      });
    }

    // ===== Export & Full Backup =====
    function currentMapBaseName() {
      var map = state.maps.find(m => m.id === state.currentMapId);
      return MindMapCore.sanitizeFilename((map && map.name) || t('untitledMap'));
    }

    function exportJSON() {
      if (!state.currentMapId) return;
      let data = null;
      if (mei) {
        flushPendingNote();
        data = wrapData(mei.getData());
        if (data) {
          delete data.theme;
          saveMapData(state.currentMapId, data);
          var mapMeta = state.maps.find(m => m.id === state.currentMapId);
          if (mapMeta && data.nodeData) mapMeta.contentHash = MindMapCore.contentHashOf(data.nodeData);
          updateMapTimestamp(state.currentMapId, { quiet: true });
        }
      }
      if (!data) data = loadMapData(state.currentMapId);
      if (!data) return;
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      downloadBlob(blob, currentMapBaseName() + '.json');
      toast(t('jsonExported'));
    }

    async function exportPNG() {
      if (!mei) return;
      try {
        if (typeof mei.exportPng === 'function') {
          try {
            var nativeBlob = await mei.exportPng();
            if (nativeBlob) {
              downloadBlob(nativeBlob, currentMapBaseName() + '.png');
              toast(t('pngExported'));
              return;
            }
          } catch (nativeErr) {
            console.warn('[exportPNG] native failed, fallback html2canvas', nativeErr);
          }
        }
        const el = document.querySelector('#map');
        if (!el) {
          toast(t('noContainer'));
          return;
        }
        const canvas = await html2canvas(el, {
          backgroundColor: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f5f5f7',
          scale: 2,
          useCORS: true,
        });
        canvas.toBlob(blob => {
          downloadBlob(blob, currentMapBaseName() + '.png');
          toast(t('pngExported'));
        });
      } catch (e) {
        toast(t('pngFail') + e.message, 'err');
      }
    }

    function exportSVG() {
      if (!mei) return;
      try {
        if (typeof mei.exportSvg === 'function') {
          var svgBlob = mei.exportSvg();
          if (svgBlob) {
            downloadBlob(svgBlob, currentMapBaseName() + '.svg');
            toast(t('svgExported'));
            return;
          }
        }
        toast(t('noContainer'), 'err');
      } catch (e) {
        toast(t('pngFail') + e.message, 'err');
      }
    }

    function exportMarkdown() {
      if (!state.currentMapId) return;
      let data = null;
      if (mei) {
        flushPendingNote();
        data = wrapData(mei.getData());
      }
      if (!data) data = loadMapData(state.currentMapId);
      if (!data || !data.nodeData) return;
      var md = MindMapCore.nodeToMarkdown(data.nodeData, 0, t('untitled'));
      var blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      downloadBlob(blob, currentMapBaseName() + '.md');
      toast(t('mdExported'));
    }

    function exportAllBackup() {
      flushSave({ quiet: true });
      var dataById = {};
      for (var i = 0; i < state.maps.length; i++) {
        var m = state.maps[i];
        var d = loadMapData(m.id);
        if (d) dataById[m.id] = d;
      }
      var payload = MindMapCore.buildBackupPayload(state.maps, dataById);
      var today = new Date().toISOString().slice(0, 10);
      var blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      downloadBlob(blob, 'mindmap-backup-' + today + '.json');
      toast(t('backupExported'));
    }

    async function restoreBackupEntries(entries) {
      var confirmed = await showConfirm({
        title: t('backupRestoreTitle'),
        message: t('backupRestoreMsg').replace('{count}', String(entries.length)),
        confirmText: t('backupRestoreBtn'),
        cancelText: t('cancel'),
        danger: false,
      });
      if (!confirmed) return;

      flushSave({ quiet: true });
      var added = 0;
      var skipped = 0;
      var firstAddedId = null;

      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        var existing = findMapByContent(entry.data.nodeData);
        if (existing) {
          skipped++;
          continue;
        }
        var newId = 'm_' + Date.now() + '_' + i + '_' + Math.random().toString(36).slice(2, 6);
        if (!saveMapData(newId, entry.data)) break;
        state.maps.unshift({
          id: newId,
          name: entry.meta.name || entry.data.nodeData.topic || t('untitledMap'),
          createdAt: entry.meta.createdAt,
          updatedAt: entry.meta.updatedAt,
          pinned: !!entry.meta.pinned,
          contentHash: entry.contentHash,
        });
        if (!firstAddedId) firstAddedId = newId;
        added++;
      }

      saveState();
      if (firstAddedId) {
        switchMap(firstAddedId);
      } else {
        renderMapList();
      }

      if (added === 0 && skipped > 0) {
        toast(t('backupAllSkipped'), 'warn');
      } else if (skipped > 0) {
        toast(t('backupRestoredWithSkip').replace('{added}', String(added)).replace('{skipped}', String(skipped)));
      } else {
        toast(t('backupRestored').replace('{added}', String(added)));
      }
    }

    // ===== Share URL =====
    function shareMap() {
      if (!mei || !state.currentMapId) return;
      flushPendingNote();
      var data = mei.getData();
      if (!data) return;
      try {
        var payload = Object.assign({}, data);
        delete payload.theme;
        var json = JSON.stringify(payload);
        var compressed = LZString.compressToEncodedURIComponent(json);
        if (compressed.length > 7500) {
          toast(t('shareTooLarge'), 'warn');
        }
        var url = window.location.origin + window.location.pathname + '#share=' + compressed;
        copyText(url).then(function() {
          toast(t('shareCopied'));
        }).catch(function() {
          prompt(t('shareCopied'), url);
        });
      } catch (e) {
        console.error('[share] Failed to generate share URL:', e);
      }
    }

    function loadFromShareURL() {
      var hash = window.location.hash;
      var match = hash.match(/^#share=(.+)$/);
      if (!match) return false;
      try {
        if (match[1].length > SHARE_MAX_JSON_CHARS) {
          toast(t('shareTooBig'), 'warn');
          history.replaceState(null, '', window.location.pathname + window.location.search);
          return false;
        }
        var json = LZString.decompressFromEncodedURIComponent(match[1]);
        if (!json || json.length > SHARE_MAX_JSON_CHARS) {
          toast(t('shareTooBig'), 'warn');
          history.replaceState(null, '', window.location.pathname + window.location.search);
          return false;
        }
        var data = JSON.parse(json);
        if (!data || !data.nodeData || !data.nodeData.topic) {
          throw new Error('Invalid shared data');
        }
        delete data.theme;
        var existing = findMapByContent(data.nodeData);
        if (existing) {
          state.currentMapId = existing.id;
          saveState();
          history.replaceState(null, '', window.location.pathname + window.location.search);
          toast(t('autoImportExists'));
          return true;
        }
        var id = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
        var name = data.nodeData.topic;
        var contentHash = MindMapCore.contentHashOf(data.nodeData);
        saveMapData(id, data);
        state.maps.unshift({ id: id, name: name, createdAt: Date.now(), updatedAt: Date.now(), pinned: false, contentHash: contentHash });
        state.currentMapId = id;
        saveState();
        history.replaceState(null, '', window.location.pathname + window.location.search);
        toast(t('shareImported'));
        return true;
      } catch (e) {
        console.error('[share] Failed to load shared map:', e);
        toast(t('importFail') + e.message, 'err');
        return false;
      }
    }

    // ===== Import & Dedup =====
    function findMapByContent(nodeData) {
      var hash = MindMapCore.contentHashOf(nodeData);
      if (!hash) return null;
      for (var i = 0; i < state.maps.length; i++) {
        var m = state.maps[i];
        if (m.contentHash === hash) return m;
      }
      for (var j = 0; j < state.maps.length; j++) {
        var map = state.maps[j];
        if (map.contentHash) continue;
        var stored = loadMapData(map.id);
        var root = stored && (stored.nodeData || stored);
        if (!root) continue;
        var h = MindMapCore.contentHashOf(root);
        if (h) {
          map.contentHash = h;
          if (h === hash) {
            saveState();
            return map;
          }
        }
      }
      return null;
    }

    function parseAndImport(raw, source, opts) {
      opts = opts || {};
      var dedupe = opts.dedupe !== undefined ? opts.dedupe : (source === 'auto');
      let nodeData;
      const idCounter = { v: 0 };

      function tryExtract(obj) {
        if (obj.nodeData) {
          if (obj.nodeData.topic) return obj.nodeData;
          return MindMapCore.normalizeNode(obj.nodeData, idCounter, t('untitled'));
        }
        if (obj.topic || obj.name || obj.title || obj.text) {
          return MindMapCore.normalizeNode(obj, idCounter, t('untitled'));
        }
        if (obj.nodes && Array.isArray(obj.nodes) && obj.nodes.length > 0) {
          return MindMapCore.normalizeNode(obj.nodes[0], idCounter, t('untitled'));
        }
        if (obj.root && typeof obj.root === 'object') {
          return MindMapCore.normalizeNode(obj.root, idCounter, t('untitled'));
        }
        if (obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) {
          return tryExtract(obj.data);
        }
        var altKey = obj.mindmap || obj.mindMap || obj.map;
        if (altKey && typeof altKey === 'object') {
          return MindMapCore.normalizeNode(altKey, idCounter, t('untitled'));
        }
        return null;
      }

      nodeData = tryExtract(raw);

      if (!nodeData && Array.isArray(raw)) {
        nodeData = { topic: t('importedFromArray'), id: 'nr_' + Date.now(), expanded: true, children: [] };
        for (var i = 0; i < raw.length; i++) {
          var kid = MindMapCore.normalizeNode(raw[i], idCounter, t('untitled'));
          if (kid) nodeData.children.push(kid);
        }
      }

      if (!nodeData || !nodeData.topic) {
        throw new Error(source === 'auto' ? t('unrecognizedData') : t('unrecognizedFile'));
      }

      if (dedupe) {
        var existing = findMapByContent(nodeData);
        if (existing) {
          switchMap(existing.id);
          return { id: existing.id, deduped: true };
        }
      }

      var data = { nodeData: nodeData };
      if (raw && Array.isArray(raw.arrows) && raw.arrows.length) data.arrows = raw.arrows;
      if (raw && Array.isArray(raw.summaries) && raw.summaries.length) data.summaries = raw.summaries;
      var name = opts.overrideName || nodeData.topic;
      var id = 'm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      var contentHash = MindMapCore.contentHashOf(nodeData);

      saveMapData(id, data);
      state.maps.unshift({
        id: id,
        name: name,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        pinned: false,
        contentHash: contentHash,
      });
      saveState();
      if (!opts.skipSwitch) {
        switchMap(id);
      }
      return { id: id, deduped: false };
    }

    function formatXMindError(err) {
      var code = err && err.message ? String(err.message) : '';
      if (code === 'XMIND_ENCRYPTED') return t('xmindEncrypted');
      if (code === 'XMIND_INVALID_ZIP') return t('xmindInvalidZip');
      if (code === 'XMIND_TOO_LARGE') return t('xmindTooLarge');
      if (code === 'XMIND_EMPTY') return t('xmindEmpty');
      if (code === 'XMIND_UNSUPPORTED_BROWSER') return t('xmindUnsupportedBrowser');
      return code || t('unknownError');
    }

    function importPreparedXMindSheets(sheets, baseName, opts) {
      opts = opts || {};
      var dedupe = !!opts.dedupe;
      var firstId = null;
      var added = 0;
      var deduped = 0;
      var skippedImages = 0;

      for (var i = 0; i < sheets.length; i++) {
        var sheet = sheets[i];
        skippedImages += sheet.skippedImages || 0;
        var mapName = sheet.sheetTitle || baseName || t('untitledMap');
        if (sheets.length > 1 && baseName &&
            mapName.toLowerCase().indexOf(baseName.toLowerCase()) === -1) {
          mapName = baseName + ' - ' + mapName;
        }
        var res = parseAndImport(sheet.data, opts.source || 'file', {
          dedupe: dedupe,
          overrideName: mapName,
          skipSwitch: true,
        });
        if (res && res.id) {
          if (!firstId) firstId = res.id;
          if (res.deduped) deduped++;
          else added++;
        }
      }

      if (firstId) {
        switchMap(firstId);
      } else {
        renderMapList();
      }

      if (opts.source === 'auto') {
        if (added === 0 && deduped > 0) {
          toast(t('autoImportExists'));
        } else {
          toast(t('xmindAutoImported').replace('{count}', String(added)));
        }
      } else if (sheets.length === 1) {
        toast(t('xmindImportedSingle'));
      } else {
        toast(t('xmindImportedMulti').replace('{count}', String(added)));
      }

      if (skippedImages > 0) {
        setTimeout(function() {
          toast(t('xmindSkippedImages').replace('{count}', String(skippedImages)), 'warn');
        }, 350);
      }
    }

    function openXMindSheetPicker(sheets, baseName) {
      pendingXMindImport = { sheets: sheets, baseName: baseName };
      var overlay = document.getElementById('xmind-sheets-overlay');
      var listEl = document.getElementById('xmind-sheets-list');
      var subtitleEl = document.getElementById('xmind-sheets-subtitle');
      if (!overlay || !listEl) {
        importPreparedXMindSheets(sheets, baseName, { source: 'file', dedupe: false });
        return;
      }
      if (subtitleEl) {
        subtitleEl.textContent = t('xmindMultiHint')
          .replace('{file}', baseName || 'XMind')
          .replace('{count}', String(sheets.length));
      }
      var esc = MindMapCore.escapeHtmlStr;
      listEl.innerHTML = sheets.map(function(s, idx) {
        var meta = t('xmindSheetNodes').replace('{count}', String(s.nodeCount || 1));
        return '<label class="xmind-sheet-item">' +
          '<input type="checkbox" class="xmind-sheet-check" data-idx="' + idx + '" checked>' +
          '<span class="xmind-sheet-title">' + esc(s.sheetTitle || t('untitledMap')) + '</span>' +
          '<span class="xmind-sheet-meta">' + esc(meta) + '</span>' +
          '</label>';
      }).join('');

      listEl.querySelectorAll('.xmind-sheet-check').forEach(function(cb) {
        cb.addEventListener('change', updateXMindPickerButton);
      });
      updateXMindPickerButton();
      overlay.classList.remove('hidden');
    }

    function updateXMindPickerButton() {
      var listEl = document.getElementById('xmind-sheets-list');
      var okBtn = document.getElementById('xmind-sheets-confirm');
      var toggleBtn = document.getElementById('xmind-sheets-toggle-all');
      if (!listEl || !okBtn) return;
      var checks = listEl.querySelectorAll('.xmind-sheet-check');
      var checked = 0;
      for (var i = 0; i < checks.length; i++) {
        if (checks[i].checked) checked++;
      }
      okBtn.disabled = checked === 0;
      okBtn.textContent = t('xmindImportSelected').replace('{count}', String(checked));
      if (toggleBtn) {
        toggleBtn.textContent = checked === checks.length ? t('deselectAll') : t('selectAll');
      }
    }

    function toggleAllXMindSheets() {
      var listEl = document.getElementById('xmind-sheets-list');
      if (!listEl) return;
      var checks = listEl.querySelectorAll('.xmind-sheet-check');
      var allChecked = true;
      for (var i = 0; i < checks.length; i++) {
        if (!checks[i].checked) { allChecked = false; break; }
      }
      for (var j = 0; j < checks.length; j++) {
        checks[j].checked = !allChecked;
      }
      updateXMindPickerButton();
    }

    function closeXMindSheetPicker() {
      pendingXMindImport = null;
      var overlay = document.getElementById('xmind-sheets-overlay');
      if (overlay) overlay.classList.add('hidden');
    }

    function confirmXMindSheetPicker() {
      if (!pendingXMindImport) return;
      var listEl = document.getElementById('xmind-sheets-list');
      var chosen = [];
      if (listEl) {
        listEl.querySelectorAll('.xmind-sheet-check').forEach(function(cb) {
          if (cb.checked) {
            var idx = Number(cb.getAttribute('data-idx'));
            if (pendingXMindImport.sheets[idx]) chosen.push(pendingXMindImport.sheets[idx]);
          }
        });
      }
      var baseName = pendingXMindImport.baseName;
      closeXMindSheetPicker();
      if (!chosen.length) return;
      importPreparedXMindSheets(chosen, baseName, { source: 'file', dedupe: false });
    }

    async function importXMindBytes(bytes, filename, opts) {
      opts = opts || {};
      var baseName = filename ? String(filename).replace(/\.xmind$/i, '') : '';
      var parsed = await MindMapCore.parseXMindBytes(bytes, {
        untitled: t('untitled'),
        floatingLabel: t('floatingTopics'),
        summaryFallback: t('contextSummary'),
      });
      if (!parsed || !parsed.sheets || parsed.sheets.length === 0) {
        throw new Error('XMIND_EMPTY');
      }
      if (parsed.sheets.length === 1 || opts.source === 'auto') {
        importPreparedXMindSheets(parsed.sheets, baseName, opts);
      } else {
        openXMindSheetPicker(parsed.sheets, baseName);
      }
    }

    async function importXMindFile(file) {
      try {
        var buf = typeof file.arrayBuffer === 'function'
          ? await file.arrayBuffer()
          : await new Promise(function(resolve, reject) {
              var r = new FileReader();
              r.onerror = function() { reject(new Error(t('fileReadFail'))); };
              r.onload = function() { resolve(r.result); };
              r.readAsArrayBuffer(file);
            });
        await importXMindBytes(new Uint8Array(buf), file.name, { source: 'file', dedupe: false });
      } catch (e) {
        console.error('[import-xmind] ERROR:', e);
        toast(t('importFail') + formatXMindError(e), 'err');
      }
    }

    function autoImport() {
      if (window.location.protocol === 'file:' || window.__TAURI__) return;
      fetch('./auto-load.json')
        .then(function(res) {
          if (res.ok) return res.json().then(function(raw) { return { kind: 'json', raw: raw }; });
          return fetch('./auto-load.xmind').then(function(xRes) {
            if (!xRes.ok) return null;
            return xRes.arrayBuffer().then(function(buf) { return { kind: 'xmind', buf: buf }; });
          });
        })
        .then(function(payload) {
          if (!payload) return;
          if (payload.kind === 'json' && payload.raw) {
            var result = parseAndImport(payload.raw, 'auto', { dedupe: true });
            toast(result && result.deduped ? t('autoImportExists') : t('autoImported'));
          } else if (payload.kind === 'xmind' && payload.buf) {
            return importXMindBytes(new Uint8Array(payload.buf), 'auto-load.xmind', { source: 'auto', dedupe: true });
          }
        })
        .catch(function(e) {
          if (e && e.message && e.message.indexOf('XMIND_') === 0) {
            toast(t('importFail') + formatXMindError(e), 'err');
          }
        });
    }

    function importJSON(event) {
      return importFile(event);
    }

    function importFile(event) {
      var file = event.target.files && event.target.files[0];
      if (!file) return;
      readAndImportFile(file);
      event.target.value = '';
    }

    function readAndImportFile(file) {
      var lowerName = (file.name || '').toLowerCase();
      if (lowerName.endsWith('.xmind')) {
        importXMindFile(file);
        return;
      }
      // Sniff ZIP magic header (PK\x03\x04) in case an .xmind file lost its extension
      if (typeof file.slice === 'function' && typeof file.slice(0, 4).arrayBuffer === 'function') {
        file.slice(0, 4).arrayBuffer().then(function(hdr) {
          var b = new Uint8Array(hdr);
          if (b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
            importXMindFile(file);
          } else {
            readTextImportFile(file);
          }
        }).catch(function() {
          readTextImportFile(file);
        });
        return;
      }
      readTextImportFile(file);
    }

    function readTextImportFile(file) {
      var reader = new FileReader();
      reader.onerror = function() { toast(t('fileReadFail'), 'err'); };
      reader.onload = function() {
        try {
          var text = String(reader.result || '');
          var name = (file.name || '').toLowerCase();
          if (name.endsWith('.json') || looksLikeJson(text)) {
            var raw = JSON.parse(text);
            var backupEntries = MindMapCore.parseBackupPayload(raw, t('untitled'));
            if (backupEntries) {
              restoreBackupEntries(backupEntries);
              return;
            }
            parseAndImport(raw, 'file');
            toast(t('importedMap'));
          } else {
            importMarkdownText(text, file.name);
          }
        } catch (e) {
          console.error('[import] ERROR:', e.message, e.stack);
          toast(t('importFail') + (e.message || t('unknownError')), 'err');
        }
      };
      reader.readAsText(file);
    }

    function looksLikeJson(text) {
      var s = text.trim();
      return (s.startsWith('{') && s.endsWith('}')) || (s.startsWith('[') && s.endsWith(']'));
    }

    function importMarkdownText(text, filename) {
      var defaultTitle = t('importedFromArray');
      var nodeData = MindMapCore.markdownToNodeData(text, defaultTitle);
      if (!nodeData) {
        toast(t('emptyMd'), 'warn');
        return null;
      }
      if (filename) {
        var base = filename.replace(/\.(md|markdown|txt)$/i, '');
        if (base && nodeData.topic === defaultTitle) nodeData.topic = base;
      }
      var result = parseAndImport({ nodeData: nodeData }, 'file', { dedupe: false });
      toast(t('importMd'));
      return result;
    }

    function openPasteMd() {
      var overlay = document.getElementById('paste-md-overlay');
      var input = document.getElementById('paste-md-input');
      if (overlay) overlay.classList.remove('hidden');
      if (input) {
        input.value = '';
        setTimeout(function() { input.focus(); }, 50);
      }
    }

    function closePasteMd() {
      var overlay = document.getElementById('paste-md-overlay');
      if (overlay) overlay.classList.add('hidden');
    }

    function confirmPasteMd() {
      var input = document.getElementById('paste-md-input');
      var text = input ? input.value : '';
      if (!text || !text.trim()) {
        toast(t('emptyMd'), 'warn');
        return;
      }
      importMarkdownText(text);
      closePasteMd();
    }

    // ===== Copy selection as Markdown / JSON =====
    function getSelectedNodeObj() {
      if (selectedNode && selectedNode.id) return selectedNode;
      if (mei && mei.currentNode && mei.currentNode.nodeObj) return mei.currentNode.nodeObj;
      return null;
    }

    function copyText(text) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        return navigator.clipboard.writeText(text);
      }
      return new Promise(function(resolve, reject) {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.left = '-9999px';
        document.body.appendChild(ta);
        ta.select();
        try {
          document.execCommand('copy');
          resolve();
        } catch (e) {
          reject(e);
        } finally {
          ta.remove();
        }
      });
    }

    function copySelectionAsMarkdown() {
      var node = getSelectedNodeObj();
      if (!node) { toast(t('selectNodeFirst'), 'warn'); return; }
      var md = MindMapCore.nodeToMarkdown(node, 0, t('untitled'));
      copyText(md).then(function() { toast(t('copied')); }).catch(function() {
        prompt(t('copied'), md);
      });
    }

    function copySelectionAsJSON() {
      var node = getSelectedNodeObj();
      if (!node) { toast(t('selectNodeFirst'), 'warn'); return; }
      var json = JSON.stringify(MindMapCore.stripNodeForExport(node, t('untitled')), null, 2);
      copyText(json).then(function() { toast(t('copied')); }).catch(function() {
        prompt(t('copied'), json);
      });
    }

    // ===== Node search (current map) =====
    function collectNodes(root) {
      var list = [];
      function walk(n) {
        if (!n) return;
        list.push(n);
        var kids = n.children || [];
        for (var i = 0; i < kids.length; i++) walk(kids[i]);
      }
      walk(root);
      return list;
    }

    function toggleNodeSearch() {
      var bar = document.getElementById('node-search-bar');
      if (!bar) return;
      var open = bar.classList.contains('hidden');
      if (open) {
        bar.classList.remove('hidden');
        var input = document.getElementById('node-search-input');
        if (input) {
          input.value = '';
          setTimeout(function() { input.focus(); }, 30);
        }
        nodeSearchHits = [];
        nodeSearchIndex = -1;
        updateNodeSearchCount();
      } else {
        closeNodeSearch();
      }
    }

    function closeNodeSearch() {
      var bar = document.getElementById('node-search-bar');
      if (bar) bar.classList.add('hidden');
      nodeSearchHits = [];
      nodeSearchIndex = -1;
    }

    function runNodeSearch(query) {
      nodeSearchHits = [];
      nodeSearchIndex = -1;
      query = (query || '').trim().toLowerCase();
      if (!query || !mei) {
        updateNodeSearchCount();
        return;
      }
      var root = mei.nodeData;
      if (!root) { updateNodeSearchCount(); return; }
      var all = collectNodes(root);
      for (var i = 0; i < all.length; i++) {
        var n = all[i];
        var hay = ((n.topic || '') + ' ' + (n.note || '') + ' ' + (n.hyperLink || '')).toLowerCase();
        if (hay.indexOf(query) !== -1) nodeSearchHits.push(n);
      }
      if (nodeSearchHits.length) {
        nodeSearchIndex = 0;
        focusSearchHit(0);
      }
      updateNodeSearchCount();
    }

    function updateNodeSearchCount() {
      var el = document.getElementById('node-search-count');
      if (!el) return;
      if (!nodeSearchHits.length) {
        el.textContent = '0/0';
      } else {
        el.textContent = (nodeSearchIndex + 1) + '/' + nodeSearchHits.length;
      }
    }

    function expandAncestorsForNode(node) {
      if (!mei || !node || typeof mei.findEle !== 'function' || typeof mei.expandNode !== 'function') return;
      var chain = [];
      var cur = node.parent;
      while (cur) {
        chain.unshift(cur);
        cur = cur.parent;
      }
      for (var i = 0; i < chain.length; i++) {
        if (chain[i].expanded === false) {
          var ancEl = mei.findEle(chain[i].id);
          if (ancEl) mei.expandNode(ancEl, true);
        }
      }
    }

    function focusSearchHit(idx) {
      if (!nodeSearchHits.length || !mei) return;
      nodeSearchIndex = ((idx % nodeSearchHits.length) + nodeSearchHits.length) % nodeSearchHits.length;
      var node = nodeSearchHits[nodeSearchIndex];
      try {
        var el = typeof mei.findEle === 'function' ? mei.findEle(node.id) : null;
        if (!el) {
          expandAncestorsForNode(node);
          el = typeof mei.findEle === 'function' ? mei.findEle(node.id) : null;
        }
        if (el) {
          if (typeof mei.selectNode === 'function') mei.selectNode(el);
          if (typeof mei.scrollIntoView === 'function') mei.scrollIntoView(el);
          else if (el.scrollIntoView) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
        }
        onNodeSelected((el && el.nodeObj) || node);
      } catch (e) {
        console.warn('[node-search]', e);
      }
      updateNodeSearchCount();
    }

    function nodeSearchNext(dir) {
      if (!nodeSearchHits.length) return;
      focusSearchHit(nodeSearchIndex + (dir || 1));
    }

    // ===== Drag & drop import =====
    function initDragDrop() {
      var overlay = document.getElementById('drop-overlay');
      function isFileDrag(e) {
        var dt = e.dataTransfer;
        if (!dt) return false;
        if (dt.types && (dt.types.indexOf ? dt.types.indexOf('Files') !== -1 : dt.types.contains('Files'))) return true;
        return false;
      }
      window.addEventListener('dragenter', function(e) {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth++;
        if (overlay) overlay.classList.remove('hidden');
      });
      window.addEventListener('dragleave', function(e) {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0 && overlay) overlay.classList.add('hidden');
      });
      window.addEventListener('dragover', function(e) {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      });
      window.addEventListener('drop', function(e) {
        if (!isFileDrag(e)) return;
        e.preventDefault();
        dragDepth = 0;
        if (overlay) overlay.classList.add('hidden');
        var files = e.dataTransfer.files;
        if (!files || !files.length) return;
        readAndImportFile(files[0]);
      });
    }

    // ===== PWA registration & install prompt =====
    function initPWA() {
      var proto = window.location.protocol;
      var host = window.location.hostname;
      if ('serviceWorker' in navigator && (proto === 'https:' || host === 'localhost' || host === '127.0.0.1')) {
        navigator.serviceWorker.register('./sw.js').catch(function(e) {
          console.warn('[pwa] sw register failed:', e);
        });
      }
      window.addEventListener('beforeinstallprompt', function(e) {
        e.preventDefault();
        deferredInstallPrompt = e;
        var btn = document.getElementById('btn-install-app');
        if (btn) btn.classList.remove('hidden');
      });
      window.addEventListener('appinstalled', function() {
        deferredInstallPrompt = null;
        var btn = document.getElementById('btn-install-app');
        if (btn) btn.classList.add('hidden');
        toast(t('installSuccess'));
      });
    }

    function installApp() {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      deferredInstallPrompt.userChoice.finally(function() {
        deferredInstallPrompt = null;
        var btn = document.getElementById('btn-install-app');
        if (btn) btn.classList.add('hidden');
      });
    }

    function onLangChange() {
      renderMapList();
      syncCanvasToolbarUI();
      scheduleSyncNoteBadges();
      setTimeout(function() { translateContextMenuDOM(); }, 50);
      if (selectedNode) updatePanelContent();
      else updatePanelEmpty();
      var hint = document.getElementById('panel-toggle-hint');
      if (hint) hint.title = t(panelVisible ? 'closePanel' : 'openPanel');
      updateNodeSearchCount();
    }

    // ===== Theme =====
    function toggleTheme() {
      state.theme = state.theme === 'light' ? 'dark' : 'light';
      saveState();
      applyTheme();
    }

    function applyTheme() {
      document.documentElement.setAttribute('data-theme', state.theme);
      var metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) {
        metaTheme.setAttribute('content', state.theme === 'dark' ? '#1c1c1e' : '#f2f2f7');
      }
      const btn = document.getElementById('theme-btn');
      if (btn) {
        if (state.theme === 'dark') {
          btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
        } else {
          btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>';
        }
      }
      if (mei && typeof mei.changeTheme === 'function') {
        try {
          mei.changeTheme(buildAppTheme(state.theme === 'dark'));
        } catch (e) {
          const theme = state.theme === 'dark' ? MindElixir.DARK_THEME : MindElixir.THEME;
          mei.changeTheme(theme);
        }
        syncCanvasToolbarUI();
        scheduleSyncNoteBadges();
      }
    }

    // ===== Sidebar / menus =====
    function applySidebarState() {
      var sidebar = document.getElementById('sidebar');
      var backdrop = document.getElementById('sidebar-backdrop');
      var collapsed = !!state.sidebarCollapsed;
      document.body.classList.toggle('sidebar-collapsed', collapsed);
      if (sidebar) sidebar.classList.toggle('collapsed', collapsed);
      var isMobile = window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
      if (backdrop) {
        backdrop.classList.toggle('visible', isMobile && !collapsed);
      }
      setTimeout(relayoutMap, 280);
    }

    function toggleSidebar() {
      state.sidebarCollapsed = !state.sidebarCollapsed;
      saveState();
      applySidebarState();
    }

    function closeMenus() {
      var exportMenu = document.getElementById('export-menu');
      var moreMenu = document.getElementById('more-menu');
      if (exportMenu) exportMenu.classList.add('hidden');
      if (moreMenu) moreMenu.classList.add('hidden');
    }

    function toggleExportMenu(e) {
      if (e) e.stopPropagation();
      var menu = document.getElementById('export-menu');
      var more = document.getElementById('more-menu');
      if (more) more.classList.add('hidden');
      if (menu) menu.classList.toggle('hidden');
    }

    function toggleMoreMenu(e) {
      if (e) e.stopPropagation();
      var menu = document.getElementById('more-menu');
      var exp = document.getElementById('export-menu');
      if (exp) exp.classList.add('hidden');
      if (menu) menu.classList.toggle('hidden');
    }

    function mapDotColor(name) {
      var s = String(name || '');
      var h = 0;
      for (var i = 0; i < s.length; i++) h = ((h << 5) - h) + s.charCodeAt(i);
      return MAP_DOT_COLORS[Math.abs(h) % MAP_DOT_COLORS.length];
    }

    function updateCanvasEmpty() {
      var el = document.getElementById('canvas-empty');
      if (!el) return;
      var show = !state.maps || state.maps.length === 0;
      el.classList.toggle('hidden', !show);
    }

    function toggleShortcuts() {
      document.getElementById('shortcuts-panel').classList.toggle('hidden');
    }

    // ===== Sidebar rendering =====
    function formatRelativeTime(ts) {
      if (!ts) return '';
      var d = Date.now() - ts;
      if (d < 60 * 1000) return t('justNow');
      if (d < 60 * 60 * 1000) return Math.floor(d / 60000) + t('minutesAgo');
      if (d < 24 * 60 * 60 * 1000) return Math.floor(d / 3600000) + t('hoursAgo');
      if (d < 7 * 24 * 60 * 60 * 1000) return Math.floor(d / 86400000) + t('daysAgo');
      try {
        return new Date(ts).toLocaleDateString(LANG === 'zh' ? 'zh-CN' : 'en', { month: 'short', day: 'numeric' });
      } catch (e) {
        return '';
      }
    }

    function renderMapList() {
      const list = document.getElementById('map-list');
      if (!list) return;
      const sortSel = document.getElementById('map-sort-select');
      if (sortSel) sortSel.value = state.sortBy || 'updated';

      const q = (mapListQuery || '').trim().toLowerCase();
      const maps = MindMapCore.sortMapsList(state.maps, state.sortBy);
      const esc = MindMapCore.escapeHtmlStr;
      let visible = 0;

      list.innerHTML = maps.map(m => {
        const match = !q || (m.name || '').toLowerCase().indexOf(q) !== -1;
        if (match) visible++;
        const ts = state.sortBy === 'created' ? (m.createdAt || m.updatedAt) : (m.updatedAt || m.createdAt);
        const timeStr = formatRelativeTime(ts);
        const color = mapDotColor(m.name || m.id);
        const pinTitle = m.pinned ? t('unpinMap') : t('pinMap');
        return `
        <div class="map-item${m.id === state.currentMapId ? ' active' : ''}${match ? '' : ' hidden-filter'}" data-id="${esc(m.id)}" onclick="App.switchMap('${esc(m.id)}')">
          <span class="map-dot" style="background:${color}"></span>
          <div class="map-item-body">
            <span class="map-name" ondblclick="event.stopPropagation(); App.startRename('${esc(m.id)}')" title="${esc(t('rename'))}">${esc(m.name)}</span>
            ${timeStr ? `<span class="map-time">${esc(timeStr)}</span>` : ''}
          </div>
          <div class="map-actions">
            <button class="map-action map-pin${m.pinned ? ' pinned' : ''}" onclick="event.stopPropagation(); App.togglePinMap('${esc(m.id)}')" title="${esc(pinTitle)}" aria-label="${esc(pinTitle)}">
              <svg viewBox="0 0 24 24" fill="${m.pinned ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2"><path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16h14v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a1 1 0 0 0 0-2H8a1 1 0 0 0 0 2h1v4.76z"/></svg>
            </button>
            <button class="map-action map-dup" onclick="event.stopPropagation(); App.duplicateMap('${esc(m.id)}')" title="${esc(t('duplicateMap'))}" aria-label="${esc(t('duplicateMap'))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
            <button class="map-action map-delete" onclick="event.stopPropagation(); App.deleteMap('${esc(m.id)}')" title="${esc(t('delete'))}" aria-label="${esc(t('delete'))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>`;
      }).join('');

      if (q && visible === 0) {
        list.innerHTML += `<div class="map-item" style="cursor:default;opacity:.7;justify-content:center;">${esc(t('noMapMatch'))}</div>`;
      }
      updateCanvasEmpty();
    }

    function onMapListSearch(value) {
      mapListQuery = value || '';
      renderMapList();
    }

    function downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    }

    // ===== Init =====
    function init() {
      loadState();
      if (window.matchMedia && window.matchMedia('(max-width: 768px)').matches) {
        if (state.sidebarCollapsed === false && state._mobileDefaulted === undefined) {
          state.sidebarCollapsed = true;
        }
      }
      applyTheme();
      applyI18n();
      applySidebarState();
      initPWA();

      if (loadFromShareURL()) {
        loadMindMap(state.currentMapId);
        renderMapList();
        var mapContainer = document.getElementById('map-container');
        if (mapContainer) mapContainer.classList.remove('hidden');
      } else if (state.maps.length === 0) {
        renderMapList();
        createMap(t('defaultMap'));
      } else {
        renderMapList();
        const currentId = state.currentMapId || state.maps[0].id;
        switchMap(currentId);
      }
      updateCanvasEmpty();
      autoImport();
      setTimeout(() => translateContextMenuDOM(), 500);

      initPanelResize();
      initDragDrop();

      // Close dropdowns on outside click
      document.addEventListener('click', function(e) {
        if (!e.target.closest('.dropdown')) closeMenus();
      });

      // Confirm modal events
      var confirmOverlay = document.getElementById('confirm-modal-overlay');
      var confirmCancel = document.getElementById('confirm-modal-cancel');
      var confirmOk = document.getElementById('confirm-modal-ok');
      if (confirmOverlay) {
        confirmOverlay.addEventListener('click', function(e) {
          if (e.target === confirmOverlay) resolveConfirm(false);
        });
      }
      if (confirmCancel) confirmCancel.addEventListener('click', function() { resolveConfirm(false); });
      if (confirmOk) confirmOk.addEventListener('click', function() { resolveConfirm(true); });

      // Map list search & sort
      var mapSearch = document.getElementById('map-list-search');
      if (mapSearch) {
        mapSearch.addEventListener('input', function() { onMapListSearch(mapSearch.value); });
      }
      var mapSort = document.getElementById('map-sort-select');
      if (mapSort) {
        mapSort.addEventListener('change', function() { setMapSort(mapSort.value); });
      }

      // Node search bar
      var nsInput = document.getElementById('node-search-input');
      if (nsInput) {
        nsInput.addEventListener('input', function() { runNodeSearch(nsInput.value); });
        nsInput.addEventListener('keydown', function(e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            nodeSearchNext(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            closeNodeSearch();
          }
        });
      }
      var nsPrev = document.getElementById('node-search-prev');
      var nsNext = document.getElementById('node-search-next');
      var nsClose = document.getElementById('node-search-close');
      if (nsPrev) nsPrev.addEventListener('click', function() { nodeSearchNext(-1); });
      if (nsNext) nsNext.addEventListener('click', function() { nodeSearchNext(1); });
      if (nsClose) nsClose.addEventListener('click', closeNodeSearch);

      // Paste MD modal
      var pasteOverlay = document.getElementById('paste-md-overlay');
      if (pasteOverlay) {
        pasteOverlay.addEventListener('click', function(e) {
          if (e.target === pasteOverlay) closePasteMd();
        });
      }

      // XMind multi-sheet picker modal
      var xmindOverlay = document.getElementById('xmind-sheets-overlay');
      if (xmindOverlay) {
        xmindOverlay.addEventListener('click', function(e) {
          if (e.target === xmindOverlay) closeXMindSheetPicker();
        });
      }

      // Right panel tabs & note edit/preview mode
      document.getElementById('tab-link').addEventListener('click', function() { setPanelTab('link'); });
      document.getElementById('tab-note').addEventListener('click', function() { setPanelTab('note'); });
      var noteEditBtn = document.getElementById('note-mode-edit');
      var notePrevBtn = document.getElementById('note-mode-preview');
      if (noteEditBtn) noteEditBtn.addEventListener('click', function() { setNoteMode('edit'); });
      if (notePrevBtn) notePrevBtn.addEventListener('click', function() { setNoteMode('preview'); });

      // Link & Note inputs
      document.getElementById('node-link-set-btn').addEventListener('click', function() { setNodeLink(); });
      document.getElementById('node-link-open-btn').addEventListener('click', function() { openLinkExternally(); });
      document.getElementById('node-link-input').addEventListener('keydown', function(e) {
        if (e.key === 'Enter') { e.preventDefault(); setNodeLink(); }
      });
      document.getElementById('node-note-input').addEventListener('input', function() { saveNodeNote(); });

      // Global keyboard shortcuts
      document.addEventListener('keydown', e => {
        // Confirm modal captures Enter / Escape
        if (confirmResolver) {
          if (e.key === 'Escape') { e.preventDefault(); resolveConfirm(false); }
          else if (e.key === 'Enter') { e.preventDefault(); resolveConfirm(true); }
          return;
        }

        var tag = (e.target && e.target.tagName) || '';
        var typing = tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable);

        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          saveCurrentMap();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
          e.preventDefault();
          var bar = document.getElementById('node-search-bar');
          if (bar && bar.classList.contains('hidden')) toggleNodeSearch();
          else {
            var input = document.getElementById('node-search-input');
            if (input) input.focus();
          }
          return;
        }
        // Global Undo / Redo when focus is outside #map and not typing
        var mapEl = document.getElementById('map');
        if (!typing && (e.ctrlKey || e.metaKey) && mapEl && !mapEl.contains(e.target)) {
          var k = e.key.toLowerCase();
          if (k === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
          if (k === 'y' || (k === 'z' && e.shiftKey)) { e.preventDefault(); redo(); return; }
        }
        if (e.key === 'Escape') {
          document.getElementById('shortcuts-panel').classList.add('hidden');
          closePasteMd();
          closeXMindSheetPicker();
          closeNodeSearch();
          closeMenus();
          if (panelVisible && !typing) toggleRightPanel();
        }
      });

      var resizeTimer = null;
      window.addEventListener('resize', function() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(relayoutMap, 150);
      });

      window.addEventListener('beforeunload', () => { flushSave({ quiet: true }); });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushSave({ quiet: true });
      });
      window.addEventListener('pagehide', () => { flushSave({ quiet: true }); });

      document.addEventListener('click', e => {
        const panel = document.getElementById('shortcuts-panel');
        if (!panel.classList.contains('hidden') &&
            !panel.contains(e.target) &&
            !e.target.closest('[onclick*="toggleShortcuts"]')) {
          panel.classList.add('hidden');
        }
      });
    }

    return {
      init,
      createMap,
      duplicateMap,
      togglePinMap,
      setMapSort,
      switchMap,
      deleteMap,
      renameMap,
      startRename,
      saveCurrentMap,
      undo,
      redo,
      fitCanvas,
      exportJSON,
      exportPNG,
      exportSVG,
      exportMarkdown,
      exportAllBackup,
      importJSON,
      importFile,
      toggleTheme,
      toggleShortcuts,
      toggleRightPanel,
      toggleSidebar,
      toggleExportMenu,
      toggleMoreMenu,
      closeMenus,
      setPanelTab,
      setNoteMode,
      setNodeLink,
      openLinkExternally,
      shareMap,
      toggleNodeSearch,
      openPasteMd,
      closePasteMd,
      confirmPasteMd,
      closeXMindSheetPicker,
      confirmXMindSheetPicker,
      toggleAllXMindSheets,
      copySelectionAsMarkdown,
      copySelectionAsJSON,
      installApp,
      onLangChange,
    };
  })();

  document.addEventListener('DOMContentLoaded', () => {
    if (typeof MindElixir === 'undefined') {
      document.body.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100vh;font-family:sans-serif;color:#86868b;"><p>' + t('loadError') + '</p></div>';
      return;
    }
    App.init();
  });
}
