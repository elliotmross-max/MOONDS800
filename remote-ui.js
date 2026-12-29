/* MOON DS800 remote screen for Schwung.
 * A small panel engine followed by this module's formats and graphics. */
(function () {
'use strict';

/* Panel engine: an OLED-style screen, eight encoders and page keys over
 * Schwung's remote UI bridge. The module section below it supplies formats and
 * screen graphics; remote-ui-schema.json supplies the pages. */

var SW = 256, SH = 128;

/* 5x7 font, one byte per column, bit 0 at the top. */
var FONT = (function () {
  var g = ' 0000000000 !00005f0000 "0007000700 #147f147f14 $242a7f2a12 %2313086462' +
    ' &3649552250 \'0005030000 (001c224100 )0041221c00 *082a1c2a08 +08083e0808' +
    ' ,0050300000 -0808080808 .0060600000 /2010080402 03e5149453e 100427f4000' +
    ' 24261514946 32141454b31 41814127f10 52745454539 63c4a494930 70171090503' +
    ' 83649494936 9064949291e :0036360000 ;0056360000 <0008142241 =1414141414' +
    ' >4122140800 ?0201510906 A7e1111117e B7f49494936 C3e41414122 D7f4141221c' +
    ' E7f49494941 F7f09090101 G3e41415132 H7f0808087f I00417f4100 J2040413f01' +
    ' K7f08142241 L7f40404040 M7f0204027f N7f0408107f O3e4141413e P7f09090906' +
    ' Q3e4151215e R7f09192946 S4649494931 T01017f0101 U3f4040403f V1f2040201f' +
    ' W7f2018207f X6314081463 Y0304780403 Z6151494543 _4040404040';
  var map = {};
  var re = /(.)([0-9a-f]{10})(?: |$)/g, m;
  while ((m = re.exec(g))) {
    var cols = [];
    for (var i = 0; i < 10; i += 2) cols.push(parseInt(m[2].substr(i, 2), 16));
    map[m[1]] = cols;
  }
  return map;
})();

/* 3x5 face for dense screens: five rows of three bits, left bit first. */
var TINY = (function () {
  var g = '075557 126227 271747 371717 455711 574717 674757 771111 875757 975717 ' +
    'A25755 B65656 C34443 D65556 E74647 F74644 G34553 H55755 I72227 J11152 K55655 ' +
    'L44447 M57755 N65555 O25552 P65644 Q25573 R65655 S34216 T72222 U55557 V55552 ' +
    'W55775 X55255 Y55222 Z71247 &25253 +02720 -00700 .00002 %51245';
  var map = {};
  g.split(' ').forEach(function (s) { map[s[0]] = s.slice(1); });
  return map;
})();

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

/* A 1-bit framebuffer drawn to a canvas. */
function makeScreen(canvas) {
  var buf = new Uint8Array(SW * SH);
  var off = document.createElement('canvas');
  off.width = SW; off.height = SH;
  var octx = off.getContext('2d');
  var img = octx.createImageData(SW, SH);
  var ctx = canvas.getContext('2d');

  function px(x, y, on) {
    x = Math.round(x); y = Math.round(y);
    if (x >= 0 && x < SW && y >= 0 && y < SH) buf[y * SW + x] = on === 0 ? 0 : 1;
  }
  var s = {
    W: SW, H: SH, px: px,
    clear: function () { buf.fill(0); },
    fill: function (x, y, w, h, on) {
      for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) px(x + i, y + j, on);
    },
    frame: function (x, y, w, h, on) {
      s.fill(x, y, w, 1, on); s.fill(x, y + h - 1, w, 1, on);
      s.fill(x, y, 1, h, on); s.fill(x + w - 1, y, 1, h, on);
    },
    /* dash: 0 solid, n draws every n-th pixel */
    line: function (x0, y0, x1, y1, dash, phase) {
      x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
      var dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
      var dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
      var err = dx + dy, n = phase || 0;
      for (;;) {
        if (!dash || n % dash === 0) px(x0, y0, 1);
        n++;
        if (x0 === x1 && y0 === y1) break;
        var e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
      }
      return n;
    },
    curve: function (pts, dash) {
      var n = 0;
      for (var i = 1; i < pts.length; i++) {
        n = s.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], dash, n);
      }
    },
    width: function (str, k, gap) {
      str = String(str); k = k || 1; gap = gap === undefined ? k : gap;
      return str.length ? str.length * (5 * k + gap) - gap : 0;
    },
    tiny: function (x, y, str, on) {
      str = String(str).toUpperCase();
      for (var c = 0; c < str.length; c++) {
        var rows = TINY[str[c]];
        if (!rows) continue;
        for (var row = 0; row < 5; row++) {
          for (var col = 0; col < 3; col++) if (+rows[row] & (4 >> col)) px(x + c * 4 + col, y + row, on);
        }
      }
    },
    text: function (x, y, str, o) {
      o = o || {};
      var k = o.k || 1, on = o.on === 0 ? 0 : 1, gap = o.gap === undefined ? k : o.gap;
      str = String(str).toUpperCase();
      if (o.align === 'right') x -= s.width(str, k, gap);
      if (o.align === 'center') x -= Math.floor(s.width(str, k, gap) / 2);
      for (var c = 0; c < str.length; c++) {
        var glyph = FONT[str[c]] || FONT['?'];
        for (var col = 0; col < 5; col++) {
          for (var row = 0; row < 7; row++) {
            if (glyph[col] & (1 << row)) s.fill(x + c * (5 * k + gap) + col * k, y + row * k, k, k, on);
          }
        }
      }
    },
    present: function (ink, paper) {
      var d = img.data;
      for (var i = 0; i < buf.length; i++) {
        var c = buf[i] ? ink : paper, j = i * 4;
        d[j] = c[0]; d[j + 1] = c[1]; d[j + 2] = c[2]; d[j + 3] = 255;
      }
      octx.putImageData(img, 0, 0);
      var dpr = window.devicePixelRatio || 1;
      var k = Math.max(1, Math.ceil((canvas.clientWidth || SW) * dpr / SW));
      if (canvas.width !== SW * k) { canvas.width = SW * k; canvas.height = SH * k; }
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(off, 0, 0, canvas.width, canvas.height);
    }
  };
  return s;
}

