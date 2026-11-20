// FilmSim Web: applies the camera app's film looks to a photo in the browser.
// The look maths is a straight port of app/src/com/filmsim/app/FilmLook.java (tone curve, then 3x3 matrix);
// Lightroom looks (lr.js) use their 3D RGB table instead.
(function () {
  'use strict';

  var FILMS = (window.FILMS || []).concat(window.LR_FILMS || []);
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

  // ---------------------------------------------------------------- Lightroom looks (3D RGB table)
  // Looks from LR/*.xmp (lr.js): a d x d x d table in ProPhoto RGB with gamma 1.8, applied as Camera Raw does:
  // the sRGB photo is moved into the table's space, looked up with tetrahedral interpolation,
  // blended with its input by the strength (Camera Raw's Amount), clipped and moved back to sRGB.

  function mul3(a, b) {
    var o = [];
    for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) o.push(a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j]);
    return o;
  }

  function inv3(m) {
    var a = m[4] * m[8] - m[5] * m[7], b = m[5] * m[6] - m[3] * m[8], c = m[3] * m[7] - m[4] * m[6];
    var det = m[0] * a + m[1] * b + m[2] * c;
    return [a, m[2] * m[7] - m[1] * m[8], m[1] * m[5] - m[2] * m[4],
      b, m[0] * m[8] - m[2] * m[6], m[2] * m[3] - m[0] * m[5],
      c, m[1] * m[6] - m[0] * m[7], m[0] * m[4] - m[1] * m[3]].map(function (v) { return v / det; });
  }

  // linear sRGB (Bradford-adapted to D50) and linear ProPhoto RGB to XYZ D50
  var SRGB_XYZ = [0.4360747, 0.3850649, 0.1430804, 0.2225045, 0.7168786, 0.0606169, 0.0139322, 0.0971045, 0.7141733];
  var PRO_XYZ = [0.7976749, 0.1351917, 0.0313534, 0.2880402, 0.7118741, 0.0000857, 0, 0, 0.8252100];
  var TO_PRO = mul3(inv3(PRO_XYZ), SRGB_XYZ), TO_SRGB = mul3(inv3(SRGB_XYZ), PRO_XYZ);

  /** ProPhoto gamma 1.8 encoding with Camera Raw's toe: a cubic from slope 32 at 0 into the power curve. */
  function gamma18(x) {
    var x1 = 8.2118790552e-4, y1 = 0.019310851, s0 = 32, s1 = 13.064306598;
    if (x > x1) return Math.pow(x, 1 / 1.8);
    var b = x / x1, c = 1 - b;
    return s0 * x1 * b * c * c + (y1 * (2 - b + c) - s1 * x1 * c) * b * b;
  }

  var LUT_N = 65536;   // 1D lookups are indexed by value * LUT_N, rounded
  var lin8 = null, toGamma, fromGamma, toSrgb8;

  /** 1D tables for the sRGB and gamma 1.8 encodings, made on first use. */
  function lutCurves() {
    if (lin8) return;
    lin8 = new Float64Array(256);
    for (var i = 0; i < 256; i++) {
      var v = i / 255;
      lin8[i] = v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    toGamma = new Float64Array(LUT_N + 1);
    fromGamma = new Float64Array(LUT_N + 1);
    toSrgb8 = new Uint8Array(LUT_N + 1);
    for (i = 0; i <= LUT_N; i++) {
      var x = i / LUT_N;
      toGamma[i] = gamma18(x);
      toSrgb8[i] = Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
    }
    // fromGamma inverts gamma18; below the toe it is found by bisection
    var y1 = gamma18(8.2118790552e-4);
    for (i = 0; i <= LUT_N; i++) {
      var y = i / LUT_N;
      if (y > y1) { fromGamma[i] = Math.pow(y, 1.8); continue; }
      var lo = 0, hi = 8.2118790552e-4;
      for (var k = 0; k < 40; k++) { var mid = (lo + hi) / 2; if (gamma18(mid) < y) lo = mid; else hi = mid; }
      fromGamma[i] = (lo + hi) / 2;
    }
  }

  var luts = new Map();

  /** The film's table as 0..1 floats: entry ((r * d + g) * d + b) * 3 + channel. */
  function lutOf(film) {
    var t = luts.get(film);
    if (!t) {
      var bin = atob(film.t);
      t = new Float32Array(bin.length / 2);
      for (var i = 0; i < t.length; i++) t[i] = (bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8)) / 65535;
      luts.set(film, t);
    }
    return t;
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /** src and dst are RGBA byte arrays (may be the same one). */
  function applyLut(src, dst, film, strength) {
    lutCurves();
    var a = Math.max(0, Math.min(100, strength)) / 100;
    var T = lutOf(film), d = film.d, n1 = d - 1, sr = d * d * 3, sg = d * 3;
    var M = TO_PRO, N = TO_SRGB, G = toGamma, F = fromGamma, S = toSrgb8, L = lin8;
    var out = [0, 0, 0];
    for (var p = 0, n = src.length; p < n; p += 4) {
      var lr = L[src[p]], lg = L[src[p + 1]], lb = L[src[p + 2]];
      var r = G[(clamp01(M[0] * lr + M[1] * lg + M[2] * lb) * LUT_N + 0.5) | 0];
      var g = G[(clamp01(M[3] * lr + M[4] * lg + M[5] * lb) * LUT_N + 0.5) | 0];
      var b = G[(clamp01(M[6] * lr + M[7] * lg + M[8] * lb) * LUT_N + 0.5) | 0];
      // tetrahedral interpolation between the 8 grid points around (r, g, b)
      var x = r * n1, y = g * n1, z = b * n1;
      var i = x < n1 ? x | 0 : n1 - 1, j = y < n1 ? y | 0 : n1 - 1, k = z < n1 ? z | 0 : n1 - 1;
      var fx = x - i, fy = y - j, fz = z - k;
      var c0 = i * sr + j * sg + k * 3, c1, c2, w0, w1, w2;
      // walk from the corner c0 to the far corner c0 + sr + sg + 3 along the axes in order of their fractions
      if (fx >= fy) {
        if (fy >= fz) { c1 = c0 + sr; c2 = c1 + sg; w0 = fx; w1 = fy; w2 = fz; }
        else if (fx >= fz) { c1 = c0 + sr; c2 = c1 + 3; w0 = fx; w1 = fz; w2 = fy; }
        else { c1 = c0 + 3; c2 = c1 + sr; w0 = fz; w1 = fx; w2 = fy; }
      } else if (fz > fy) { c1 = c0 + 3; c2 = c1 + sg; w0 = fz; w1 = fy; w2 = fx; }
      else if (fz > fx) { c1 = c0 + sg; c2 = c1 + 3; w0 = fy; w1 = fz; w2 = fx; }
      else { c1 = c0 + sg; c2 = c1 + sr; w0 = fy; w1 = fx; w2 = fz; }
      var c3 = c0 + sr + sg + 3;
      for (var ch = 0; ch < 3; ch++) {
        var v0 = T[c0 + ch], v1 = T[c1 + ch], v2 = T[c2 + ch];
        out[ch] = v0 + w0 * (v1 - v0) + w1 * (v2 - v1) + w2 * (T[c3 + ch] - v2);
      }
      // strength blends in the table's space; the result is clipped to it, then decoded
      r = F[(clamp01(r + a * (out[0] - r)) * LUT_N + 0.5) | 0];
      g = F[(clamp01(g + a * (out[1] - g)) * LUT_N + 0.5) | 0];
      b = F[(clamp01(b + a * (out[2] - b)) * LUT_N + 0.5) | 0];
      dst[p] = S[(clamp01(N[0] * r + N[1] * g + N[2] * b) * LUT_N + 0.5) | 0];
      dst[p + 1] = S[(clamp01(N[3] * r + N[4] * g + N[5] * b) * LUT_N + 0.5) | 0];
      dst[p + 2] = S[(clamp01(N[6] * r + N[7] * g + N[8] * b) * LUT_N + 0.5) | 0];
      dst[p + 3] = 255;
    }
  }

  /** Applies any film: the FilmLook curve and matrix, or a Lightroom table. */
  function paint(src, dst, film, strength) {
    if (film.t) applyLut(src, dst, film, strength);
    else apply(src, dst, tables(film, strength));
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
        paint(state.previewSrc.data, state.previewOut.data, state.film, state.strength);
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
  var BRAND_ORDER = ['Lightroom', 'Kodak', 'Fujifilm', 'Cine', 'Moods', 'Agfa', 'Polaroid', 'Rollei', 'More film', 'Ilford', 'Spektrafilm'];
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
          paint(src.data, out.data, f, 100);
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

  /** Develops a Sony ARW file (raw.js) into a full-size canvas. Falls back to the JPEG preview inside the file. */
  async function openRaw(file) {
    var busy = $('busy');
    busy.textContent = 'RAW 여는 중…';
    busy.hidden = false;
    try {
      await pause(30);   // let the overlay paint before the long decode
      var info = window.SonyRaw.open(await file.arrayBuffer());
      var prev = null;
      if (info.preview) {
        try { prev = await decode(new Blob([info.preview], { type: 'image/jpeg' })); } catch (e) { prev = null; }
      }
      if (info.supported) {
        try {
          // the camera's preview sets the tones (see raw.js)
          var out = info.develop(prev ? pixels(prev, 1024) : null);
          var c = canvas(out.width, out.height);
          c.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0);
          if (prev) URL.revokeObjectURL(prev.src);
          return c;
        } catch (e) {
          console.warn('raw develop failed', e);
        }
      }
      if (prev) {
        var s = sizeOf(prev);
        alert('이 RAW 파일의 원본 데이터는 읽지 못해, 파일에 들어 있는 미리보기(' + s.w + '×' + s.h + ')로 엽니다.');
        return prev;
      }
    } catch (e) {
      console.warn('raw open failed', e);
    } finally {
      busy.hidden = true;
    }
    return null;
  }

  async function open(file) {
    if (!file) return;
    var img = null;
    if (window.SonyRaw && window.SonyRaw.isRaw(file.name)) {
      img = await openRaw(file);
      if (!img) { alert('이 RAW 파일을 열 수 없습니다.\nSony ARW 파일만 열 수 있습니다. 다른 RAW는 JPG로 바꿔서 열어 주세요.'); return; }
    } else {
      try {
        img = await decode(file);
      } catch (e) {
        alert('이 사진을 열 수 없습니다.\n이 브라우저가 읽지 못하는 형식일 수 있습니다 (예: HEIC, Sony 외 RAW). JPG나 PNG로 바꿔서 열어 주세요.');
        return;
      }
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
        paint(src.data, out.data, films[i], strength);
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
