// FilmSim Web: applies the camera app's film looks to a photo in the browser.
// The look maths is a straight port of app/src/com/filmsim/app/FilmLook.java (tone curve, then 3x3 matrix).
(function () {
  'use strict';

  var FILMS = window.FILMS || [];
  var PREVIEW_MAX = 1800;   // long side of the on-screen preview
  var THUMB_MAX = 240;      // long side of the film thumbnails
  var ALL = '전체';

  var $ = function (id) { return document.getElementById(id); };
  var view = $('view'), vctx = view.getContext('2d', { willReadFrequently: true });

  var state = {
    film: null,          // film shown in the preview, null = original
    picked: [],          // films that 저장 writes, in the order they were picked
    multi: false,        // "여러 장 선택" on: a plain click adds/removes like Ctrl+click (for touch screens)
    strength: 100,
    brand: ALL,
    query: '',
    image: null,         // decoded full-size image (EXIF orientation applied by the browser)
    base: '',            // original file name without extension
    previewSrc: null,    // ImageData of the preview, untouched
    previewOut: null,    // ImageData the look is written into
    thumbSrc: null,      // ImageData for thumbnails (photo, or the built-in chart)
    comparing: false,
    list: []             // films shown in the grid, in order
  };

  // ---------------------------------------------------------------- look maths (FilmLook port)

  var curves = new Map();

  function curveOf(film) {
    var c = curves.get(film);
    if (!c) {
      var bin = atob(film.g);
      c = new Uint16Array(1024);
      for (var i = 0; i < 1024; i++) c[i] = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
      curves.set(film, c);
    }
    return c;
  }

  /** Nine 256-entry tables: out = (sum of table[row*3+col][channel]) >> 14, as in FilmLook. */
  function tables(film, strength) {
    var a = Math.max(0, Math.min(100, strength)) / 100;
    var gamma = curveOf(film);
    var curve = new Int32Array(256);
    for (var i = 0; i < 256; i++) {
      var pos = i * 1023 / 255;
      var k = Math.min(Math.floor(pos), 1022);
      var fr = pos - k;
      var g = gamma[k] * (1 - fr) + gamma[k + 1] * fr;
      var mixed = (1 - a) * pos + a * g;
      curve[i] = Math.round(mixed / 1023 * 4080);
    }
    var t = new Int32Array(9 * 256);
    for (var j = 0; j < 9; j++) {
      var id = (j === 0 || j === 4 || j === 8) ? 1024 : 0;
      var m = Math.round((1 - a) * id + a * film.m[j]);
      var round = j % 3 === 0 ? 8192 : 0;
      for (var v = 0; v < 256; v++) t[j * 256 + v] = m * curve[v] + round;
    }
    return t;
  }

  /** src and dst are RGBA byte arrays (may be the same one); the clamped array clips to 0..255. */
  function apply(src, dst, t) {
    for (var p = 0, n = src.length; p < n; p += 4) {
      var r = src[p], g = src[p + 1], b = src[p + 2];
      dst[p] = (t[r] + t[256 + g] + t[512 + b]) >> 14;
      dst[p + 1] = (t[768 + r] + t[1024 + g] + t[1280 + b]) >> 14;
      dst[p + 2] = (t[1536 + r] + t[1792 + g] + t[2048 + b]) >> 14;
      dst[p + 3] = 255;
    }
  }

  // ---------------------------------------------------------------- images

  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function sizeOf(img) {
    return { w: img.naturalWidth || img.width, h: img.naturalHeight || img.height };
  }

  /** Draws img scaled so its long side is at most max, and returns the pixels. */
  function pixels(img, max) {
    var s = sizeOf(img), k = Math.min(1, max / Math.max(s.w, s.h));
    var c = canvas(Math.max(1, Math.round(s.w * k)), Math.max(1, Math.round(s.h * k)));
    var x = c.getContext('2d', { willReadFrequently: true });
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return x.getImageData(0, 0, c.width, c.height);
  }

  function decode(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('decode')); };
      img.src = url;
    });
  }

  /** Sky, foliage, skin, a 24-patch chart, grey ramp and hue sweep: shown in the thumbnails before a photo is opened. */
  function chart() {
    var w = 240, h = 160, c = canvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
    var sky = g.createLinearGradient(0, 0, 0, 45);
    sky.addColorStop(0, 'rgb(70,130,200)');
    sky.addColorStop(1, 'rgb(180,205,235)');
    g.fillStyle = sky; g.fillRect(0, 0, w, 45);
    g.fillStyle = 'rgb(250,236,200)'; g.beginPath(); g.arc(205, 20, 12, 0, 7); g.fill();
    var leaf = ['58,92,40', '86,120,52', '120,150,70', '40,66,30'], skin = ['255,224,196', '234,192,160', '198,150,116', '141,98,70'];
    for (var i = 0; i < 4; i++) {
      g.fillStyle = 'rgb(' + leaf[i] + ')'; g.fillRect(i * 30, 45, 30, 25);
      g.fillStyle = 'rgb(' + skin[i] + ')'; g.fillRect(120 + i * 30, 45, 30, 25);
    }
    var cc = ['115,82,68', '194,150,130', '98,122,157', '87,108,67', '133,128,177', '103,189,170', '214,126,44', '80,91,166',
      '193,90,99', '94,60,108', '157,188,64', '224,163,46', '56,61,150', '70,148,73', '175,54,60', '231,199,31', '187,86,149',
      '8,133,161', '243,243,242', '200,200,200', '160,160,160', '122,122,121', '85,85,85', '52,52,52'];
    for (i = 0; i < 24; i++) { g.fillStyle = 'rgb(' + cc[i] + ')'; g.fillRect((i % 12) * 20, 70 + Math.floor(i / 12) * 20, 20, 20); }
    for (var x = 0; x < w; x++) {
      var v = Math.round(x * 255 / (w - 1));
      g.fillStyle = 'rgb(' + v + ',' + v + ',' + v + ')'; g.fillRect(x, 110, 1, 20);
      g.fillStyle = 'hsl(' + (x / w * 360) + ',75%,55%)'; g.fillRect(x, 130, 1, 30);
    }
    return g.getImageData(0, 0, w, h);
  }

  // ---------------------------------------------------------------- preview

  var queued = false;

  function render() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      if (!state.previewSrc) return;
      if (state.comparing || !state.film) {
        vctx.putImageData(state.previewSrc, 0, 0);
      } else {
        apply(state.previewSrc.data, state.previewOut.data, tables(state.film, state.strength));
        vctx.putImageData(state.previewOut, 0, 0);
      }
      caption();
    });
  }

  function label(film) {
    return film.b + ' ' + film.n;
  }

  function caption() {
    var c = $('caption');
    c.hidden = !state.previewSrc;
    if (state.comparing || !state.film) c.textContent = '원본';
    else {
      var n = state.picked.length, k = state.picked.indexOf(state.film);
      c.textContent = label(state.film) + (state.strength < 100 ? ' · ' + state.strength + '%' : '') +
        (n > 1 && k >= 0 ? ' · ' + (k + 1) + '/' + n : '');
    }
  }

  // ---------------------------------------------------------------- film list

  // Brands listed here come first, in this order; the rest keep their films.js order.
  var BRAND_ORDER = ['Kodak', 'Fujifilm', 'Cine', 'Moods', 'Agfa', 'Polaroid', 'Rollei', 'More film', 'Ilford', 'Spektrafilm'];
  var brands = [];
  FILMS.forEach(function (f) { if (brands.indexOf(f.b) < 0) brands.push(f.b); });
  brands = BRAND_ORDER.filter(function (b) { return brands.indexOf(b) >= 0; })
    .concat(brands.filter(function (b) { return BRAND_ORDER.indexOf(b) < 0; }));
  FILMS = brands.reduce(function (out, b) {
    return out.concat(FILMS.filter(function (f) { return f.b === b; }));
  }, []);

  function buildBrands() {
    var box = $('brands');
    box.textContent = '';
    [ALL].concat(brands).forEach(function (b) {
      var n = b === ALL ? FILMS.length : FILMS.filter(function (f) { return f.b === b; }).length;
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'chip' + (b === state.brand ? ' on' : '');
      el.appendChild(document.createTextNode(b));
      var cnt = document.createElement('b');
      cnt.textContent = n;
      el.appendChild(cnt);
      el.onclick = function () { state.brand = b; buildBrands(); buildGrid(); };
      box.appendChild(el);
    });
  }

  var thumbJob = 0;

  function buildGrid() {
    var q = state.query.trim().toLowerCase();
    state.list = FILMS.filter(function (f) {
      if (state.brand !== ALL && f.b !== state.brand) return false;
      return !q || (f.n + ' ' + f.b + ' ' + f.k).toLowerCase().indexOf(q) >= 0;
    });
    var grid = $('films');
    grid.textContent = '';
    var items = [null].concat(state.list);
    var canvases = [];
    items.forEach(function (f) {
      var el = document.createElement('button');
      el.type = 'button';
      el.className = 'film';
      var c = canvas(state.thumbSrc.width, state.thumbSrc.height);
      var badge = document.createElement('span');
      badge.className = 'badge';
      var name = document.createElement('span');
      name.className = 'name';
      name.textContent = f ? f.n : '원본 (필름 없음)';
      var meta = document.createElement('span');
      meta.className = 'meta';
      meta.textContent = f ? f.b + (f.k ? ' · ' + f.k : '') : '보정 없음';
      el.title = f ? label(f) : '원본';
      el.appendChild(c);
      el.appendChild(name);
      el.appendChild(meta);
      el.appendChild(badge);
      el.onclick = function (e) { pick(f, e); };
      el._film = f;
      el._badge = badge;
      grid.appendChild(el);
      canvases.push([c, f]);
    });
    refresh();
    // thumbnails are drawn a few at a time so the page stays responsive
    var job = ++thumbJob, src = state.thumbSrc, i = 0;
    var out = new ImageData(src.width, src.height);
    (function step() {
      if (job !== thumbJob) return;
      var end = Math.min(i + 16, canvases.length);
      for (; i < end; i++) {
        var c = canvases[i][0], f = canvases[i][1];
        if (f) {
          apply(src.data, out.data, tables(f, 100));
          c.getContext('2d').putImageData(out, 0, 0);
        } else {
          c.getContext('2d').putImageData(src, 0, 0);
        }
      }
      if (i < canvases.length) requestAnimationFrame(step);
    })();
  }

  var anchor = null;   // last film clicked without Shift: one end of a Shift+click range

  /** Click on a thumbnail. Plain click picks only f; Ctrl/Cmd+click (or 여러 장 선택) adds or removes f;
   *  Shift+click picks every film between the anchor and f. The original (f = null) clears the picks. */
  function pick(f, e) {
    var add = state.multi || !!(e && (e.ctrlKey || e.metaKey));
    if (!f) { state.picked = []; anchor = null; show(null); return; }
    var a = anchor ? state.list.indexOf(anchor) : -1;
    if (e && e.shiftKey && a >= 0) {
      var b = state.list.indexOf(f);
      if (!add) state.picked = [];
      state.list.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(function (x) {
        if (state.picked.indexOf(x) < 0) state.picked.push(x);
      });
      show(f);
      return;
    }
    anchor = f;
    var i = state.picked.indexOf(f);
    if (!add) {
      state.picked = [f];
      show(f);
    } else if (i < 0) {
      state.picked.push(f);
      show(f);
    } else {
      state.picked.splice(i, 1);
      show(state.film !== f ? state.film : state.picked[Math.min(i, state.picked.length - 1)] || null);
    }
  }

  /** Shows f in the preview without changing the picks. */
  function show(f) {
    state.film = f;
    refresh();
    Array.prototype.forEach.call($('films').children, function (el) {
      if (el._film === f) el.scrollIntoView({ block: 'nearest' });
    });
    render();
  }

  /** Brings the grid highlights, badges and the save button up to date with state.picked. */
  function refresh() {
    var n = state.picked.length, many = n > 1;
    Array.prototype.forEach.call($('films').children, function (el) {
      var f = el._film, k = f ? state.picked.indexOf(f) : -1;
      el.classList.toggle('on', f ? k >= 0 : n === 0);
      el.classList.toggle('cur', many && f === state.film);
      el._badge.textContent = many && k >= 0 ? k + 1 : '';
    });
    var save = $('save');
    save.disabled = !state.image || !n;
    save.textContent = many ? '저장 (' + n + '장)' : '저장';
    $('pickInfo').textContent = many ? n + '장 선택됨' : '';
    $('clearPick').hidden = !many;
  }

  /** Arrow keys: with several films picked, step through the picked ones; otherwise move through the list. */
  function step(d) {
    if (state.picked.length > 1) {
      var k = state.picked.indexOf(state.film);
      show(state.picked[k < 0 ? 0 : (k + d + state.picked.length) % state.picked.length]);
      return;
    }
    var items = [null].concat(state.list);
    var i = items.indexOf(state.film);
    if (i < 0) i = 0;
    var f = items[Math.max(0, Math.min(items.length - 1, i + d))];
    state.picked = f ? [f] : [];
    anchor = f;
    show(f);
  }

  // ---------------------------------------------------------------- open / save

  async function open(file) {
    if (!file) return;
    var img;
    try {
      img = await decode(file);
    } catch (e) {
      alert('이 사진을 열 수 없습니다.\n이 브라우저가 읽지 못하는 형식일 수 있습니다 (예: HEIC, RAW). JPG나 PNG로 바꿔서 열어 주세요.');
      return;
    }
    if (state.image && state.image.src) URL.revokeObjectURL(state.image.src);
    state.image = img;
    state.base = file.name ? file.name.replace(/\.[^.]+$/, '') : 'photo';
    state.previewSrc = pixels(img, PREVIEW_MAX);
    state.previewOut = new ImageData(state.previewSrc.width, state.previewSrc.height);
    state.thumbSrc = pixels(img, THUMB_MAX);
    view.width = state.previewSrc.width;
    view.height = state.previewSrc.height;
    view.hidden = false;
    $('empty').hidden = true;
    $('compare').disabled = false;
    var s = sizeOf(img);
    document.title = state.base + ' (' + s.w + '×' + s.h + ') · FilmSim Web';
    buildGrid();
    render();
  }

  function safe(name) {
    return name.replace(/[\\/:*?"<>|]/g, '-').trim();
  }

  function pause(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  function download(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
  }

  var saving = false;

  /** Writes one full-size JPEG per picked film, in the order they were picked. */
  async function save() {
    var films = state.picked.slice(), strength = state.strength;
    if (!state.image || !films.length || saving) return;
    saving = true;
    var busy = $('busy');
    busy.textContent = '저장하는 중…';
    busy.hidden = false;
    try {
      await pause(30);   // let the "saving" overlay paint before the long full-size pass
      var s = sizeOf(state.image), c = canvas(s.w, s.h);
      var x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(state.image, 0, 0);
      var src = x.getImageData(0, 0, s.w, s.h);
      // one film: work in place to keep memory low; several: keep the original pixels for every pass
      var out = films.length > 1 ? x.createImageData(s.w, s.h) : src;
      for (var i = 0; i < films.length; i++) {
        if (films.length > 1) { busy.textContent = '저장하는 중… ' + (i + 1) + ' / ' + films.length; await pause(30); }
        apply(src.data, out.data, tables(films[i], strength));
        x.putImageData(out, 0, 0);
        var blob = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.92); });
        if (!blob) { alert('저장하지 못했습니다. 사진이 이 브라우저에서 다루기에 너무 클 수 있습니다.'); return; }
        download(blob, safe(state.base + '_' + label(films[i]) + (strength < 100 ? ' ' + strength + '%' : '')) + '.jpg');
        if (i < films.length - 1) await pause(400);   // browsers drop downloads fired too close together
      }
    } catch (e) {
      alert('저장하지 못했습니다: ' + e.message);
    } finally {
      busy.hidden = true;
      saving = false;
    }
  }

  // ---------------------------------------------------------------- wiring

  function compare(on) {
    if (!state.previewSrc || state.comparing === on) return;
    state.comparing = on;
    $('compare').classList.toggle('active', on);
    render();
  }

  $('file').addEventListener('change', function (e) { open(e.target.files[0]); e.target.value = ''; });
  $('save').addEventListener('click', save);

  var cmp = $('compare');
  ['pointerdown'].forEach(function (t) { cmp.addEventListener(t, function () { compare(true); }); view.addEventListener(t, function () { compare(true); }); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) {
    cmp.addEventListener(t, function () { compare(false); });
    view.addEventListener(t, function () { compare(false); });
  });

  $('strength').addEventListener('input', function (e) {
    state.strength = +e.target.value;
    $('strengthOut').textContent = state.strength + '%';
    render();
  });

  $('search').addEventListener('input', function (e) { state.query = e.target.value; buildGrid(); });

  $('multi').addEventListener('click', function () {
    state.multi = !state.multi;
    this.classList.toggle('on', state.multi);
    this.setAttribute('aria-pressed', state.multi);
  });
  // keeps only the film in the preview
  $('clearPick').addEventListener('click', function () {
    state.picked = state.film ? [state.film] : [];
    anchor = state.film;
    refresh();
    render();
  });

  document.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { step(1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { step(-1); e.preventDefault(); }
    else if (e.key === ' ') { compare(true); e.preventDefault(); }
  });
  document.addEventListener('keyup', function (e) { if (e.key === ' ') compare(false); });

  var stage = $('stage');
  ['dragenter', 'dragover'].forEach(function (t) {
    window.addEventListener(t, function (e) { e.preventDefault(); stage.classList.add('drag'); });
  });
  ['dragleave', 'drop'].forEach(function (t) {
    window.addEventListener(t, function (e) { e.preventDefault(); if (t === 'drop' || !e.relatedTarget) stage.classList.remove('drag'); });
  });
  window.addEventListener('drop', function (e) {
    var f = e.dataTransfer && e.dataTransfer.files[0];
    if (f) open(f);
  });
  window.addEventListener('paste', function (e) {
    var items = (e.clipboardData && e.clipboardData.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image/') === 0) { open(items[i].getAsFile()); break; }
    }
  });

  if (!FILMS.length) {
    $('empty').innerHTML = '<p class="big">films.js를 불러오지 못했습니다</p><p>index.html과 같은 폴더에 films.js가 있어야 합니다.</p>';
    return;
  }
  state.thumbSrc = chart();
  buildBrands();
  buildGrid();
})();