/* Parameter metadata as the module publishes it in chain_params. */
function readMeta(list, into) {
  (Array.isArray(list) ? list : []).forEach(function (p) {
    if (!p || !p.key) return;
    var isEnum = p.type === 'enum' || Array.isArray(p.options);
    into[p.key] = {
      key: p.key,
      name: p.name || p.label || p.key,
      type: isEnum ? 'enum' : p.type === 'int' ? 'int' : 'float',
      options: isEnum ? (p.options || []).map(String) : null,
      min: isEnum ? 0 : Number(p.min !== undefined ? p.min : 0),
      max: isEnum ? (p.options || []).length - 1 : Number(p.max !== undefined ? p.max : 1),
      def: p.default !== undefined ? p.default : p.min !== undefined ? p.min : 0
    };
  });
  return into;
}

function decodeValue(meta, raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  if (meta.type === 'enum') {
    /* A number is an index; anything else (or a number too big to be one) is a name. */
    var n = Number(raw);
    if (isFinite(n)) {
      n = Math.round(n);
      if (n >= 0 && n < meta.options.length) return n;
    }
    var i = meta.options.indexOf(String(raw));
    return i >= 0 ? i : null;
  }
  var v = Number(raw);
  return isFinite(v) ? clamp(v, meta.min, meta.max) : null;
}

function encodeValue(meta, v, enumWrite) {
  if (meta.type === 'enum') return enumWrite === 'name' ? meta.options[v] : String(v);
  if (meta.type === 'int') return String(Math.round(v));
  return String(Math.round(v * 10000) / 10000);
}

