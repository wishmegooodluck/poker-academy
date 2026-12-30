/* 扑克学院 · 应用逻辑（无依赖） */
(function () {
  'use strict';

  var LS_KEY = 'pokeracademy.v1';
  var TOTAL_LESSONS = 0;
  var MODULES = window.PA_MODULES || [];
  var LESSONS = {};   // id -> {lesson, module}
  var ALLQ = {};      // qid -> {q, lessonId, moduleId, index}
  MODULES.forEach(function (m) {
    m.lessons.forEach(function (l) {
      TOTAL_LESSONS++;
      LESSONS[l.id] = { lesson: l, module: m };
      l.quiz.forEach(function (q, i) { ALLQ[l.id + ':' + i] = { q: q, lessonId: l.id, moduleId: m.id, index: i }; });
    });
  });

  /* ---------------- state ---------------- */
  var state = loadState();

  function defaultState() {
    return { v: 1, created: Date.now(), lessons: {}, quiz: {}, days: {}, sims: {}, last: null };
  }
  function loadState() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return defaultState();
      var s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return defaultState();
      s.v = s.v || 1; s.lessons = s.lessons || {}; s.quiz = s.quiz || {}; s.days = s.days || {}; s.sims = s.sims || {};
      return s;
    } catch (e) { return defaultState(); }
  }
  var saveTimer = null;
  function save() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
      catch (e) { toast('保存失败：浏览器存储不可用'); }
    }, 120);
  }
  function saveNow() { try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {} }

  /* ---------------- utils ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function el(html) { var d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstChild; }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function md(s) {
    return esc(s)
      .replace(/\{\{([A-Za-z0-9_]+)\}\}/g, function (m, id) {
        var c = (window.PA_CALCS || {})[id];
        if (!c) return '';
        return '<span class="calc" role="button" tabindex="0" data-calc="' + id + '">' + esc(c.label) + '</span>';
      })
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>');
  }

  /* ---------------- calc sheet（点数字 → 弹出计算过程，默认隐藏） ---------------- */
  var sheetEl = null;
  function closeSheet() {
    if (!sheetEl) return;
    var s = sheetEl; sheetEl = null;
    s.classList.remove('show');
    setTimeout(function () { if (s.parentNode) s.parentNode.removeChild(s); }, 220);
  }
  function openCalc(id) {
    var c = (window.PA_CALCS || {})[id];
    if (!c) return;
    closeSheet();
    var steps = (c.steps || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('');
    var s = el('<div class="sheet-wrap" role="dialog" aria-modal="true">' +
      '<div class="sheet-bg" data-sheet-close></div>' +
      '<div class="sheet">' +
      '<div class="sheet-grip"></div>' +
      '<div class="sheet-head"><div class="sheet-kicker">计算过程</div><button class="sheet-x" data-sheet-close aria-label="关闭">✕</button></div>' +
      '<div class="sheet-title">' + esc(c.title || c.label) + '</div>' +
      '<ol class="sheet-steps">' + steps + '</ol>' +
      (c.result ? '<div class="sheet-result"><small>结果</small><b>' + esc(c.result) + '</b></div>' : '') +
      '</div></div>');
    document.body.appendChild(s);
    sheetEl = s;
    requestAnimationFrame(function () { s.classList.add('show'); });
  }
  function bindCalcSheets() {
    document.addEventListener('click', function (e) {
      var t = e.target && e.target.closest ? e.target.closest('[data-calc]') : null;
      if (t) { e.preventDefault(); openCalc(t.getAttribute('data-calc')); return; }
      if (e.target && e.target.closest && e.target.closest('[data-sheet-close]')) { e.preventDefault(); closeSheet(); }
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeSheet();
      if ((e.key === 'Enter' || e.key === ' ') && e.target && e.target.classList && e.target.classList.contains('calc')) {
        e.preventDefault(); openCalc(e.target.getAttribute('data-calc'));
      }
    });
  }
  function pct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function num(x, d) { return Number(x).toFixed(d === undefined ? 1 : d); }
  function dayKey(d) {
    d = d || new Date();
    var y = d.getFullYear(), m = ('0' + (d.getMonth() + 1)).slice(-2), dd = ('0' + d.getDate()).slice(-2);
    return y + '-' + m + '-' + dd;
  }
  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    if (!t) { t = el('<div id="toast" class="toast"></div>'); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2200);
  }

  /* ---------------- progress helpers ---------------- */
  function doneCount() { var n = 0; for (var k in state.lessons) if (state.lessons[k] && state.lessons[k].done) n++; return n; }
  function isDone(lid) { return !!(state.lessons[lid] && state.lessons[lid].done); }
  function markDone(lid) { state.lessons[lid] = state.lessons[lid] || {}; state.lessons[lid].done = Date.now(); save(); }
  function quizStats() {
    var ok = 0, bad = 0;
    for (var k in state.quiz) { ok += state.quiz[k].ok || 0; bad += state.quiz[k].bad || 0; }
    return { ok: ok, bad: bad, total: ok + bad, acc: (ok + bad) ? ok / (ok + bad) : null };
  }
  function streakDays() {
    var has = function (d) { return (state.days[dayKey(d)] || 0) >= 60; };
    var cur = new Date();
    if (!has(cur)) cur.setDate(cur.getDate() - 1);
    var n = 0;
    while (has(cur)) { n++; cur.setDate(cur.getDate() - 1); }
    return n;
  }
  function todayMinutes() { return Math.round((state.days[dayKey()] || 0) / 60); }
  function wrongEntries() {
    var out = [];
    for (var qid in state.quiz) {
      var r = state.quiz[qid];
      if (r && r.stage > 0 && ALLQ[qid]) out.push({ qid: qid, r: r, info: ALLQ[qid] });
    }
    out.sort(function (a, b) { return (a.r.due || 0) - (b.r.due || 0); });
    return out;
  }
  function recordAnswer(qid, correct) {
    var r = state.quiz[qid] || (state.quiz[qid] = { ok: 0, bad: 0, stage: 0, due: 0 });
    if (correct) {
      r.ok++;
      if (r.stage > 0) {
        r.stage++;
        if (r.stage >= 3) { r.stage = 0; r.due = 0; }
        else { r.due = Date.now() + 3 * 864e5; }
      }
    } else {
      r.bad++; r.stage = 1; r.due = Date.now() + 864e5;
    }
    save();
  }

  /* ---------------- content renderer ---------------- */
  /* 公式块：每一行/每一步各占一行；以 = → + 开头的行识别为“上一步的延续”，缩进显示 */
  function fContLine(t) {
    return '<div class="f-line cont"><span class="f-arrow">' + esc(t.charAt(0)) + '</span><span class="f-body">' +
      md(t.slice(1).replace(/^\s+/, '').replace(/\s{2,}/g, ' ')) + '</span></div>';
  }
  function renderFormula(v) {
    var lines = String(v).split('\n');
    var html = '<div class="formula">';
    lines.forEach(function (raw) {
      var line = raw.replace(/\s+$/, '');
      if (!line.trim()) { html += '<div class="f-gap"></div>'; return; }
      var t = line.replace(/^\s+/, '');
      if (/^([=→+←])/.test(t)) { html += fContLine(t); return; }
      var rawSegs = t.split(/\s{2,}/).map(function (x) { return x.trim(); }).filter(Boolean);
      var segs = [];
      for (var si = 0; si < rawSegs.length; si++) {
        if (/^([=→+←])$/.test(rawSegs[si]) && si + 1 < rawSegs.length) { segs.push(rawSegs[si] + ' ' + rawSegs[si + 1]); si++; }
        else segs.push(rawSegs[si]);
      }
      var main = segs.shift() || '';
      var keyLike = main.length <= 14 && main.indexOf('=') < 0 && main.indexOf('：') < 0;
      var tails = [], arrows = [], hitArrow = false;
      segs.forEach(function (x) {
        if (/^([=→+←])/.test(x)) { hitArrow = true; arrows.push(x); return; }
        if (hitArrow) arrows.push(x); else tails.push(x);
      });
      var inner;
      if (keyLike && !tails.length && arrows.length) {
        inner = '<span class="f-key">' + md(main) + '</span><span class="f-expr">' + md(arrows.shift()) + '</span>';
      } else if (keyLike && tails.length) {
        inner = '<span class="f-key">' + md(main) + '</span><span class="f-expr">' + tails.map(md).join(' ') + '</span>';
      } else {
        inner = '<span class="f-expr">' + md(main) + '</span>' + tails.map(function (x) { return '<span class="f-tail">' + md(x) + '</span>'; }).join('');
      }
      html += '<div class="f-line">' + inner + '</div>';
      // 同一行里以 → / = 开头的后续片段，各占一行（缩进）
      if (arrows.length) {
        arrows.forEach(function (a, i) {
          if (/^([=→+←])/.test(a)) html += fContLine(a);
          else if (i > 0) html += '<div class="f-line cont"><span class="f-body">' + md(a) + '</span></div>';
        });
      }
    });
    return html + '</div>';
  }
  function renderContent(blocks) {
    var html = '';
    blocks.forEach(function (b) {
      var t = b[0], v = b[1];
      if (t === 'p') html += '<p>' + md(v) + '</p>';
      else if (t === 'h') html += '<h3>' + md(v) + '</h3>';
      else if (t === 'f') html += renderFormula(v);
      else if (t === 'note') html += '<div class="note">' + md(v) + '</div>';
      else if (t === 'ul') html += '<ul>' + v.map(function (x) { return '<li>' + md(x) + '</li>'; }).join('') + '</ul>';
      else if (t === 'table') {
        var cols = 0;
        v.forEach(function (row) { var n = row.split('|').length; if (n > cols) cols = n; });
        html += '<div class="table-wrap' + (cols >= 4 ? ' wide' : '') + '"><table class="tbl">';
        v.forEach(function (row) {
          html += '<tr>' + row.split('|').map(function (c) { return '<td>' + md(c.trim()) + '</td>'; }).join('') + '</tr>';
        });
        html += '</table></div>';
      }
    });
    return html;
  }

  /* ---------------- quiz card ---------------- */
  function quizCard(qid, info, opts) {
    opts = opts || {};
    var card = el('<div class="q-card" data-qid="' + qid + '">' +
      (opts.badge ? '<span class="q-badge">' + esc(opts.badge) + '</span>' : '') +
      '<div class="q-text">' + esc(info.q.q) + '</div>' +
      '<div class="opts"></div>' +
      '<div class="explain"></div>' +
      '</div>');
    var optsBox = $('.opts', card), explain = $('.explain', card), locked = false;
    info.q.opts.forEach(function (o, i) {
      var b = el('<button class="opt">' + esc(o) + '</button>');
      b.addEventListener('click', function () {
        if (locked) return;
        locked = true;
        var correct = i === info.q.a;
        $$('.opt', optsBox).forEach(function (x, j) {
          if (j === info.q.a) x.classList.add('correct');
          else if (j === i) x.classList.add('wrong');
          else x.classList.add('dimmed');
        });
        explain.innerHTML = (correct ? '<b>答对了。</b> ' : '<b>答错了。</b> ') + esc(info.q.why);
        explain.classList.add('show');
        if (typeof opts.onAnswer === 'function') opts.onAnswer(qid, correct, info);
      });
      optsBox.appendChild(b);
    });
    return card;
  }

  /* ---------------- range data & widget ---------------- */
  var RANKS = 'AKQJT98765432';
  // RANKS is descending (A..2): index 0 = A, 12 = 2
  function pairsFrom(start) { // '5' -> 55,66,77,88,99,TT,JJ,QQ,KK,AA
    var out = [], i = RANKS.indexOf(start);
    for (var j = i; j >= 0; j--) out.push(RANKS[j] + RANKS[j]);
    return out;
  }
  function seq(prefix, from, to) { // from lower rank up to higher rank: seq('A','T','K') -> AT,AJ,AQ,AK
    var out = [], i = RANKS.indexOf(from), e = RANKS.indexOf(to);
    for (var j = i; j >= e; j--) out.push(prefix + RANKS[j]);
    return out;
  }
  function s(prefix, from, to) { return seq(prefix, from, to).map(function (x) { return x + 's'; }); }
  function o(prefix, from, to) { return seq(prefix, from, to).map(function (x) { return x + 'o'; }); }

  var RANGES = {};
  // UTG ~15%
  RANGES.UTG = [].concat(
    pairsFrom('5'),
    ['AKs', 'AQs', 'AJs', 'ATs', 'A9s', 'A5s', 'A4s'],
    ['KQs', 'KJs', 'KTs', 'QJs', 'QTs', 'JTs', 'T9s', '98s', '87s', '76s', '65s', '54s'],
    ['AKo', 'AQo', 'AJo', 'ATo', 'KQo']
  );
  // HJ ~19%
  RANGES.HJ = [].concat(
    pairsFrom('4'),
    ['AKs', 'AQs', 'AJs', 'ATs', 'A9s', 'A8s', 'A5s', 'A4s', 'A3s'],
    ['KQs', 'KJs', 'KTs', 'K9s', 'QJs', 'QTs', 'Q9s', 'JTs', 'J9s', 'T9s', 'T8s', '98s', '87s', '76s', '65s', '54s'],
    ['AKo', 'AQo', 'AJo', 'ATo', 'A9o', 'KQo', 'KJo']
  );
  // CO ~25%
  RANGES.CO = [].concat(
    pairsFrom('2'),
    s('A', '2', 'K'),
    s('K', '8', 'Q'), s('Q', '9', 'J'), s('J', '9', 'T'), ['T8s', 'T9s'],
    ['98s', '87s', '76s', '65s', '54s'],
    o('A', '9', 'K'), o('K', 'T', 'Q'), o('Q', 'T', 'J'), ['JTo']
  );
  // BTN ~42%
  RANGES.BTN = [].concat(
    pairsFrom('2'),
    s('A', '2', 'K'), s('K', '2', 'Q'),
    s('Q', '5', 'J'), s('J', '7', 'T'), s('T', '7', '9'),
    ['96s', '97s', '98s', '86s', '87s', '76s', '65s', '54s'],
    o('A', '2', 'K'), o('K', '9', 'Q'), o('Q', '9', 'J'), o('J', '9', 'T'), ['T8o', 'T9o', '98o']
  );
  // SB ~40%
  RANGES.SB = [].concat(
    pairsFrom('2'),
    s('A', '2', 'K'), s('K', '2', 'Q'),
    s('Q', '5', 'J'), s('J', '7', 'T'), s('T', '7', '9'),
    ['96s', '97s', '98s', '86s', '87s', '76s', '65s', '54s'],
    o('A', '2', 'K'), o('K', '9', 'Q'), o('Q', '9', 'J'), o('J', '9', 'T'), ['T9o']
  );
  var RANGE_POS = ['UTG', 'HJ', 'CO', 'BTN', 'SB'];
  var RANGE_PCT = {};
  RANGE_POS.forEach(function (p) {
    var set = {}; RANGES[p].forEach(function (h) { set[h] = true; });
    var combos = 0;
    Object.keys(set).forEach(function (h) { combos += h.length === 2 ? 6 : (h[2] === 's' ? 4 : 12); });
    RANGE_PCT[p] = { pct: combos / 1326, combos: combos, set: set };
  });

  function handAt(r, c) {
    if (r === c) return RANKS[r] + RANKS[r];
    if (c > r) return RANKS[r] + RANKS[c] + 's';
    return RANKS[c] + RANKS[r] + 'o';
  }

  /* ---------- 互动计算器：每个输出都带推导 ---------- */
  function wfmt(x) {
    var r = Math.round(x * 100) / 100;
    return String(r);
  }
  function wpc(x) {
    var s = (x * 100).toFixed(2);
    s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s + '%';
  }
  /* 权益的来源：听牌用 outs 精确算；成牌用课程里的“经验档位”（明确标注不是公式）；最后才允许手动 */
  var EQ_PRESETS = [
    { k: 'gutshot', t: '卡顺 4 outs', outs: 4 },
    { k: 'oesd', t: '两头顺 8 outs', outs: 8 },
    { k: 'flush', t: '同花 9 outs', outs: 9 },
    { k: 'combo', t: '组合听牌 15 outs', outs: 15 },
    { k: 'tptk', t: '顶对（经验档位）', eq: 0.70, note: '经验档位，不是公式：顶对顶踢 vs 对手下注范围通常约 65~75%（见模块 7 第四节「经验胜率」表）。' },
    { k: 'second', t: '中对（经验档位）', eq: 0.50, note: '经验档位，不是公式：中对（第二对）vs 1/3~1/2 池下注范围通常约 45~55%（见模块 7 第四节「经验胜率」表）。' },
    { k: 'manual', t: '手动输入' }
  ];
  function eqTwoCards(o) { return 1 - ((47 - o) / 47) * ((46 - o) / 46); }
  function eqOneCard(o) { return o / 46; }
  function eqPresetNote(p, e) {
    if (p.outs) {
      var o = p.outs;
      return '权益从哪来：翻牌圈 ' + o + ' 张 outs，两张牌未发 → 1 − (47−' + o + ')/47 × (46−' + o + ')/46 = 1 − ' +
        num((47 - o) / 47, 4) + ' × ' + num((46 - o) / 46, 4) + ' = ' + pct(e) +
        '（心算用 2-4 法则：' + o + ' × 4 = ' + (o * 4) + '%）。';
    }
    if (p.eq !== undefined) return p.note;
    return '手动值 ' + pct(e, 0) + '：只用于“如果胜率是 X”的敏感性分析；真实牌桌上请用 outs × 2/4 或经验档位估。';
  }
  function mountEqPicker(root, onChange) {
    var chipsBox = $('[data-eqchips]', root), field = $('[data-eqfield]', root);
    var slider = $('[data-eq]', root), sv = $('[data-eqv]', root), note = $('[data-eqnote]', root);
    var cur = 'flush';
    function paint() {
      $$('.chip', chipsBox).forEach(function (c) { c.classList.toggle('on', c.getAttribute('data-k') === cur); });
      var p = EQ_PRESETS.filter(function (x) { return x.k === cur; })[0];
      var e;
      if (cur === 'manual') {
        field.style.display = '';
        e = (parseInt(slider.value, 10) || 0) / 100;
      } else {
        field.style.display = 'none';
        e = p.outs ? eqTwoCards(p.outs) : p.eq;
        slider.value = Math.round(e * 100);
      }
      sv.textContent = Math.round(e * 100) + '%';
      note.textContent = eqPresetNote(p, e);
      return e;
    }
    EQ_PRESETS.forEach(function (p) {
      var b = el('<button class="chip" data-k="' + p.k + '">' + p.t + '</button>');
      b.addEventListener('click', function () { cur = p.k; onChange(); });
      chipsBox.appendChild(b);
    });
    slider.addEventListener('input', function () { if (cur === 'manual') onChange(); });
    return { eq: paint };
  }
  function sizeChips(box, P, B) {
    [[0.333, '1/3 池'], [0.5, '1/2 池'], [0.667, '2/3 池'], [1, '1 池'], [1.5, '1.5 池'], [2, '2 池']].forEach(function (x) {
      var b = el('<button class="chip">' + x[1] + '</button>');
      b.addEventListener('click', function () { B.value = Math.round(parseFloat(P.value || 0) * x[0]); B.dispatchEvent(new Event('input')); });
      box.appendChild(b);
    });
  }

  function makeRangeWidget(cfg) {
    var mode = cfg.mode || 'open';
    var wrap = el('<div class="widget"><div class="w-head"><div class="w-title">' +
      (mode === 'explore' ? '起手牌网格 · 点一格看详情' : '开池范围网格 · 切换位置') +
      '</div><div class="w-title" data-pct></div></div>' +
      '<div class="w-sub">右上角的百分比和组合数不是给定的，是按每个格子的组合数加出来的，推导写在网格下面。</div>' +
      '<div class="chips" data-tabs></div>' +
      '<div class="range-grid" data-grid></div>' +
      '<div class="w-deriv" data-bd>—</div>' +
      '<div class="range-pick" data-pick>点任意一格，看这手牌有多少种组合。</div>' +
      '<div class="rg-legend"><span><i style="background:var(--accent-fill)"></i>开池加注</span><span><i style="background:var(--bg-3)"></i>弃牌</span></div>' +
      '</div>');
    var tabs = $('[data-tabs]', wrap), grid = $('[data-grid]', wrap), pick = $('[data-pick]', wrap), pctEl = $('[data-pct]', wrap), bdEl = $('[data-bd]', wrap);
    var cur = mode === 'explore' ? null : 'UTG';

    if (mode === 'explore') tabs.style.display = 'none';

    function buildTabs() {
      if (mode === 'explore') return;
      RANGE_POS.forEach(function (p) {
        var b = el('<button class="chip' + (p === cur ? ' on' : '') + '">' + p + '</button>');
        b.addEventListener('click', function () {
          cur = p; tabs.innerHTML = ''; buildTabs(); buildGrid(); pick.textContent = '点任意一格，看这手牌有多少种组合。';
        });
        tabs.appendChild(b);
      });
    }

    function breakdown(p) {
      var b = { pair: 0, suited: 0, off: 0, n: 0 };
      Object.keys(RANGE_PCT[p].set).forEach(function (h) {
        b.n++;
        if (h.length === 2) b.pair += 6;
        else if (h.charAt(2) === 's') b.suited += 4;
        else b.off += 12;
      });
      return b;
    }

    function buildGrid() {
      grid.innerHTML = '';
      var info = cur ? RANGE_PCT[cur] : null;
      pctEl.textContent = info ? (num(info.pct * 100, 1) + '% · ' + info.combos + ' 组合') : '';
      if (info) {
        var bd = breakdown(cur);
        bdEl.style.display = '';
        bdEl.textContent = '推导：对子格每格 6 种组合（C(4,2) = 4×3÷2）、同花格 4 种（4 个花色）、非同花格 12 种（4×3）。' +
          cur + ' 共 ' + bd.n + ' 格 → 对子 ' + bd.pair + ' + 同花 ' + bd.suited + ' + 非同花 ' + bd.off + ' = ' + info.combos +
          ' 组合；' + info.combos + ' ÷ 1326（全部起手牌组合数）= ' + num(info.pct * 100, 1) + '%。';
      } else { bdEl.style.display = 'none'; }
      for (var r = 0; r < 13; r++) {
        for (var c = 0; c < 13; c++) {
          var h = handAt(r, c);
          var on = info && info.set[h];
          var cell = el('<button class="rg-cell' + (on ? ' in' : '') + '" data-h="' + h + '">' + h + '</button>');
          cell.addEventListener('click', function () { showPick(this.getAttribute('data-h')); });
          grid.appendChild(cell);
        }
      }
    }
    function showPick(h) {
      var isPair = h.length === 2;
      var suited = h.charAt(2) === 's';
      var combos = isPair ? 6 : (suited ? 4 : 12);
      var why = isPair ? 'C(4,2) = 4×3÷2 = 6' : (suited ? '4 个花色 = 4' : '4×3 = 12（第 1 张 4 种花色 × 第 2 张剩 3 种）');
      var inRange = cur && RANGE_PCT[cur].set[h];
      pick.innerHTML = '<b>' + h + '</b> · ' + (isPair ? '对子' : (suited ? '同花' : '非同花')) + ' · ' + combos + ' 种组合（' + why + '）' +
        (cur ? (' · ' + cur + (inRange ? ' 开池' : ' 不入开池范围')) : '');
    }
    buildTabs();
    buildGrid();
    return wrap;
  }

  /* ---------------- calculators ---------------- */
  function makePotOddsWidget() {
    var w = el('<div class="widget">' +
      '<div class="w-head"><div class="w-title">底池赔率计算器</div></div>' +
      '<div class="w-sub">改底池 P、下注 B，或换一手牌：下面每个数字都写出当下的算式。</div>' +
      '<div class="field"><label>底池 P（对手下注前）</label><input type="number" inputmode="decimal" min="0" step="1" value="100" data-p></div>' +
      '<div class="field"><label>对手下注 B</label><input type="number" inputmode="decimal" min="0" step="1" value="50" data-b></div>' +
      '<div class="chips" data-chips></div>' +
      '<div class="w-lab">你的权益 eq 从哪来？（默认：同花听牌 9 outs）</div>' +
      '<div class="chips" data-eqchips></div>' +
      '<div class="field" data-eqfield><label>手动权益</label><input type="range" min="0" max="100" step="1" value="35" data-eq><b data-eqv style="width:52px;text-align:right">35%</b></div>' +
      '<div class="w-deriv" data-eqnote>—</div>' +
      '<div class="out-grid one">' +
      '<div class="out"><small>必需权益 eq*</small><b data-eqs>—</b><span class="out-f" data-eqs-f>—</span></div>' +
      '<div class="out"><small>跟注后最终底池</small><b data-be style="font-size:18px">—</b><span class="out-f" data-be-f>—</span></div>' +
      '<div class="out"><small>跟注 EV（弃牌 = 0）</small><b data-ev>—</b><span class="out-f" data-ev-f>—</span></div>' +
      '<div class="out"><small>底池赔率比值 B : (P + B)</small><b data-odds style="font-size:18px">—</b><span class="out-f" data-odds-f>—</span></div>' +
      '<div class="out verdict" data-v>—</div>' +
      '</div></div>');
    var P = $('[data-p]', w), B = $('[data-b]', w);
    sizeChips($('[data-chips]', w), P, B);
    var picker = mountEqPicker(w, update);
    function update() {
      var p = Math.max(0, parseFloat(P.value) || 0), b = Math.max(0, parseFloat(B.value) || 0);
      var e = picker.eq();
      var eqs = b / (p + 2 * b), ev = e * (p + 2 * b) - b;
      $('[data-eqs]', w).textContent = b > 0 ? pct(eqs) : '—';
      $('[data-eqs-f]', w).textContent = b > 0
        ? ('= B ÷ (P + 2B) = ' + wfmt(b) + ' ÷ (' + wfmt(p) + ' + 2×' + wfmt(b) + ') = ' + wfmt(b) + ' ÷ ' + wfmt(p + 2 * b) + ' = ' + pct(eqs))
        : '先输入对手下注 B';
      $('[data-be]', w).textContent = (p > 0 || b > 0) ? wfmt(p + 2 * b) : '—';
      $('[data-be-f]', w).textContent = '= P + 2B = ' + wfmt(p) + ' + 2×' + wfmt(b) + ' = ' + wfmt(p + 2 * b) + '（底池 P + 对手下注 B + 你跟注 B）';
      $('[data-ev]', w).textContent = b > 0 ? ((ev >= 0 ? '+' : '') + num(ev, 1)) : '—';
      $('[data-ev-f]', w).textContent = b > 0
        ? ('= eq × (P + 2B) − B = ' + wpc(e) + ' × ' + wfmt(p + 2 * b) + ' − ' + wfmt(b) + ' = ' + num(e * (p + 2 * b), 1) + ' − ' + wfmt(b) + ' = ' + (ev >= 0 ? '+' : '') + num(ev, 1))
        : '—';
      $('[data-odds]', w).textContent = b > 0 ? ('1 : ' + num((p + b) / b, 2)) : '—';
      $('[data-odds-f]', w).textContent = b > 0 ? ('= B : (P + B) = ' + wfmt(b) + ' : ' + wfmt(p + b) + '（用 B 去赢 P + B）') : '—';
      var v = $('[data-v]', w);
      var diff = Math.abs(e - eqs) * 100;
      if (b <= 0) { v.className = 'out verdict'; v.textContent = '输入下注额'; }
      else if (e > eqs + 0.001) { v.className = 'out verdict call'; v.textContent = '权益 ' + pct(e) + ' > 门槛 ' + pct(eqs) + '（高 ' + num(diff, 1) + ' 个百分点）→ 跟注（+EV）'; }
      else if (e < eqs - 0.001) { v.className = 'out verdict fold'; v.textContent = '权益 ' + pct(e) + ' < 门槛 ' + pct(eqs) + '（差 ' + num(diff, 1) + ' 个百分点）→ 弃牌（-EV）'; }
      else { v.className = 'out verdict call'; v.textContent = '权益 = 门槛 → 刚好盈亏平衡，可混合'; }
    }
    [P, B].forEach(function (x) { x.addEventListener('input', update); });
    update();
    return w;
  }

  function makeEvWidget() {
    var w = el('<div class="widget">' +
      '<div class="w-head"><div class="w-title">EV 计算器（跟注 vs 弃牌）</div></div>' +
      '<div class="w-sub">弃牌的 EV 规定为 0。跟注 EV 为正才值得跟；下面把“赢的部分”和“输的部分”分开算。</div>' +
      '<div class="field"><label>底池 P（对手下注前）</label><input type="number" inputmode="decimal" min="0" value="100" data-p></div>' +
      '<div class="field"><label>对手下注 B</label><input type="number" inputmode="decimal" min="0" value="50" data-b></div>' +
      '<div class="w-lab">你的权益 eq 从哪来？（默认：同花听牌 9 outs）</div>' +
      '<div class="chips" data-eqchips></div>' +
      '<div class="field" data-eqfield><label>手动权益</label><input type="range" min="0" max="100" step="1" value="35" data-eq><b data-eqv style="width:52px;text-align:right">35%</b></div>' +
      '<div class="w-deriv" data-eqnote>—</div>' +
      '<div class="out-grid one">' +
      '<div class="out"><small>跟注 EV（弃牌 = 0）</small><b data-ev>—</b></div>' +
      '<div class="out"><small>盈亏平衡权益 eq*</small><b data-eqs>—</b><span class="out-f" data-eqs-f>—</span></div>' +
      '<div class="out"><small>逐步算式</small><span class="out-f" data-f style="font-size:12.5px;color:var(--text)">—</span></div>' +
      '<div class="out verdict" data-v>—</div>' +
      '</div></div>');
    var P = $('[data-p]', w), B = $('[data-b]', w);
    var picker = mountEqPicker(w, update);
    function update() {
      var p = Math.max(0, parseFloat(P.value) || 0), b = Math.max(0, parseFloat(B.value) || 0);
      var e = picker.eq();
      var win = e * (p + b), lose = (1 - e) * b, ev = win - lose;
      var eqs = b > 0 ? b / (p + 2 * b) : 0;
      var sg = function (x) { return (x >= 0 ? '+' : '') + num(x, 1); };
      $('[data-ev]', w).textContent = sg(ev);
      $('[data-eqs]', w).textContent = b > 0 ? pct(eqs) : '—';
      $('[data-eqs-f]', w).textContent = b > 0
        ? ('= B ÷ (P + 2B) = ' + wfmt(b) + ' ÷ (' + wfmt(p) + ' + 2×' + wfmt(b) + ') = ' + wfmt(b) + ' ÷ ' + wfmt(p + 2 * b) + ' = ' + pct(eqs))
        : '—';
      $('[data-f]', w).innerHTML =
        '① 赢的部分 = eq × (P + B) = ' + wpc(e) + ' × (' + wfmt(p) + ' + ' + wfmt(b) + ') = ' + num(win, 1) + '<br>' +
        '② 输的部分 = (1 − eq) × B = ' + wpc(1 - e) + ' × ' + wfmt(b) + ' = ' + num(lose, 1) + '<br>' +
        '③ 跟注 EV = ① − ② = ' + num(win, 1) + ' − ' + num(lose, 1) + ' = ' + sg(ev) + '<br>' +
        '④ 对照：弃牌 EV = 0；门槛 eq* = ' + pct(eqs) + '，你的权益 ' + pct(e) +
        (e > eqs ? ' 高于门槛 → 正 EV' : (e < eqs ? ' 低于门槛 → 负 EV' : ' 等于门槛 → EV = 0'));
      var v = $('[data-v]', w);
      v.className = 'out verdict ' + (ev > 0.001 ? 'call' : (ev < -0.001 ? 'fold' : ''));
      v.textContent = ev > 0.001 ? 'EV ' + sg(ev) + ' > 0 → 跟注比弃牌好 ' + num(ev, 1) + ' 筹码' : (ev < -0.001 ? 'EV ' + sg(ev) + ' < 0 → 弃牌比跟注好 ' + num(-ev, 1) + ' 筹码' : 'EV = 0 → 跟注与弃牌一样');
    }
    [P, B].forEach(function (x) { x.addEventListener('input', update); });
    update();
    return w;
  }

  function makeOutsWidget() {
    var w = el('<div class="widget">' +
      '<div class="w-head"><div class="w-title">outs → 权益（2-4 法则）</div></div>' +
      '<div class="w-sub">拖动 outs，看估算与精确值各自怎么算出来。</div>' +
      '<div class="field"><label>outs 数量</label><input type="range" min="1" max="21" step="1" value="9" data-o><b data-ov style="width:44px;text-align:right">9</b></div>' +
      '<div class="chips" data-chips><button class="chip on" data-two="1">两张牌未发（翻牌圈）</button><button class="chip" data-two="0">一张牌未发（转牌圈）</button></div>' +
      '<div class="out-grid one">' +
      '<div class="out"><small>2-4 法则估算</small><b data-est>—</b><span class="out-f" data-est-f>—</span></div>' +
      '<div class="out"><small>精确概率</small><b data-ex>—</b><span class="out-f" data-ex-f>—</span></div>' +
      '<div class="out"><small>底池 100 时，对手下注多少以内值得跟</small><b data-max>—</b><span class="out-f" data-max-f>—</span></div>' +
      '</div>' +
      '<div class="w-deriv" data-note>—</div></div>');
    var oSlider = $('[data-o]', w), oVal = $('[data-ov]', w), two = true;
    function update() {
      var o = parseInt(oSlider.value, 10) || 0; oVal.textContent = o;
      var exact = two ? eqTwoCards(o) : eqOneCard(o);
      var est = two ? Math.min(100, o * 4) : Math.min(100, o * 2);
      $('[data-est]', w).textContent = est + '%';
      $('[data-est-f]', w).textContent = two ? ('= outs × 4 = ' + o + ' × 4 = ' + est + '%') : ('= outs × 2 = ' + o + ' × 2 = ' + est + '%');
      $('[data-ex]', w).textContent = pct(exact);
      $('[data-ex-f]', w).textContent = two
        ? ('= 1 − (47−' + o + ')/47 × (46−' + o + ')/46 = 1 − ' + num((47 - o) / 47, 4) + ' × ' + num((46 - o) / 46, 4) + ' = ' + pct(exact))
        : ('= outs ÷ 46 = ' + o + ' ÷ 46 = ' + pct(exact));
      var maxB = exact < 0.5 ? (exact * 100 / (1 - 2 * exact)) : null;
      $('[data-max]', w).textContent = maxB === null ? '任意' : ('约 ' + num(maxB, 0));
      $('[data-max-f]', w).textContent = maxB === null
        ? ('B ÷ (100 + 2B) 永远小于 50%，而你的权益 ' + pct(exact) + ' ≥ 50% → 对手下多少都能跟')
        : ('令 B ÷ (100 + 2B) = ' + pct(exact) + ' → B = 100 × ' + num(exact, 3) + ' ÷ (1 − 2×' + num(exact, 3) + ') ≈ ' + num(maxB, 0));
      $('[data-note]', w).textContent = '为什么是 47 和 46：翻牌后未知牌 = 52 − 2（手牌）− 3（公共牌）= 47 张；转牌发出后剩 46 张。' +
        '2-4 法则是线性近似：每张未发牌约 2%；outs 越多，×4 高估越多（精确式里有二阶项）。';
      $$('[data-chips] .chip', w).forEach(function (c) { c.classList.toggle('on', (c.getAttribute('data-two') === '1') === two); });
    }
    oSlider.addEventListener('input', update);
    $$('[data-chips] .chip', w).forEach(function (c) {
      c.addEventListener('click', function () { two = c.getAttribute('data-two') === '1'; update(); });
    });
    update();
    return w;
  }

  function makeMdfWidget() {
    var w = el('<div class="widget">' +
      '<div class="w-head"><div class="w-title">MDF / Alpha 计算器</div></div>' +
      '<div class="w-sub">四个数来自同一次下注（底池 P、下注 B）。每个结果下面都写着代入过程。</div>' +
      '<div class="field"><label>底池 P</label><input type="number" inputmode="decimal" min="0" value="100" data-p></div>' +
      '<div class="field"><label>对手下注 B</label><input type="number" inputmode="decimal" min="0" value="50" data-b></div>' +
      '<div class="chips" data-chips></div>' +
      '<div class="out-grid one">' +
      '<div class="out"><small>Alpha（对手诈唬的盈亏平衡弃牌率）</small><b data-a>—</b><span class="out-f" data-a-f>—</span></div>' +
      '<div class="out"><small>MDF（你至少要继续的份额）</small><b data-m>—</b><span class="out-f" data-m-f>—</span></div>' +
      '<div class="out"><small>你的跟注门槛 eq*</small><b data-e>—</b><span class="out-f" data-e-f>—</span></div>' +
      '<div class="out"><small>均衡 诈唬 : 价值</small><b data-r style="font-size:18px">—</b><span class="out-f" data-r-f>—</span></div>' +
      '</div></div>');
    var P = $('[data-p]', w), B = $('[data-b]', w);
    sizeChips($('[data-chips]', w), P, B);
    function blank() {
      ['a', 'm', 'e', 'r'].forEach(function (k) { $('[data-' + k + ']', w).textContent = '—'; $('[data-' + k + '-f]', w).textContent = '先输入下注 B'; });
    }
    function update() {
      var p = Math.max(0, parseFloat(P.value) || 0), b = Math.max(0, parseFloat(B.value) || 0);
      if (b <= 0) { blank(); return; }
      var alpha = b / (p + b), mdf = p / (p + b), eqs = b / (p + 2 * b);
      $('[data-a]', w).textContent = pct(alpha);
      $('[data-a-f]', w).textContent = '= B ÷ (P + B) = ' + wfmt(b) + ' ÷ (' + wfmt(p) + ' + ' + wfmt(b) + ') = ' + wfmt(b) + ' ÷ ' + wfmt(p + b) + ' = ' + pct(alpha);
      $('[data-m]', w).textContent = pct(mdf);
      $('[data-m-f]', w).textContent = '= 1 − alpha = P ÷ (P + B) = ' + wfmt(p) + ' ÷ ' + wfmt(p + b) + ' = ' + pct(mdf);
      $('[data-e]', w).textContent = pct(eqs);
      $('[data-e-f]', w).textContent = '= B ÷ (P + 2B) = ' + wfmt(b) + ' ÷ (' + wfmt(p) + ' + 2×' + wfmt(b) + ') = ' + wfmt(b) + ' ÷ ' + wfmt(p + 2 * b) + ' = ' + pct(eqs);
      var ratio = 1 / alpha;
      $('[data-r]', w).textContent = '1 : ' + num(ratio, 2);
      $('[data-r-f]', w).textContent = '诈唬 : 价值 = alpha : 1 → 1 : ' + num(ratio, 2) + '；诈唬占下注范围 = 1 ÷ (1 + ' + num(ratio, 2) + ') = ' + pct(1 / (1 + ratio)) + '（正好等于 eq*）';
    }
    [P, B].forEach(function (x) { x.addEventListener('input', update); });
    update();
    return w;
  }

  function makeSprWidget() {
    var w = el('<div class="widget">' +
      '<div class="w-head"><div class="w-title">SPR 计算器</div></div>' +
      '<div class="w-sub">SPR = 有效筹码 ÷ 当前底池。改数字看它怎么算、落在哪个档位。</div>' +
      '<div class="field"><label>有效筹码（筹码）</label><input type="number" inputmode="decimal" min="0" value="200" data-s></div>' +
      '<div class="field"><label>底池（筹码）</label><input type="number" inputmode="decimal" min="0" value="12" data-p></div>' +
      '<div class="out-grid one">' +
      '<div class="out"><small>SPR</small><b data-r>—</b><span class="out-f" data-r-f>—</span></div>' +
      '<div class="out"><small>落在哪个档位</small><b style="font-size:18px" data-lv>—</b><span class="out-f" data-note>—</span></div>' +
      '</div>' +
      '<div class="w-deriv">档位怎么来的：SPR < 3 低（底池相对筹码很大，差不多一条街就打光 → 顶对就够）；3~10 中（约两条街打光 → 两对 / 强牌 + 听牌）；10~20 高（两三条街 → 小对子、同花连张有空间）；> 20 极深（坚果与隐含赔率主导）。</div>' +
      '</div>');
    var S = $('[data-s]', w), P = $('[data-p]', w);
    function update() {
      var s = Math.max(0, parseFloat(S.value) || 0), p = Math.max(0.1, parseFloat(P.value) || 0.1);
      var spr = s / p;
      $('[data-r]', w).textContent = num(spr, 1);
      $('[data-r-f]', w).textContent = '= 有效筹码 ÷ 底池 = ' + wfmt(s) + ' ÷ ' + wfmt(p) + ' = ' + num(spr, 1);
      var lv, note;
      if (spr < 3) { lv = '低 SPR（< 3）'; note = '底池 ' + wfmt(p) + '、身后 ' + wfmt(s) + ' = ' + num(spr, 1) + ' 个底池：一次接近底池的下注就能打光 → 顶对顶踢就值得打全下。'; }
      else if (spr <= 10) { lv = '中 SPR（3~10）'; note = '底池 ' + wfmt(p) + '、身后 ' + wfmt(s) + ' = ' + num(spr, 1) + ' 个底池：大约两条街打光 → 顶对只能打一条街，打全下需要两对以上或强牌 + 好听牌。'; }
      else if (spr <= 20) { lv = '高 SPR（10~20）'; note = '底池 ' + wfmt(p) + '、身后 ' + wfmt(s) + ' = ' + num(spr, 1) + ' 个底池：要两三条街才能打光 → 小对子、同花连张有便宜看牌的空间；只拿一对打光太贵。'; }
      else { lv = '极深 SPR（> 20）'; note = '底池 ' + wfmt(p) + '、身后 ' + wfmt(s) + ' = ' + num(spr, 1) + ' 个底池：极深 → 坚果与隐含赔率主导，位置价值最高。'; }
      $('[data-lv]', w).textContent = lv;
      $('[data-note]', w).textContent = note;
    }
    [S, P].forEach(function (x) { x.addEventListener('input', update); });
    update();
    return w;
  }

  function mountWidget(cfg) {
    if (!cfg) return null;
    if (cfg.type === 'range') return makeRangeWidget(cfg);
    if (cfg.type === 'potodds') return makePotOddsWidget();
    if (cfg.type === 'ev') return makeEvWidget();
    if (cfg.type === 'outs') return makeOutsWidget();
    if (cfg.type === 'mdf') return makeMdfWidget();
    if (cfg.type === 'spr') return makeSprWidget();
    return null;
  }

  /* ---------------- 模拟牌局 ---------------- */
  var SUITS = { s: '♠', h: '♥', d: '♦', c: '♣' };
  function cardHtml(code) {
    var r = code.charAt(0), s = code.charAt(1), red = (s === 'h' || s === 'd');
    return '<span class="pcard' + (red ? ' red' : '') + '">' + r + '<i>' + (SUITS[s] || s) + '</i></span>';
  }
  function cardsHtml(str) {
    return String(str || '').split(/\s+/).filter(Boolean).map(cardHtml).join('');
  }
  function simDone(lid) { return state.sims && state.sims[lid]; }
  function simStats() {
    var done = 0, total = 0;
    for (var k in LESSONS) {
      if ((window.PA_SIMS || {})[k]) { total++; if (state.sims && state.sims[k]) done++; }
    }
    return { done: done, total: total };
  }

  function mountSim(lesson) {
    var sim = (window.PA_SIMS || {})[lesson.id];
    if (!sim) return null;
    var wrap = el('<div class="sim">' +
      '<div class="sim-head"><div class="sim-kicker">实战 · 模拟牌局</div>' +
      '<div class="sim-title">' + esc(sim.title) + '</div>' +
      '<div class="sim-intro">' + esc(sim.intro) + '</div></div>' +
      '<div data-sim-body></div></div>');
    var body = $('[data-sim-body]', wrap);
    var total = sim.steps.length;
    var idx = 0, best = 0;

    function renderStep() {
      var st = sim.steps[idx];
      var html = '<div class="sim-step">' +
        '<div class="sim-meta"><span class="sim-street">' + esc(st.street) + '</span><span>第 ' + (idx + 1) + ' / ' + total + ' 步</span></div>' +
        '<div class="sim-table">' +
        '<div class="sim-row"><span class="sim-label">你的牌</span><span class="sim-cards">' + cardsHtml(st.hero || sim.hero) + '</span></div>' +
        (st.board ? '<div class="sim-row"><span class="sim-label">公共牌</span><span class="sim-cards">' + cardsHtml(st.board) + '</span></div>' : '') +
        (st.pot ? '<div class="sim-pot">底池 <b>' + esc(String(st.pot)) + ' 筹码</b></div>' : '') +
        '</div>' +
        '<div class="sim-opp">' + esc(st.opp) + '</div>' +
        '<div class="sim-opts"></div>' +
        '<div class="sim-fb"></div>' +
        '</div>';
      body.innerHTML = html;
      var optsBox = $('.sim-opts', body), fb = $('.sim-fb', body), locked = false;
      st.opts.forEach(function (o, i) {
        var b = el('<button class="sim-opt" data-i="' + i + '">' + esc(o.t) + '</button>');
        b.addEventListener('click', function () {
          if (locked) return;
          locked = true;
          var ok = o.ok === 3 ? 2 : o.ok; // 兼容
          if (ok === 2) best++;
          $$('.sim-opt', optsBox).forEach(function (x, j) {
            var oo = st.opts[j];
            if (j === i) x.classList.add(oo.ok === 2 ? 'best' : (oo.ok === 1 ? 'warn' : 'bad'));
            else if (oo.ok === 2) x.classList.add('reveal');
            else x.classList.add('dimmed');
            x.disabled = true;
          });
          var cls = o.ok === 2 ? 'good' : (o.ok === 1 ? 'mid' : 'bad');
          var label = o.ok === 2 ? '✓ 最佳选择' : (o.ok === 1 ? '△ 可以，但不是最佳' : '✗ 这一步不对');
          var isLast = idx === total - 1;
          fb.innerHTML = '<div class="sim-verdict ' + cls + '"><div class="sim-vt">' + label + '</div>' +
            '<div class="sim-why">' + md(o.why) + '</div>' +
            '<button class="btn primary sm" data-sim-next>' + (isLast ? '看结算 →' : '下一步 →') + '</button></div>';
          var nb = $('[data-sim-next]', fb);
          if (nb) nb.addEventListener('click', function () {
            if (isLast) showSummary(); else { idx++; renderStep(); }
          });
          if (isLast) {
            // 记录完成成绩（取历史最好）
            var prev = (state.sims && state.sims[lesson.id]) || null;
            var rec = { best: Math.max(best, prev ? prev.best : 0), total: total, at: Date.now() };
            state.sims = state.sims || {};
            state.sims[lesson.id] = rec;
            save();
          }
        });
        optsBox.appendChild(b);
      });
    }

    function showSummary() {
      var html = '<div class="sim-summary">' +
        '<div class="sim-sum-k">模拟牌局完成</div>' +
        '<div class="sim-sum-n">' + best + ' <span>/ ' + total + ' 步最佳</span></div>' +
        '<div class="sim-sum-t">' + (best === total ? '完美！每一步都选对了。' : '回顾上面每一步的“为什么”，有错就再打一遍。') + '</div>' +
        '<div class="sim-sum-outro">' + esc(sim.outro || '') + '</div>' +
        '<div class="sim-sum-act"><button class="btn sm" data-sim-retry>再打一遍</button></div>' +
        '</div>';
      body.innerHTML = html;
      var rb = $('[data-sim-retry]', body);
      if (rb) rb.addEventListener('click', function () { idx = 0; best = 0; renderStep(); });
    }
    renderStep();
    return wrap;
  }

  /* ---------------- views ---------------- */
  var appEl = null;

  function topbar(title, back) {
    return '<header class="topbar">' +
      (back ? '<button class="icon-btn" data-back><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg></button>' : '<span class="spacer"></span>') +
      '<div class="t-title">' + esc(title) + '</div><span class="spacer"></span></header>';
  }
  function tabbar(active) {
    function t(id, label, svg) {
      return '<button data-tab="' + id + '" class="' + (active === id ? 'on' : '') + '">' + svg + '<span>' + label + '</span></button>';
    }
    return '<nav class="tabbar">' +
      t('home', '学习', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>') +
      t('wrong', '错题', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>') +
      t('profile', '我的', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>') +
      '</nav>';
  }
  function ringHtml(done, total) {
    var r = 28, c = 2 * Math.PI * r, off = c * (1 - (total ? done / total : 0));
    return '<div class="ring"><svg viewBox="0 0 68 68"><circle class="bgc" cx="34" cy="34" r="' + r + '"/><circle class="fgc" cx="34" cy="34" r="' + r + '" stroke-dasharray="' + c.toFixed(1) + '" stroke-dashoffset="' + off.toFixed(1) + '"/></svg><div class="num">' + Math.round(total ? done / total * 100 : 0) + '%</div></div>';
  }

  /* ---- home ---- */
  function viewHome() {
    var done = doneCount();
    var last = state.last && LESSONS[state.last.lesson] ? state.last.lesson : null;
    if (!last) {
      outer: for (var i = 0; i < MODULES.length; i++) {
        for (var j = 0; j < MODULES[i].lessons.length; j++) {
          if (!isDone(MODULES[i].lessons[j].id)) { last = MODULES[i].lessons[j].id; break outer; }
        }
      }
    }
    var lastInfo = last ? LESSONS[last] : null;
    var html = topbar('扑克学院', false) +
      '<div class="wrap">' +
      '<div class="hero"><div class="kicker">' + TOTAL_LESSONS + ' 课 · ' + simStats().total + ' 场模拟牌局 · 每天 10 分钟</div><h1>把扑克打明白</h1><p>从底池赔率到 GTO，一节一节来。文中的数字点一下就能看计算过程。</p></div>' +
      '<button class="continue" data-go="lesson" data-id="' + (last || '') + '">' +
      ringHtml(done, TOTAL_LESSONS) +
      '<div class="txt"><div class="eyebrow">' + (done ? '继续学习' : '从第 1 课开始') + '</div>' +
      '<div class="name">' + (lastInfo ? esc(lastInfo.lesson.title) : '已完成全部课程') + '</div>' +
      '<div class="meta">' + (lastInfo ? esc(lastInfo.module.title) + ' · 约 ' + lastInfo.lesson.mins + ' 分钟' : '去错题本复习') + '</div></div>' +
      '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
      '</button>' +
      '<div class="section-title"><h2>课程模块</h2><span>' + done + ' / ' + TOTAL_LESSONS + ' 课</span></div>';
    MODULES.forEach(function (m) {
      var md2 = m.lessons.filter(function (l) { return isDone(l.id); }).length;
      html += '<button class="module-row" data-go="module" data-id="' + m.id + '">' +
        '<span class="module-badge">' + m.n + '</span>' +
        '<span class="info"><b>' + esc(m.title) + '</b><small>' + esc(m.sub) + '</small>' +
        '<span class="bar"><i style="width:' + (md2 / m.lessons.length * 100) + '%"></i></span></span>' +
        '<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>' +
        '</button>';
    });
    html += '</div>' + tabbar('home');
    appEl.innerHTML = html;
    bindNav();
  }

  /* ---- module ---- */
  function viewModule(mid) {
    var m = MODULES.filter(function (x) { return x.id === mid; })[0];
    if (!m) { location.hash = '#/'; return; }
    var html = topbar('模块 ' + m.n, true) +
      '<div class="wrap"><div class="hero"><div class="kicker">模块 ' + m.n + '</div><h1>' + esc(m.title) + '</h1><p>' + esc(m.sub) + '</p></div>' +
      '<div class="section-title"><h2>课程</h2><span>' + m.lessons.filter(function (l) { return isDone(l.id); }).length + ' / ' + m.lessons.length + '</span></div>';
    m.lessons.forEach(function (l, i) {
      html += '<button class="lesson-row ' + (isDone(l.id) ? 'done' : '') + '" data-go="lesson" data-id="' + l.id + '">' +
        '<span class="dot">' + (isDone(l.id) ? '✓' : (i + 1)) + '</span>' +
        '<span class="t">' + esc(l.title) + '</span><span class="m">' + l.mins + ' 分钟</span></button>';
    });
    html += '</div>' + tabbar('home');
    appEl.innerHTML = html;
    bindNav();
  }

  /* ---- lesson ---- */
  var lessonTimer = null;
  function viewLesson(lid) {
    var info = LESSONS[lid];
    if (!info) { location.hash = '#/'; return; }
    var l = info.lesson, m = info.module;
    state.last = { lesson: lid, at: Date.now() }; save();
    var flat = [];
    MODULES.forEach(function (mm) { mm.lessons.forEach(function (ll) { flat.push(ll.id); }); });
    var idx = flat.indexOf(lid), prev = idx > 0 ? flat[idx - 1] : null, next = idx < flat.length - 1 ? flat[idx + 1] : null;

    var html = topbar('第 ' + (idx + 1) + ' / ' + TOTAL_LESSONS + ' 课', true) +
      '<div class="wrap">' +
      '<div class="lesson-head"><div class="kicker">模块 ' + m.n + ' · ' + esc(m.title) + '</div><h1>' + esc(l.title) + '</h1>' +
      '<div class="meta">约 ' + l.mins + ' 分钟 · ' + (isDone(lid) ? '已学完' : '未完成') + '</div></div>' +
      '<div class="content">' + renderContent(l.content) + '</div>' +
      '<div data-widget></div>' +
      '<div class="quiz-block"><div class="qh">小练习 · ' + l.quiz.length + ' 题</div><div data-quiz></div></div>' +
      '<div data-sim></div>' +
      '<div class="lesson-nav">' +
      (prev ? '<button class="btn" data-go="lesson" data-id="' + prev + '">上一课</button>' : '') +
      '<button class="btn primary" data-next>' + (next ? '完成并学下一课' : '完成本课') + '</button>' +
      '</div></div>' + tabbar('home');
    appEl.innerHTML = html;
    bindNav();
    window.scrollTo(0, 0);

    var wEl = $('[data-widget]', appEl);
    if (wEl && l.widget) { var w = mountWidget(l.widget); if (w) wEl.appendChild(w); }

    var quizBox = $('[data-quiz]', appEl);
    var answered = 0;
    l.quiz.forEach(function (q, i) {
      var qid = lid + ':' + i;
      var card = quizCard(qid, ALLQ[qid], {
        onAnswer: function (id, correct) {
          answered++;
          recordAnswer(id, correct);
          if (answered >= l.quiz.length) {
            if (!isDone(lid)) { markDone(lid); toast('本课完成 ✓'); }
            var meta = $('.lesson-head .meta', appEl);
            if (meta) meta.textContent = '约 ' + l.mins + ' 分钟 · 已学完';
          }
        }
      });
      quizBox.appendChild(card);
    });
    var simEl = $('[data-sim]', appEl);
    if (simEl) { var simW = mountSim(l); if (simW) simEl.appendChild(simW); }

    var nextBtn = $('[data-next]', appEl);
    if (nextBtn) nextBtn.addEventListener('click', function () {
      markDone(lid);
      if (next) location.hash = '#/l/' + next; else location.hash = '#/';
    });

    if (lessonTimer) clearInterval(lessonTimer);
    lessonTimer = setInterval(function () {
      if (document.visibilityState !== 'visible') return;
      var k = dayKey();
      state.days[k] = (state.days[k] || 0) + 15;
      save();
    }, 15000);
  }

  /* ---- wrong book ---- */
  function viewWrong() {
    var list = wrongEntries();
    var dueNow = list.filter(function (x) { return (x.r.due || 0) <= Date.now(); });
    var html = topbar('错题本', false) + '<div class="wrap"><div class="hero"><div class="kicker">间隔重复</div><h1>错题本</h1><p>答错的题会在这里排队：答对 2 次后移出。</p></div>';
    if (!list.length) {
      html += '<div class="empty"><b>暂时没有错题</b>做题时答错的题会自动进来。</div>';
    } else {
      html += '<div class="stat-grid" style="margin-bottom:14px"><div class="stat"><small>待复习</small><b>' + dueNow.length + '</b><span>题</span></div><div class="stat"><small>排队中</small><b>' + list.length + '</b><span>题</span></div></div>';
      if (dueNow.length) html += '<button class="btn primary block" data-review style="margin-bottom:14px">开始复习（' + dueNow.length + ' 题）</button>';
      else html += '<div class="note" style="margin-bottom:14px">今天的到期题都复习完了，明天再来。</div>';
      list.forEach(function (x) {
        var li = LESSONS[x.info.lessonId];
        html += '<div class="card tight" style="margin-top:10px"><div class="muted" style="font-size:12px">' + esc(li.module.title) + ' · ' + esc(li.lesson.title) + (x.r.stage >= 2 ? ' · 已答对 1 次' : '') + '</div><div style="font-weight:600;margin-top:4px">' + esc(x.info.q.q) + '</div></div>';
      });
    }
    html += '</div>' + tabbar('wrong');
    appEl.innerHTML = html;
    bindNav();
    var rb = $('[data-review]', appEl);
    if (rb) rb.addEventListener('click', function () { location.hash = '#/review'; });
  }

  function viewReview() {
    var list = wrongEntries().filter(function (x) { return (x.r.due || 0) <= Date.now(); });
    if (!list.length) { location.hash = '#/wrong'; return; }
    var html = topbar('复习', true) + '<div class="wrap"><div class="hero"><div class="kicker">错题复习</div><h1>逐题过一遍</h1><p>答对会推后 3 天；答错则明天再出现。</p></div><div data-quiz></div>' +
      '<div class="lesson-nav"><button class="btn primary block" data-done-review>完成了</button></div></div>' + tabbar('wrong');
    appEl.innerHTML = html;
    bindNav();
    var box = $('[data-quiz]', appEl);
    list.forEach(function (x) {
      var card = quizCard(x.qid, x.info, {
        badge: x.info.lessonId ? LESSONS[x.info.lessonId].lesson.title : '',
        onAnswer: function (id, correct) { recordAnswer(id, correct); }
      });
      box.appendChild(card);
    });
    var db = $('[data-done-review]', appEl);
    if (db) db.addEventListener('click', function () { toast('已保存复习结果'); location.hash = '#/wrong'; });
    window.scrollTo(0, 0);
  }

  /* ---- profile ---- */
  function viewProfile() {
    var st = quizStats();
    var html = topbar('我的', false) + '<div class="wrap"><div class="hero"><div class="kicker">学习记录</div><h1>我的进度</h1></div>' +
      '<div class="stat-grid">' +
      '<div class="stat"><small>已学课程</small><b>' + doneCount() + '<span>/ ' + TOTAL_LESSONS + '</span></b></div>' +
      '<div class="stat"><small>正确率</small><b>' + (st.acc === null ? '—' : Math.round(st.acc * 100) + '<span>%</span>') + '</b></div>' +
      '<div class="stat"><small>连续学习</small><b>' + streakDays() + '<span>天</span></b></div>' +
      '<div class="stat"><small>今日学习</small><b>' + todayMinutes() + '<span>分钟</span></b></div>' +
      '<div class="stat"><small>模拟牌局</small><b>' + simStats().done + '<span>/ ' + simStats().total + ' 局</span></b></div>' +
      '</div>' +
      '<div class="section-title"><h2>数据</h2></div>' +
      '<button class="row-btn" data-export>导出学习记录 <span class="sub">JSON 备份</span></button>' +
      '<button class="row-btn" data-import>导入学习记录 <span class="sub">恢复备份</span></button>' +
      '<input type="file" accept="application/json,.json" data-file style="display:none">' +
      '<button class="row-btn" data-reset style="color:var(--red)">清空全部记录 <span class="sub">不可撤销</span></button>' +
      '<div class="section-title"><h2>说明</h2></div>' +
      '<div class="card"><p class="muted" style="margin:0">记录保存在这台手机的浏览器里（localStorage）。<br>· 不要用无痕模式<br>· 清除浏览器数据或换手机前，请先导出备份<br>· 换手机后在新设备打开同一网址，导入备份即可<br>· 课程内容为教学整理，参考公开资料改写，非逐字转载；网格为简化示意范围</p></div>' +
      '</div>' + tabbar('profile');
    appEl.innerHTML = html;
    bindNav();
    $('[data-export]', appEl).addEventListener('click', function () {
      var blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'poker-progress-' + dayKey() + '.json';
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
      toast('已导出，文件在手机「下载」里');
    });
    $('[data-import]', appEl).addEventListener('click', function () { $('[data-file]', appEl).click(); });
    $('[data-file]', appEl).addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0]; if (!f) return;
      var rd = new FileReader();
      rd.onload = function () {
        try {
          var d = JSON.parse(rd.result);
          if (!d || typeof d !== 'object' || !d.lessons) throw new Error('bad');
          state = d; state.quiz = state.quiz || {}; state.days = state.days || {}; state.lessons = state.lessons || {}; state.sims = state.sims || {};
          saveNow(); toast('已导入，进度已恢复'); render();
        } catch (err) { toast('文件不对，导入失败'); }
      };
      rd.readAsText(f);
    });
    $('[data-reset]', appEl).addEventListener('click', function () {
      if (confirm('确定清空全部学习记录？此操作不可恢复。建议先导出备份。')) {
        state = defaultState(); saveNow(); toast('已清空'); location.hash = '#/'; render();
      }
    });
  }

  /* ---------------- navigation binding ---------------- */
  function bindNav() {
    $$('[data-back]', appEl).forEach(function (b) {
      b.addEventListener('click', function () {
        if (history.length > 1) history.back(); else location.hash = '#/';
      });
    });
    $$('[data-tab]', appEl).forEach(function (b) {
      b.addEventListener('click', function () {
        var t = b.getAttribute('data-tab');
        location.hash = t === 'home' ? '#/' : '#/' + t;
      });
    });
    $$('[data-go]', appEl).forEach(function (b) {
      b.addEventListener('click', function () {
        var g = b.getAttribute('data-go'), id = b.getAttribute('data-id');
        if (!id) return;
        if (g === 'module') location.hash = '#/m/' + id;
        else if (g === 'lesson') location.hash = '#/l/' + id;
      });
    });
  }

  /* ---------------- router ---------------- */
  function render() {
    var hash = location.hash || '#/';
    var m;
    if ((m = hash.match(/^#\/m\/(.+)$/))) return viewModule(m[1]);
    if ((m = hash.match(/^#\/l\/(.+)$/))) return viewLesson(m[1]);
    if (hash === '#/wrong') return viewWrong();
    if (hash === '#/review') return viewReview();
    if (hash === '#/profile') return viewProfile();
    return viewHome();
  }

  function init() {
    appEl = $('#app');
    bindCalcSheets();
    render();
    window.addEventListener('hashchange', function () {
      if (lessonTimer) { clearInterval(lessonTimer); lessonTimer = null; }
      render();
      window.scrollTo(0, 0);
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') saveNow();
    });
    window.addEventListener('pagehide', saveNow);
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('./sw.js').catch(function () {});
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