function el(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function svgEl(tag, attrs) {
  var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (var k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

/* Point on the knob ring; 0 degrees is twelve o'clock. */
function polar(deg, r) {
  var a = (deg - 90) * Math.PI / 180;
  return [32 + r * Math.cos(a), 32 + r * Math.sin(a)];
}

function arcPath(from, to, r) {
  if (Math.abs(to - from) < 0.5) return '';
  var a = polar(Math.min(from, to), r), b = polar(Math.max(from, to), r);
  var large = Math.abs(to - from) > 180 ? 1 : 0;
  return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' +
    large + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
}

function startPanel(MODULE, schema) {
  var api = window.schwungRemote;
  var component = (api && api.component) || 'synth';
  var meta = readMeta(schema.params, {});
  var values = {};
  var pending = new Map(), timers = new Map(), lastSent = new Map();
  var pages = schema.pages;
  var pageIndex = 0, subIndex = pages.map(function () { return 0; });
  var focusKey = null, peek = null, renderQueued = false, gotValues = false;
  var store = 'panel:' + schema.id;

  try {
    var saved = JSON.parse(localStorage.getItem(store) || '{}');
    if (saved.page >= 0 && saved.page < pages.length) pageIndex = saved.page;
    (saved.sub || []).forEach(function (s, i) {
      if (pages[i] && s >= 0 && s < pages[i].sub.length) subIndex[i] = s;
    });
  } catch (e) { /* storage is a convenience only */ }

  /* ---- DOM ------------------------------------------------------------- */
  var root = document.getElementById('app');
  root.textContent = '';
  document.documentElement.style.setProperty('--accent', schema.accent);

  var head = el('header', 'strip');
  head.appendChild(el('h1', '', schema.title));
  var statusEl = el('p', 'status');
  statusEl.setAttribute('role', 'status');
  head.appendChild(statusEl);
  head.appendChild(el('span', 'maker', schema.maker));

  var stage = el('div', 'stage');
  var canvas = el('canvas', 'oled');
  canvas.setAttribute('aria-hidden', 'true');
  var list = el('div', 'list');
  list.hidden = true;
  stage.appendChild(canvas);
  stage.appendChild(list);

  var keys = el('nav', 'pagekeys');
  keys.setAttribute('aria-label', 'Parameter pages');
  keys.style.setProperty('--keycols', pages.length > 5 ? Math.ceil(pages.length / 2) : pages.length);
  var keyEls = pages.map(function (p, i) {
    var b = el('button', 'pagekey');
    b.type = 'button';
    b.appendChild(el('span', 'cap', p.label));
    var leds = el('span', 'leds');
    p.sub.forEach(function () { leds.appendChild(el('i')); });
    b.appendChild(leds);
    b.addEventListener('click', function () { selectPage(i); });
    keys.appendChild(b);
    return b;
  });

  var encoders = el('div', 'encoders');
  var knobs = [];
  for (var i = 0; i < 8; i++) knobs.push(makeKnob(i));
  knobs.forEach(function (k) { encoders.appendChild(k.el); });

  root.appendChild(head);
  root.appendChild(stage);
  root.appendChild(encoders);
  root.appendChild(keys);

  var screen = makeScreen(canvas);

  /* ---- helpers --------------------------------------------------------- */
  function page() { return pages[pageIndex]; }
  function sub() { return page().sub[subIndex[pageIndex]]; }
  function cellKey(i) {
    var k = sub().cells[i];
    return k && meta[k] ? k : null;
  }
  function value(k) { return values[k] === undefined ? null : values[k]; }
  function shortName(k) { return (schema.short && schema.short[k]) || meta[k].name; }
  function longName(k) { return (schema.names && schema.names[k]) || meta[k].name; }

  function format(k, v) {
    var m = meta[k];
    if (v === null || v === undefined) return '--';
    var own = MODULE.format && MODULE.format(k, v, m, value);
    if (typeof own === 'string') return own;
    if (m.type === 'enum') {
      var s = MODULE.options && MODULE.options[k];
      return (s && s[v]) || m.options[v] || '--';
    }
    if (m.type === 'int') return String(Math.round(v));
    if (m.min < 0) {
      var b = Math.round(v / Math.max(-m.min, m.max) * 64);
      b = clamp(b, -64, 63);
      return (b > 0 ? '+' : '') + b;
    }
    return String(Math.round((v - m.min) / (m.max - m.min) * 127));
  }

  function stepOf(k) {
    var m = meta[k];
    if (m.type !== 'float') return 1;
    if (MODULE.steps && MODULE.steps[k]) return MODULE.steps[k];
    if (m.min < 0 && m.max === -m.min) return m.max / 64;
    return (m.max - m.min) / 127;
  }

  function snap(k, v, step) {
    var m = meta[k];
    if (m.type !== 'float') return clamp(Math.round(v), m.min, m.max);
    var base = m.min < 0 && m.max > 0 ? 0 : m.min;
    return clamp(base + Math.round((v - base) / step) * step, m.min, m.max);
  }

  /* ---- writing and reading values -------------------------------------- */
  function write(k, v) {
    if (values[k] === v) return;
    values[k] = v;
    pending.set(k, { v: v, until: Date.now() + 800 });
    queueSend(k);
    if (meta[k].type === 'enum') {
      peek = { key: k, until: Date.now() + 900 };
      setTimeout(requestRender, 950);
    }
    requestRender();
  }

  function queueSend(k) {
    if (timers.has(k)) return;
    var wait = Math.max(0, 30 - (Date.now() - (lastSent.get(k) || 0)));
    timers.set(k, setTimeout(function () {
      timers.delete(k);
      lastSent.set(k, Date.now());
      if (api) api.setParam(component + ':' + k, encodeValue(meta[k], values[k], schema.enumWrite));
    }, wait));
  }

  function receive(params) {
    var changed = false, prefix = component + ':';
    Object.keys(params || {}).forEach(function (full) {
      if (full.indexOf(prefix) !== 0) return;
      var k = full.slice(prefix.length);
      if (!meta[k]) return;
      var own = MODULE.decode && MODULE.decode(k, params[full], meta[k]);
      var v = own === null || own === undefined ? decodeValue(meta[k], params[full]) : own;
      if (v === null) return;
      gotValues = true;
      var p = pending.get(k);
      if (p) {
        /* Ignore echoes of earlier detents while the hand is still moving. */
        if (Date.now() < p.until && Math.abs(v - p.v) > 1e-3) return;
        pending.delete(k);
      }
      if (values[k] !== v) { values[k] = v; changed = true; }
    });
    if (gotValues) setStatus('');
    if (changed) requestRender();
  }

  function setStatus(t) { if (statusEl.textContent !== t) statusEl.textContent = t; }

  /* ---- pages ------------------------------------------------------------ */
  function selectPage(i) {
    if (i === pageIndex) subIndex[i] = (subIndex[i] + 1) % pages[i].sub.length;
    pageIndex = i;
    peek = null;
    focusKey = null;
    closeList();
    try { localStorage.setItem(store, JSON.stringify({ page: pageIndex, sub: subIndex })); } catch (e) { /* ignore */ }
    requestRender();
  }

  /* ---- the value list (tap on an enum) ---------------------------------- */
  var listOwner = null;
  function openList(k, owner) {
    var m = meta[k];
    list.textContent = '';
    list.setAttribute('role', 'listbox');
    list.setAttribute('aria-label', longName(k));
    var title = el('p', 'listtitle', longName(k));
    list.appendChild(title);
    var current = value(k);
    m.options.forEach(function (name, idx) {
      var b = el('button', 'option', name);
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(idx === current));
      b.addEventListener('click', function () { write(k, idx); peek = null; closeList(true); });
      list.appendChild(b);
    });
    listOwner = owner;
    list.hidden = false;
    var sel = list.querySelector('[aria-selected="true"]') || list.querySelector('.option');
    if (sel) sel.focus();
  }
  function closeList(refocus) {
    if (list.hidden) return;
    list.hidden = true;
    if (refocus && listOwner) listOwner.focus();
    listOwner = null;
  }
  list.addEventListener('keydown', function (e) {
    var opts = Array.prototype.slice.call(list.querySelectorAll('.option'));
    var at = opts.indexOf(document.activeElement);
    if (e.key === 'Escape') { closeList(true); e.preventDefault(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { opts[(at + 1) % opts.length].focus(); e.preventDefault(); }
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { opts[(at - 1 + opts.length) % opts.length].focus(); e.preventDefault(); }
  });
  document.addEventListener('pointerdown', function (e) {
    if (!list.hidden && !list.contains(e.target)) closeList(false);
  });

  /* ---- encoders -------------------------------------------------------- */
  function makeKnob(index) {
    var box = el('div', 'encoder');
    var dial = el('div', 'dial');
    var svg = svgEl('svg', { viewBox: '0 0 64 64', 'aria-hidden': 'true' });
    var track = svgEl('path', { d: arcPath(-135, 135, 28), 'class': 'track' });
    var arc = svgEl('path', { d: '', 'class': 'arc' });
    var cap = svgEl('circle', { cx: 32, cy: 32, r: 21, 'class': 'knobcap' });
    var mark = svgEl('line', { x1: 32, y1: 32, x2: 32, y2: 14, 'class': 'mark' });
    svg.appendChild(track); svg.appendChild(arc); svg.appendChild(cap); svg.appendChild(mark);
    dial.appendChild(svg);
    box.appendChild(el('span', 'letter', 'ABCDEFGH'[index]));
    box.appendChild(dial);
    var label = el('span', 'name');
    box.appendChild(label);

    var drag = null, wheelAcc = 0;
    var knob = { el: box, dial: dial, arc: arc, mark: mark, label: label };

    function key() { return cellKey(index); }
    function focusCell(k) { if (focusKey !== k) { focusKey = k; requestRender(); } }
    function nudge(k, dir, coarse) {
      var m = meta[k], v = value(k);
      if (v === null) return;
      var step = stepOf(k);
      var count = coarse ? (m.type === 'float' ? 10 : 2) : 1;
      write(k, snap(k, v + dir * step * count, step));
    }
    function reset(k) {
      var d = decodeValue(meta[k], meta[k].def);
      if (d !== null && value(k) !== null) write(k, d);
    }

    dial.addEventListener('pointerdown', function (e) {
      var k = key();
      if (!k || value(k) === null || e.button > 0) return;
      e.preventDefault();
      dial.focus({ preventScroll: true });
      dial.setPointerCapture(e.pointerId);
      drag = { k: k, y: e.clientY, x: e.clientX, v: value(k), moved: false, t: Date.now(),
        fine: e.shiftKey, wasOpen: listOwner === dial };
      box.classList.add('turning');
      focusCell(k);
    });
    dial.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var up = (drag.y - e.clientY) + (e.clientX - drag.x);
      if (Math.abs(up) > 3) drag.moved = true;
      if (!drag.moved) return;
      var m = meta[drag.k];
      if (e.shiftKey !== drag.fine) {
        drag.fine = e.shiftKey; drag.y = e.clientY; drag.x = e.clientX; drag.v = value(drag.k); return;
      }
      if (m.type !== 'float') {
        var per = m.options && m.options.length > 2 ? 22 : 32;
        write(drag.k, snap(drag.k, drag.v + Math.trunc(up / per), 1));
        return;
      }
      var travel = drag.fine ? 1400 : 180;
      var step = stepOf(drag.k) / (drag.fine ? 10 : 1);
      write(drag.k, snap(drag.k, drag.v + up / travel * (m.max - m.min), step));
    });
    function release(e) {
      if (!drag) return;
      var d = drag;
      drag = null;
      box.classList.remove('turning');
      var m = meta[d.k];
      if (e.type === 'pointerup' && !d.moved && !d.wasOpen && m.type === 'enum' && Date.now() - d.t < 600) {
        if (m.options.length === 2) write(d.k, value(d.k) ? 0 : 1);
        else openList(d.k, dial);
      }
    }
    dial.addEventListener('pointerup', release);
    dial.addEventListener('pointercancel', release);
    dial.addEventListener('dblclick', function () {
      var k = key();
      if (k && meta[k].type !== 'enum') reset(k);
    });
    /* The wheel turns only a focused encoder, so scrolling past does nothing. */
    dial.addEventListener('wheel', function (e) {
      var k = key();
      if (!k || document.activeElement !== dial) return;
      e.preventDefault();
      wheelAcc += e.deltaY * (e.deltaMode === 1 ? 33 : 1);
      var ticks = Math.trunc(wheelAcc / 50);
      if (!ticks) return;
      wheelAcc -= ticks * 50;
      for (var t = 0; t < Math.min(Math.abs(ticks), 4); t++) nudge(k, ticks < 0 ? 1 : -1, false);
    }, { passive: false });
    dial.addEventListener('keydown', function (e) {
      var k = key();
      if (!k) return;
      var m = meta[k];
      var dir = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 1, PageDown: -1 }[e.key];
      if (dir) nudge(k, dir, e.key.indexOf('Page') === 0);
      else if (e.key === 'Home' && value(k) !== null) write(k, m.min);
      else if (e.key === 'End' && value(k) !== null) write(k, m.max);
      else if (e.key === 'Delete' || e.key === 'Backspace') reset(k);
      else if ((e.key === 'Enter' || e.key === ' ') && m.type === 'enum' && value(k) !== null) {
        if (m.options.length === 2) write(k, value(k) ? 0 : 1);
        else openList(k, dial);
      } else return;
      e.preventDefault();
    });
    dial.addEventListener('focus', function () { var k = key(); if (k) focusCell(k); });
    dial.addEventListener('blur', function () { if (focusKey === key()) { focusKey = null; requestRender(); } });
    return knob;
  }

  function paintKnobs() {
    knobs.forEach(function (knob, i) {
      var k = cellKey(i), dial = knob.dial;
      knob.el.classList.toggle('empty', !k);
      if (!k) {
        dial.removeAttribute('tabindex');
        dial.removeAttribute('role');
        dial.removeAttribute('aria-label');
        dial.setAttribute('aria-hidden', 'true');
        knob.label.textContent = '';
        knob.arc.setAttribute('d', '');
        knob.mark.setAttribute('transform', 'rotate(-135 32 32)');
        return;
      }
      var m = meta[k], v = value(k);
      knob.label.textContent = longName(k);
      dial.tabIndex = 0;
      dial.removeAttribute('aria-hidden');
      dial.setAttribute('role', 'slider');
      dial.setAttribute('aria-label', longName(k));
      dial.setAttribute('aria-valuemin', m.min);
      dial.setAttribute('aria-valuemax', m.max);
      if (v === null) {
        dial.removeAttribute('aria-valuenow');
        dial.setAttribute('aria-valuetext', 'waiting');
      } else {
        dial.setAttribute('aria-valuenow', v);
        dial.setAttribute('aria-valuetext', m.type === 'enum' ? m.options[v] : format(k, v));
      }
      knob.el.classList.toggle('waiting', v === null);
      var t = v === null || m.max === m.min ? 0 : (v - m.min) / (m.max - m.min);
      var angle = -135 + 270 * t;
      var from = m.min < 0 && m.max > 0 ? -135 + 270 * (-m.min / (m.max - m.min)) : -135;
      knob.arc.setAttribute('d', v === null ? '' : arcPath(from, angle, 28));
      knob.mark.setAttribute('transform', 'rotate(' + angle + ' 32 32)');
    });
  }

  /* ---- screen ---------------------------------------------------------- */
  function paintScreen() {
    var p = page(), s = sub(), n = p.sub.length;
    screen.clear();
    var title = s.title || p.label;
    screen.fill(0, 0, screen.width(title) + 8, 11);
    screen.text(4, 2, title, { on: 0 });
    var right = (n > 1 ? (subIndex[pageIndex] + 1) + '/' + n + '  ' : '') + schema.badge;
    screen.text(SW - 1, 2, right, { align: 'right' });

    var g = s.graphic && MODULE.graphics[s.graphic];
    if (g) {
      g(screen, {
        value: value,
        num: function (k, d) { return value(k) === null ? d : value(k); },
        meta: meta, sub: s, format: format
      });
    }
    screen.line(0, 72, SW - 1, 72, 3);

    for (var i = 0; i < 8; i++) {
      var k = cellKey(i);
      if (!k) continue;
      var x = (i % 4) * 64, y = 75 + Math.floor(i / 4) * 27;
      var on = 1;
      if (k === focusKey) { screen.fill(x + 1, y, 62, 25); on = 0; }
      var label = shortName(k).slice(0, 10);
      screen.text(x + 4, y + 3, label, { on: on });
      var text = format(k, value(k));
      if (text.length <= 5) screen.text(x + 4, y + 12, text, { k: 2, gap: 1, on: on });
      else screen.text(x + 4, y + 16, text.slice(0, 10), { on: on });
    }

    if (peek && Date.now() < peek.until && meta[peek.key].options.length > 2) paintPeek(peek.key);
    screen.present([233, 244, 251], [4, 5, 6]);
  }

  /* Elektron-style: turning a list value shows the list over the graphic. */
  function paintPeek(k) {
    var m = meta[k], v = value(k), rows = Math.min(5, m.options.length);
    var first = clamp(v - 2, 0, m.options.length - rows);
    var w = 150, h = rows * 10 + 16, x = (SW - w) >> 1, y = 13;
    screen.fill(x - 2, y - 2, w + 4, h + 4, 0);
    screen.frame(x, y, w, h);
    screen.text(x + 4, y + 3, shortName(k));
    screen.line(x, y + 12, x + w - 1, y + 12);
    for (var r = 0; r < rows; r++) {
      var idx = first + r, ry = y + 14 + r * 10;
      var on = 1;
      if (idx === v) { screen.fill(x + 2, ry, w - 4, 9); on = 0; }
      screen.text(x + 6, ry + 1, m.options[idx].slice(0, 23), { on: on });
    }
  }

  function render() {
    renderQueued = false;
    keyEls.forEach(function (b, i) {
      b.setAttribute('aria-pressed', String(i === pageIndex));
      Array.prototype.forEach.call(b.querySelectorAll('i'), function (led, j) {
        led.className = i === pageIndex && j === subIndex[i] ? 'on' : '';
      });
    });
    paintKnobs();
    paintScreen();
  }
  function requestRender() {
    if (renderQueued) return;
    renderQueued = true;
    window.requestAnimationFrame(render);
  }
  window.addEventListener('resize', requestRender);

  /* ---- connect --------------------------------------------------------- */
  render();
  if (!api) {
    setStatus('Open this from Schwung Manager to control the module');
    return;
  }
  setStatus('Connecting');
  api.onParamChange(receive);

  /* The module's own metadata wins over the copy shipped in the schema. */
  var tries = 0;
  (function askMeta() {
    Promise.resolve(api.getChainParams()).then(function (data) {
      if (Array.isArray(data) && data.length) {
        readMeta(data, meta);
        requestRender();
      } else if (++tries < 4) {
        setTimeout(askMeta, 1500);
      }
    });
  })();

  setTimeout(function () {
    if (gotValues) return;
    setStatus('Waiting for values');
    api.resubscribe();
  }, 3000);
}

function boot(MODULE) {
  var app = document.getElementById('app');
  fetch('./remote-ui-schema.json')
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (schema) { startPanel(MODULE, schema); })
    .catch(function (err) {
      app.textContent = 'The panel could not load its page list (remote-ui-schema.json). Reinstall the module.';
      if (window.console) console.error(err);
    });
}

/* MOON DS800: value formats and screen graphics. The curves below use the
 * same formulas and constants as src/moons800.c, ds800_lfo.c and ds800_sh.c. */

var SR = 44100;
var LFO_HZ = [0.03, 0.1, 0.3, 1, 3, 10, 30];
var SH_HZ = [0.2, 0.5, 1, 2, 4, 10, 30, 100];

function tableRate(t, table) {
  var pos = clamp(t, 0, 1) * (table.length - 1), i = Math.floor(pos);
  var j = Math.min(i + 1, table.length - 1);
  return table[i] + (pos - i) * (table[j] - table[i]);
}
function cutoffHz(c) { return clamp(20 * Math.pow(1000, clamp(c, 0, 1)), 0.001 * SR, 0.49 * SR); }
function envTime(t, lo, hi) { return lo * Math.pow(hi / lo, clamp(t, 0, 1)); }

function fmtHz(f) {
  if (f < 1) return f.toFixed(2) + 'HZ';
  if (f < 9.95) return f.toFixed(1) + 'HZ';
  if (f < 1000) return Math.round(f) + 'HZ';
  return (f / 1000).toFixed(f < 9950 ? 1 : 0) + 'K';
}
function fmtTime(s) {
  if (s < 0.9995) return Math.round(s * 1000) + 'MS';
  return (s < 9.95 ? s.toFixed(1) : String(Math.round(s))) + 'S';
}

function waveSample(shape, phase, pw) {
  var d;
  if (shape === 1) {
    d = clamp(0.25 + pw, 0.02, 0.48);
    return phase < d ? 1 : -d / (1 - d);
  }
  if (shape === 2) return 2 * phase - 1;
  if (shape === 3) return 4 * Math.abs(phase - 0.5) - 1;
  if (shape === 4) return Math.sin(2 * Math.PI * phase);
  d = clamp(0.5 + pw, 0.02, 0.98);
  if (d > 0.5) return phase < d ? (1 - d) / d : -1;
  return phase < d ? 1 : -d / (1 - d);
}

function foldSample(x, depth) {
  if (depth <= 0) return x;
  var y = x * (1 + depth * 7);
  for (var i = 0; i < 8; i++) {
    if (y > 1) y = 2 - y;
    if (y < -1) y = -2 - y;
  }
  y = clamp(y, -1, 1);
  return x + depth * (y * 0.6 - x);
}

/* The ladder's linear response: H(z) = g p G / (1 + g fb z^-1 G), with
 * G = 1.3^3 (1 + 0.3 z^-1) / (1 - (1 - f) z^-1)^4, as ladder_step runs it. */
function ladder(cut, res) {
  var f = cutoffHz(cut) / SR * 1.16;
  return {
    f: f,
    fb: res * 2.6 * (1 - 0.42 * f * f),
    gain: 0.35013 * f * f * f * f,
    pass: Math.max(0.7, 1 - 0.22 * res * (0.5 + 0.5 * f))
  };
}
function cmul(a, b) { return [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]]; }
function cdiv(a, b) {
  var d = b[0] * b[0] + b[1] * b[1];
  return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d];
}
function ladderG(k, w) {
  var z1 = [Math.cos(w), -Math.sin(w)];
  var den = [1 - (1 - k.f) * z1[0], -(1 - k.f) * z1[1]];
  var den2 = cmul(den, den);
  var num = [2.197 * (1 + 0.3 * z1[0]), 2.197 * 0.3 * z1[1]];
  return { g: cdiv(num, cmul(den2, den2)), z1: z1 };
}
function ladderDb(k, hz) {
  var w = 2 * Math.PI * hz / SR, G = ladderG(k, w);
  var loop = cmul(cmul(G.g, G.z1), [k.gain * k.fb, 0]);
  var h = cdiv([G.g[0] * k.gain * k.pass, G.g[1] * k.gain * k.pass], [1 + loop[0], loop[1]]);
  return 10 * Math.log10(h[0] * h[0] + h[1] * h[1] + 1e-30);
}
/* Self-oscillation: the loop gain reaches 1 where its phase turns over. */
function ladderRings(k) {
  var prev = null;
  for (var i = 1; i <= 600; i++) {
    var w = Math.PI * i / 601, G = ladderG(k, w);
    var loop = cmul(cmul(G.g, G.z1), [k.gain * k.fb, 0]);
    if (prev && loop[0] < 0 && (prev[1] < 0) !== (loop[1] < 0)) {
      return Math.hypot(loop[0], loop[1]) >= 1;
    }
    prev = loop;
  }
  return false;
}

/* One envelope drawn in a box, with the engine's exponential segments. */
function drawEnvelope(scr, box, e, peak, dash) {
  var Ta = envTime(e.a, 0.001, 10), Td = envTime(e.d, 0.005, 10), Tr = envTime(e.r, 0.005, 15);
  var S = e.s * peak;
  var tA = Ta * Math.log(2000), tD = Td * 4.6, tR = Tr * 4.6;
  var tH = 0.25 * (tA + tD + tR);
  var total = tA + tD + tH + tR;
  var atD = S + (peak - S) * Math.exp(-tD / Td);
  function level(t) {
    if (t < tA) return peak * (1 - Math.exp(-t / Ta));
    if (t < tA + tD) return S + (peak - S) * Math.exp(-(t - tA) / Td);
    if (t < tA + tD + tH) return atD;
    return atD * Math.exp(-(t - tA - tD - tH) / Tr);
  }
  var pts = [];
  for (var x = 0; x < box.w; x++) {
    var y = box.y + box.h - 1 - level(x / (box.w - 1) * total) * (box.h - 1);
    pts.push([box.x + x, y]);
  }
  scr.curve(pts, dash);
  if (!dash) {
    [tA, tA + tD, tA + tD + tH].forEach(function (t) {
      var x = box.x + Math.round(t / total * (box.w - 1));
      scr.line(x, box.y, x, box.y + box.h - 1, 4);
    });
  }
  return { a: Ta * 4.6, d: Td * 4.6, r: Tr * 4.6 };
}

function envParams(env, prefix, def) {
  return {
    a: env.num(prefix + 'attack', def[0]), d: env.num(prefix + 'decay', def[1]),
    s: env.num(prefix + 'sustain', def[2]), r: env.num(prefix + 'release', def[3])
  };
}

function lfoShape(shape, p, seq, n) {
  if (shape === 1) return p < 0.5 ? 4 * p - 1 : 3 - 4 * p;
  if (shape === 2) return 2 * p - 1;
  if (shape === 3) return p < 0.5 ? 1 : -1;
  if (shape === 4) return seq[n % seq.length];
  return Math.sin(2 * Math.PI * p);
}
var STEPS = [0.62, -0.35, 0.91, 0.08, -0.77, 0.44, -0.12, -0.93, 0.27, 0.71, -0.55, 0.15];

function mixer(scr, env) {
  [['OSC1', 'osc1_lvl'], ['OSC2', 'osc2_lvl'], ['SUB', 'sub_lvl'], ['NOISE', 'noise_lvl'], ['VOL', 'volume']]
    .forEach(function (item, i) {
      var x = 6 + i * 34 + (i === 4 ? 10 : 0), v = env.num(item[1], 0), h = Math.round(v * 38);
      scr.frame(x, 16, 20, 42);
      scr.fill(x + 2, 56 - h, 16, h);
      scr.text(x + 10, 61, item[0], { align: 'center' });
    });
  scr.line(176, 16, 176, 66, 2);
  var mono = env.value('play_mode') === 1;
  scr.text(218, 20, mono ? 'MONO' : 'POLY', { k: 2, align: 'center' });
  scr.text(218, 40, mono ? '1 VOICE' : '4 VOICES', { align: 'center' });
  scr.text(218, 55, 'MIX>VCF>VCA', { align: 'center' });
}

function oscillator(o) {
  return function (scr, env) {
    var wave = env.num('wave' + o, 0), pw = env.num('pw' + o, 0), fold = env.num('fold' + o, 0);
    var lvl = env.num('osc' + o + '_lvl', 0.7), sub = env.num('sub_lvl', 0), oct = env.num('oct' + o, 2);
    var mid = 46, amp = 22, n = 248, all = [], subs = [], peak = 1;
    for (var i = 0; i < n; i++) {
      var ph = i / (n - 1) * 1.999;
      var s = sub * waveSample(wave, (ph % 2) * 0.5, pw);
      var y = foldSample(lvl * waveSample(wave, ph % 1, pw) + s, fold);
      peak = Math.max(peak, Math.abs(y));
      all.push(y);
      subs.push(s);
    }
    scr.line(4, mid, 251, mid, 4);
    if (sub > 0) scr.curve(subs.map(function (v, i) { return [4 + i, mid - v / peak * amp]; }), 3);
    scr.curve(all.map(function (v, i) { return [4 + i, mid - v / peak * amp]; }));
    scr.text(2, 14, ['2 OCT DOWN', '1 OCT DOWN', 'UNISON', '1 OCT UP', '2 OCT UP'][oct]);
    if (sub > 0) scr.text(SW - 2, 14, 'DOTTED: SUB', { align: 'right' });
    if (wave > 1 && pw !== 0) scr.text(SW / 2, 14, 'PW: PULSE ONLY', { align: 'center' });
  };
}

function filter(scr, env) {
  var cut = env.num('filter_cutoff', 0.75), res = env.num('filter_resonance', 0.25);
  var amt = env.num('filter_contour', 0);
  function toY(db) { return 15 + (24 - clamp(db, -36, 24)) / 60 * 54; }
  function curve(c, dash) {
    var k = ladder(c, res), pts = [];
    for (var x = 0; x < 154; x++) pts.push([2 + x, toY(ladderDb(k, 20 * Math.pow(1000, x / 153)))]);
    scr.curve(pts, dash);
  }
  scr.line(2, toY(0), 155, toY(0), 5);
  var cx = 2 + Math.log(cutoffHz(cut) / 20) / Math.log(1000) * 153;
  scr.line(cx, 15, cx, 69, 3);
  if (amt > 0) curve(Math.min(1, cut + amt), 3);
  curve(cut);
  if (ladderRings(ladder(cut, res))) scr.text(2, 14, 'SELF-OSC');
  scr.line(158, 14, 158, 70, 2);
  scr.text(207, 14, 'FILT ENV', { align: 'center' });
  drawEnvelope(scr, { x: 162, y: 24, w: 92, h: 45 }, envParams(env, 'fenv_', [0.12, 0.34, 0.3, 0.34]), 1);
}

function ampenv(scr, env) {
  var e = envParams(env, 'env_', [0.17, 0.34, 0.7, 0.34]), vel = env.num('vel_env', 0);
  var box = { x: 4, y: 24, w: 248, h: 36 };
  var t = drawEnvelope(scr, box, e, 1);
  scr.text(2, 14, 'AMP ENV');
  if (vel > 0) {
    drawEnvelope(scr, box, e, 1 - vel * 0.75, 3);
    scr.text(SW - 2, 14, 'DOTTED: SOFT HIT', { align: 'right' });
  }
  scr.text(2, 63, 'A ' + fmtTime(t.a) + '  D ' + fmtTime(t.d) + '  R ' + fmtTime(t.r));
}

function lfos(scr, env) {
  [1, 2].forEach(function (n) {
    var x0 = n === 1 ? 2 : 132, shape = env.num('lfo' + n + '_shape', 0);
    var rate = env.num('lfo' + n + '_rate', n === 1 ? 0.5 : 0.667);
    scr.text(x0, 14, 'LFO ' + n + '  ' + fmtHz(tableRate(rate, LFO_HZ)));
    scr.line(x0, 46, x0 + 121, 46, 4);
    var pts = [];
    for (var x = 0; x < 122; x++) {
      var v;
      if (shape === 4) v = STEPS[(Math.floor(x / 122 * 8) + n * 3) % STEPS.length];
      else v = lfoShape(shape, (x / 122 * 2) % 1, STEPS, 0);
      pts.push([x0 + x, 46 - v * 19]);
    }
    scr.curve(pts);
  });
  scr.line(127, 14, 127, 68, 2);
  if (env.value('lfo_sync') === 1) scr.text(SW - 2, 64, 'RESTART ON NOTE', { align: 'right' });
}

function sampleHold(scr, env) {
  var hz = tableRate(env.num('sh_rate', 0.714), SH_HZ), tau = env.num('sh_slew', 0) * 0.2;
  var fromLfo = env.value('sh_input') === 1;
  var lfoShapeSel = env.num('lfo2_shape', 0), lfoHz = tableRate(env.num('lfo2_rate', 0.667), LFO_HZ);
  var steps = 8, w = 248, dt = steps / hz / w, v = 0, pts = [];
  function target(k) {
    if (!fromLfo) return STEPS[(k + 4) % STEPS.length];
    var p = (k / hz * lfoHz) % 1;
    return lfoShape(lfoShapeSel, p, STEPS, Math.floor(k / hz * lfoHz));
  }
  v = target(-1 + steps);
  var a = tau > 0 ? 1 - Math.exp(-dt / tau) : 1;
  for (var x = 0; x < w; x++) {
    v += a * (target(Math.floor(x / w * steps)) - v);
    pts.push([4 + x, 44 - v * 18]);
  }
  scr.line(4, 44, 251, 44, 4);
  scr.curve(pts);
  scr.text(2, 14, 'CLOCK ' + fmtHz(hz));
  scr.text(SW - 2, 14, fromLfo ? 'SAMPLES LFO 2' : 'SAMPLES NOISE', { align: 'right' });
  if (env.value('sh_env') === 1) {
    for (var k = 0; k < steps; k++) scr.line(4 + Math.round(k / steps * w), 64, 4 + Math.round(k / steps * w), 69);
    scr.text(SW - 2, 63, 'RETRIGGERS ENVELOPES', { align: 'right' });
  }
}

/* All six routes at once: sources across, destinations down. */
function matrix(scr, env) {
  var SRC = ['LF1', 'LF2', 'S&H', 'CLK', 'AEG', 'FEG', 'OS2', 'PRS', 'KEY'];
  var DST = ['CUT', 'CUT2', 'RES', 'PITCH', 'PW', 'VCA', 'FOLD'];
  var cur = env.sub.slots || [], cells = {}, hotSrc = {}, hotDst = {};
  for (var i = 1; i <= 6; i++) {
    var s = env.num('mod' + i + '_src', 0), d = env.num('mod' + i + '_dst', 0);
    if (cur.indexOf(i) >= 0) { if (s) hotSrc[s] = 1; if (d) hotDst[d] = 1; }
    if (!s || !d) continue;
    var key = s + ':' + d;
    cells[key] = cells[key] || { s: s, d: d, ids: '', depth: 0 };
    cells[key].ids += i;
    cells[key].depth += env.num('mod' + i + '_depth', 0);
  }
  var X = function (c) { return 26 + c * 25; }, Y = function (r) { return 21 + r * 7; };
  SRC.forEach(function (label, c) {
    var on = hotSrc[c + 1] ? 0 : 1;
    if (!on) scr.fill(X(c), 13, 24, 7);
    scr.tiny(X(c) + Math.floor((25 - label.length * 4) / 2), 14, label, on);
  });
  DST.forEach(function (label, r) {
    var on = hotDst[r + 1] ? 0 : 1;
    if (!on) scr.fill(0, Y(r) - 1, 22, 7);
    scr.tiny(1, Y(r), label, on);
    for (var c = 0; c < 9; c++) if (!cells[(c + 1) + ':' + (r + 1)]) scr.px(X(c) + 12, Y(r) + 2);
  });
  Object.keys(cells).forEach(function (key) {
    var cell = cells[key], x = X(cell.s - 1), y = Y(cell.d - 1);
    var ids = cell.ids.slice(0, 2);
    scr.tiny(x + 1, y, ids);
    var bx = x + 2 + ids.length * 4, room = x + 24 - bx;
    var len = Math.max(1, Math.round(Math.min(1, Math.abs(cell.depth)) * room));
    if (cell.depth >= 0) scr.fill(bx, y, cell.depth ? len : 1, 5);
    else scr.frame(bx, y, Math.max(2, len), 5);
  });
}

var SRC_SHORT = ['NONE', 'LFO1', 'LFO2', 'S&H', 'CLOCK', 'AENV', 'FENV', 'OSC2', 'PRESS', 'KTRK'];
var DST_SHORT = ['NONE', 'CUT', 'CUT2', 'RES', 'PITCH', 'PW', 'VCA', 'FOLD'];
var WAVES = ['PULSE', 'PLS25', 'SAW', 'TRI', 'SINE'];
var OCTS = ['-2', '-1', 'UNI', '+1', '+2'];
var LFOW = ['SINE', 'TRI', 'SAW', 'SQR', 'RND'];

var MODULE = {
  options: {
    wave1: WAVES, wave2: WAVES, oct1: OCTS, oct2: OCTS, play_mode: ['POLY', 'MONO'],
    lfo1_shape: LFOW, lfo2_shape: LFOW, sh_input: ['NOISE', 'LFO2'], noise_colour: ['WHITE', 'PINK', 'LOW'],
    mod1_src: SRC_SHORT, mod2_src: SRC_SHORT, mod3_src: SRC_SHORT, mod4_src: SRC_SHORT, mod5_src: SRC_SHORT, mod6_src: SRC_SHORT,
    mod1_dst: DST_SHORT, mod2_dst: DST_SHORT, mod3_dst: DST_SHORT, mod4_dst: DST_SHORT, mod5_dst: DST_SHORT, mod6_dst: DST_SHORT
  },
  steps: { pw1: 0.005, pw2: 0.005 },
  format: function (k, v, m, value) {
    if (k === 'filter_cutoff') return fmtHz(cutoffHz(v));
    if (k === 'lfo1_rate' || k === 'lfo2_rate') return fmtHz(tableRate(v, LFO_HZ));
    if (k === 'sh_rate') return fmtHz(tableRate(v, SH_HZ));
    if (k === 'pw1' || k === 'pw2') {
      var wave = value('wave' + k.slice(2));
      if (wave === 0) return Math.round((0.5 + v) * 100) + '%';
      if (wave === 1) return Math.round(clamp(0.25 + v, 0.02, 0.48) * 100) + '%';
      var s = Math.round(v * 128);
      return (s > 0 ? '+' : '') + s;
    }
    return null;
  },
  graphics: {
    mixer: mixer, osc1: oscillator(1), osc2: oscillator(2), filter: filter,
    ampenv: ampenv, lfos: lfos, sh: sampleHold, matrix: matrix
  }
};

boot(MODULE);
})();
