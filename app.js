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
    adj: null,           // Lightroom panel and tone curve (Lightroom looks only), set up by adjZero() below
    brand: ALL,
    query: '',
    image: null,         // decoded full-size image (EXIF orientation applied by the browser)
    base: '',            // original file name without extension
    previewSrc: null,    // ImageData of the preview, untouched
    previewOut: null,    // ImageData the look is written into
    thumbSrc: null,      // ImageData for thumbnails (photo, or the built-in chart)
    comparing: false,
    peeking: false,      // 폴더 일괄 저장 is showing its finished photos in the preview (render() keeps off)
    list: []           // films shown in the grid, in order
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
  // Looks from LR/*.xmp (lr.js): a d x d x d table in ProPhoto RGB with gamma 1.8, applied as the former WEB look
  // preview page did: the table is rounded to 8 bits, the sRGB photo is moved into the table's space
  // (a plain 1/1.8 power, no toe), looked up with trilinear interpolation, blended with its input by the strength
  // (Camera Raw's Amount), clipped and moved back to sRGB.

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
      toGamma[i] = Math.pow(x, 1 / 1.8);
      fromGamma[i] = Math.pow(x, 1.8);
      toSrgb8[i] = Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055));
    }
  }

  var luts = new Map();

  /** The film's table rounded to 8 bits, as 0..1 floats: entry ((r * d + g) * d + b) * 3 + channel. */
  function lutOf(film) {
    var t = luts.get(film);
    if (!t) {
      var bin = atob(film.t);
      t = new Float32Array(bin.length / 2);
      for (var i = 0; i < t.length; i++) {
        var v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
        t[i] = Math.floor((v * 255 + 32767) / 65535) / 255;
      }
      luts.set(film, t);
    }
    return t;
  }

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  /** out[o..o+2] = the table at (r, g, b) in its own space, by trilinear interpolation between the 8 grid points around it. */
  function lookup(T, d, r, g, b, out, o) {
    var n1 = d - 1, sr = d * d * 3, sg = d * 3;
    var x = r * n1, y = g * n1, z = b * n1;
    var i = x < n1 ? x | 0 : n1 - 1, j = y < n1 ? y | 0 : n1 - 1, k = z < n1 ? z | 0 : n1 - 1;
    var fx = x - i, fy = y - j, fz = z - k, ex = 1 - fx, ey = 1 - fy, ez = 1 - fz;
    var w000 = ex * ey * ez, w001 = ex * ey * fz, w010 = ex * fy * ez, w011 = ex * fy * fz;
    var w100 = fx * ey * ez, w101 = fx * ey * fz, w110 = fx * fy * ez, w111 = fx * fy * fz;
    var c000 = i * sr + j * sg + k * 3, c010 = c000 + sg, c100 = c000 + sr, c110 = c100 + sg;
    for (var ch = 0; ch < 3; ch++) {
      out[o + ch] = w000 * T[c000 + ch] + w001 * T[c000 + 3 + ch] + w010 * T[c010 + ch] + w011 * T[c010 + 3 + ch] +
        w100 * T[c100 + ch] + w101 * T[c100 + 3 + ch] + w110 * T[c110 + ch] + w111 * T[c110 + 3 + ch];
    }
  }

  // Noise guard. Some tables fall steeply in places: Ricoh Positive Film, M9 Standard and CLASSIC CHROME drop red and
  // green by ~5 levels per level of blue just below ProPhoto's top blue, which is where a clear sky in an sRGB photo
  // sits. A photo's small wobbles (JPEG blocks, noise, 8-bit steps) then come out several times larger as blotches.
  // So the table is read at an edge-aware smoothed copy of the photo (GUARD_R pixels each way, along rows then
  // columns, weighted by how close each neighbour is to the pixel), and the table's answer to the pixel's own
  // difference from that copy is scaled down to at most GUARD_GAIN times that difference. Where the table is not that
  // steep the answer is the table at the pixel itself, exactly as without the guard; grey tables stay grey.
  var GUARD_R = 12;       // smoothing reach, pixels
  var GUARD_SIGMA = 5;    // 8-bit difference (largest channel) at which a neighbour's weight falls to 1/e
  var GUARD_GAIN = 1;     // largest table response to a pixel's difference from the smoothed copy
  var GUARD_STRIP = 64;   // rows per pass; GUARD_R more above and below are read
  var guardW = null;

  /** The tables and numbers lutRows needs, apart from the film's own (T, d, a); made fresh on each call. */
  function lutBase() {
    lutCurves();
    if (!guardW) {
      guardW = new Float64Array(256);
      for (var i = 0; i < 256; i++) guardW[i] = i > 3 * GUARD_SIGMA ? 0 : Math.exp(-(i / GUARD_SIGMA) * (i / GUARD_SIGMA));
    }
    adjCurves();
    return { M: TO_PRO, N: TO_SRGB, G: toGamma, F: fromGamma, S: toSrgb8, L: lin8, GW: guardW,
      R: GUARD_R, gain: GUARD_GAIN, n: LUT_N, strip: GUARD_STRIP, E: adjEnc, D: adjDec, PY: ADJ_PY };
  }

  /** lutBase() with the film's table, its size, the strength (0..2) and the Lightroom panel (adj may be left out). */
  function lutContext(film, strength, adj) {
    var c = lutBase(), on = adjActive(adj);
    c.T = lutOf(film);
    c.d = film.d;
    c.a = strengthOf(film, strength) / 100;
    c.on = on;
    c.WB = on ? wbGains(adj) : null;
    c.Y = on ? adjTone(adj) : null;
    c.col = on && (adj.vibrance !== 0 || adj.saturation !== 0);
    c.v = c.col ? adj.vibrance / 100 : 0;
    c.u = c.col ? adj.saturation / 100 : 0;
    c.C = on ? curveTables(adj.curve) : null;
    return c;
  }

  /** src and dst are RGBA byte arrays w pixels wide (may be the same one). */
  function applyLut(src, dst, w, film, strength, adj) {
    var h = src.length / 4 / w;
    lutRows(src, dst, w, h, 0, h, lutContext(film, strength, adj));
  }

  // The Lightroom panel (색온도 … 채도) and the tone curve, as on the "Lightroom 프로필 색 변환 원리" page: Lightroom
  // looks only, after the strength blend, on linear ProPhoto, before sRGB, in Lightroom's order. White balance: channel
  // gains that keep grey's luminance. Exposure and five tone curves shape the luminance on a perceptual scale
  // (Y^(1/2.2)) and scale all three channels alike, so hues stay. Vibrance and saturation push the channels away from
  // the luminance, vibrance less for colours already saturated. Last, the point curves (RGB, then each channel) on the
  // channels encoded with the sRGB curve. All at 0 and straight curves: the step is skipped, the look is as without it.
  var ADJ_KEYS = ['temp', 'tint', 'exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'vibrance', 'saturation'];
  var ADJ_NAMES = { temp: '색온도', tint: '색조', exposure: '노출', contrast: '대비', highlights: '밝은 영역',
    shadows: '어두운 영역', whites: '흰색 계열', blacks: '검정 계열', vibrance: '생동감', saturation: '채도' };
  var TONE_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'];
  var CURVE_CH = ['rgb', 'r', 'g', 'b'];
  var CURVE_PRESET = {   // 0..255; med and strong are Lightroom's point curves of the same names
    med: [[0, 0], [32, 22], [64, 56], [128, 128], [192, 196], [255, 255]],
    strong: [[0, 0], [32, 16], [64, 50], [128, 128], [192, 202], [255, 255]],
    invMed: [[0, 0], [32, 42], [64, 72], [128, 128], [192, 188], [255, 255]],      // med mirrored about the diagonal
    invStrong: [[0, 0], [32, 48], [64, 78], [128, 128], [192, 182], [255, 255]],   // strong mirrored about the diagonal
    s: [[0, 0], [64, 40], [128, 128], [192, 216], [255, 255]],      // S: shadows down, highlights up (more contrast)
    invS: [[0, 0], [64, 88], [128, 128], [192, 168], [255, 255]]    // inverse S: shadows up, highlights down (less)
  };
  var CURVE_N = 4096;    // samples of a point curve
  var ADJ_G = 2.2, ADJ_MID = Math.pow(0.18, 1 / ADJ_G);
  var ADJ_PY = [PRO_XYZ[3], PRO_XYZ[4], PRO_XYZ[5]];   // luminance of linear ProPhoto
  var adjEnc = null, adjDec = null, toneKey = '', toneY = null, curveKey = '', curveT = null;

  /** Every slider at 0 and straight curves. */
  function adjZero() {
    var o = { curve: {} };
    ADJ_KEYS.forEach(function (k) { o[k] = 0; });
    CURVE_CH.forEach(function (c) { o.curve[c] = [[0, 0], [1, 1]]; });
    return o;
  }

  function isLinear(p) { return p.length === 2 && p[0][0] === 0 && p[0][1] === 0 && p[1][0] === 1 && p[1][1] === 1; }

  function curveActive(curve) {
    return !!curve && CURVE_CH.some(function (c) { return !isLinear(curve[c]); });
  }

  function slidersActive(adj) {
    return !!adj && ADJ_KEYS.some(function (k) { return adj[k] !== 0; });
  }

  function adjActive(adj) {
    return slidersActive(adj) || !!adj && curveActive(adj.curve);
  }

  /** The perceptual encode/decode tables x^(1/2.2) and x^2.2, made on first use. */
  function adjCurves() {
    if (adjEnc) return;
    adjEnc = new Float64Array(LUT_N + 1);
    adjDec = new Float64Array(LUT_N + 1);
    for (var i = 0; i <= LUT_N; i++) {
      var x = i / LUT_N;
      adjEnc[i] = Math.pow(x, 1 / ADJ_G);
      adjDec[i] = Math.pow(x, ADJ_G);
    }
  }

  /** Contrast, highlights, shadows, whites and blacks on the perceptual luminance l (0..1). Black and white stay put
   *  (but whites up pushes the top to 1, blacks down the bottom to 0). */
  function toneCurve(adj, l) {
    var c = adj.contrast / 100, h = adj.highlights / 100, s = adj.shadows / 100, w = adj.whites / 100, k = adj.blacks / 100;
    l = l + c * 1.8 * (l - ADJ_MID) * l * (1 - l);
    l = l + h * 0.8 * l * l * (1 - l);
    l = l + s * 0.8 * l * (1 - l) * (1 - l);
    l = l + w * 0.95 * Math.pow(l, 4) * (1 - l);
    if (w > 0) l += w * 0.03 * Math.pow(l, 6);
    l = clamp01(l);
    l = l + k * 0.95 * l * Math.pow(1 - l, 4);
    if (k < 0) l -= -k * 0.03 * Math.pow(1 - l, 6);
    return clamp01(l);
  }

  /** The luminance curve Y -> Y' (LUT_N + 1 entries: exposure, then the five tone curves), or null when those six
   *  sliders are all 0. The last one is kept, so the same settings give the same array (the workers get it only when
   *  it changes). */
  function adjTone(adj) {
    if (!TONE_KEYS.some(function (k) { return adj[k] !== 0; })) return null;
    var key = TONE_KEYS.map(function (k) { return adj[k]; }).join('|');
    if (key !== toneKey) {
      var ev = Math.pow(2, adj.exposure);
      toneY = new Float64Array(LUT_N + 1);
      for (var i = 0; i <= LUT_N; i++) {
        var x = i / LUT_N * ev;
        toneY[i] = Math.pow(toneCurve(adj, x >= 1 ? 1 : Math.pow(x, 1 / ADJ_G)), ADJ_G);
      }
      toneKey = key;
    }
    return toneY;
  }

  /** White-balance gains for R, G, B that keep grey's luminance, or null with temperature and tint at 0. */
  function wbGains(adj) {
    if (adj.temp === 0 && adj.tint === 0) return null;
    var t = adj.temp / 100, n = adj.tint / 100, P = ADJ_PY;
    var g0 = Math.pow(2, 0.4 * t + 0.15 * n), g1 = Math.pow(2, -0.3 * n), g2 = Math.pow(2, -0.4 * t + 0.15 * n);
    var gy = P[0] * g0 + P[1] * g1 + P[2] * g2;
    return [g0 / gy, g1 / gy, g2 / gy];
  }

  /** Monotone cubic (Fritsch-Carlson) through points [[x, y], ...] sorted by x; flat outside the end points. */
  function spline(p) {
    var n = p.length, xs = p.map(function (q) { return q[0]; }), ys = p.map(function (q) { return q[1]; }), m = [], t = [], k;
    for (k = 0; k < n - 1; k++) m[k] = (ys[k + 1] - ys[k]) / (xs[k + 1] - xs[k]);
    t[0] = m[0]; t[n - 1] = m[n - 2];
    for (k = 1; k < n - 1; k++) t[k] = m[k - 1] * m[k] <= 0 ? 0 : (m[k - 1] + m[k]) / 2;
    for (k = 0; k < n - 1; k++) {
      if (m[k] === 0) { t[k] = 0; t[k + 1] = 0; continue; }
      var a = t[k] / m[k], b = t[k + 1] / m[k], h = a * a + b * b;
      if (h > 9) { var tau = 3 / Math.sqrt(h); t[k] = tau * a * m[k]; t[k + 1] = tau * b * m[k]; }
    }
    return function (x) {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      var j = 0;
      while (x > xs[j + 1]) j++;
      var hh = xs[j + 1] - xs[j], s = (x - xs[j]) / hh, s2 = s * s, s3 = s2 * s;
      return (2 * s3 - 3 * s2 + 1) * ys[j] + (s3 - 2 * s2 + s) * hh * t[j] + (3 * s2 - 2 * s3) * ys[j + 1] + (s3 - s2) * hh * t[j + 1];
    };
  }

  function sampleCurve(p) {
    var f = spline(p), o = new Float64Array(CURVE_N + 1);
    for (var i = 0; i <= CURVE_N; i++) o[i] = clamp01(f(i / CURVE_N));
    return o;
  }

  function lerpCurve(a, e) {
    var x = e * CURVE_N, i = x | 0;
    return i >= CURVE_N ? a[CURVE_N] : a[i] + (x - i) * (a[i + 1] - a[i]);
  }

  function srgbEnc(x) { return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055; }
  function srgbDec(e) { return e <= 0.04045 ? e / 12.92 : Math.pow((e + 0.055) / 1.055, 2.4); }

  /** Linear -> linear tables (LUT_N + 1 entries) for R, G, B: the RGB curve, then the channel's own, on the sRGB-encoded
   *  value. null when every curve is straight, and null in place of a channel whose curves are both straight. The last
   *  one is kept, like adjTone(). */
  function curveTables(curve) {
    if (!curveActive(curve)) return null;
    var key = JSON.stringify(curve);
    if (key !== curveKey) {
      var M = isLinear(curve.rgb) ? null : sampleCurve(curve.rgb);
      curveT = ['r', 'g', 'b'].map(function (ch) {
        var Cc = isLinear(curve[ch]) ? null : sampleCurve(curve[ch]);
        if (!M && !Cc) return null;
        var T = new Float64Array(LUT_N + 1);
        for (var i = 0; i <= LUT_N; i++) {
          var e = srgbEnc(i / LUT_N);
          if (M) e = lerpCurve(M, e);
          if (Cc) e = lerpCurve(Cc, e);
          T[i] = srgbDec(e);
        }
        return T;
      });
      curveKey = key;
    }
    return curveT;
  }

  /** px = linear ProPhoto (r, g, b), through the Lightroom panel and the tone curve in place, clipped to 0..1. Uses
   *  nothing from outside but clamp01 (and from c: WB gains or null, Y tone table or null, col with v vibrance and
   *  u saturation (-1..1), C curve tables or null, E/D perceptual tables, PY luminance, n table size). */
  function adjustPixel(px, c) {
    var r = px[0], g = px[1], b = px[2], N = c.n, P = c.PY, W = c.WB, Y = c.Y, C = c.C;
    if (W) { r *= W[0]; g *= W[1]; b *= W[2]; }
    if (Y) {
      var y = P[0] * r + P[1] * g + P[2] * b;
      if (y > 1e-7) {
        var x = (y < 1 ? y : 1) * N, i = x | 0;
        if (i >= N) i = N - 1;
        var t = (Y[i] + (x - i) * (Y[i + 1] - Y[i])) / y;
        r *= t; g *= t; b *= t;
      }
    }
    r = clamp01(r); g = clamp01(g); b = clamp01(b);
    if (c.col) {
      var v = c.v, E = c.E, D = c.D;
      var e0 = E[(r * N + 0.5) | 0], e1 = E[(g * N + 0.5) | 0], e2 = E[(b * N + 0.5) | 0];
      var mx = Math.max(e0, e1, e2), mn = Math.min(e0, e1, e2), s = mx > 0 ? (mx - mn) / mx : 0;
      var f = (v > 0 ? 1 + 0.6 * v * (1 - s) : 1 + 0.9 * v) * (1 + c.u), yl = P[0] * e0 + P[1] * e1 + P[2] * e2;
      r = D[(clamp01(yl + f * (e0 - yl)) * N + 0.5) | 0];
      g = D[(clamp01(yl + f * (e1 - yl)) * N + 0.5) | 0];
      b = D[(clamp01(yl + f * (e2 - yl)) * N + 0.5) | 0];
    }
    if (C) {
      if (C[0]) r = C[0][(r * N + 0.5) | 0];
      if (C[1]) g = C[1][(g * N + 0.5) | 0];
      if (C[2]) b = C[2][(b * N + 0.5) | 0];
    }
    px[0] = r; px[1] = g; px[2] = b;
  }

  /** "+20", "-15", exposure "+0.50" */
  function fmtAdj(k, v) {
    return (v > 0 ? '+' : '') + (k === 'exposure' ? v.toFixed(2) : String(v));
  }

  /** " 대비+20 노출+0.50 톤커브" when adj changes a Lightroom film, for names and captions. */
  function adjTag(film, adj) {
    if (!film || !film.t || !adjActive(adj)) return '';
    var parts = ADJ_KEYS.filter(function (k) { return adj[k] !== 0; }).map(function (k) {
      return ADJ_NAMES[k].replace(/ /g, '') + fmtAdj(k, adj[k]);
    });
    if (curveActive(adj.curve)) parts.push('톤커브');
    return ' ' + parts.join(' ');
  }

  /** The look (with the guard) for rows y0..y1-1 of a photo w x h. src holds the photo's rows from max(0, y0 - c.R)
   *  on (at least up to y1 + c.R), dst gets rows y0..y1-1 from its start; both RGBA. With y0 = 0 they may be the
   *  same array. Uses nothing from outside but clamp01, lookup and adjustPixel, so it also runs in a worker (see
   *  lutWorker). */
  function lutRows(src, dst, w, h, y0, y1, c) {
    var T = c.T, d = c.d, a = c.a, M = c.M, N = c.N, G = c.G, F = c.F, S = c.S, L = c.L, GW = c.GW, R = c.R;
    var GAIN = c.gain, LUT_N = c.n, STRIP = c.strip, ADJ = c.on, px = new Float64Array(3);
    var base = Math.max(0, y0 - R), rows = STRIP + 2 * R;
    // the photo's pixels (8-bit, then in the table's space) for this strip and its margins; the 8-bit rows are kept
    // because dst may be src, so rows above the strip are already overwritten
    var orig = new Uint8Array(rows * w * 4), prev = new Uint8Array(rows * w * 4), prevTop = 0, prevEnd = 0;
    var P = new Float64Array(rows * w * 3), H = new Float64Array(rows * w * 3);
    var out = new Float64Array(6);
    for (var s0 = y0; s0 < y1; s0 += STRIP) {
      var s1 = Math.min(y1, s0 + STRIP), top = Math.max(0, s0 - R), end = Math.min(h, s1 + R);
      var t = orig; orig = prev; prev = t;
      for (var y = top; y < end; y++) {
        var from = y < prevEnd && y >= prevTop ? prev.subarray((y - prevTop) * w * 4, (y - prevTop + 1) * w * 4)
          : src.subarray((y - base) * w * 4, (y - base + 1) * w * 4);
        orig.set(from, (y - top) * w * 4);
      }
      prevTop = top; prevEnd = end;
      for (var p = 0, q = 0, n = (end - top) * w * 4; p < n; p += 4, q += 3) {
        var lr = L[orig[p]], lg = L[orig[p + 1]], lb = L[orig[p + 2]];
        P[q] = G[(clamp01(M[0] * lr + M[1] * lg + M[2] * lb) * LUT_N + 0.5) | 0];
        P[q + 1] = G[(clamp01(M[3] * lr + M[4] * lg + M[5] * lb) * LUT_N + 0.5) | 0];
        P[q + 2] = G[(clamp01(M[6] * lr + M[7] * lg + M[8] * lb) * LUT_N + 0.5) | 0];
      }
      // smoothed copy, along rows (strip and margins) into H
      for (y = top; y < end; y++) {
        var row = (y - top) * w;
        for (var x = 0; x < w; x++) {
          var cc = row + x, c4 = cc * 4, sw = 0, v0 = 0, v1 = 0, v2 = 0;
          var k0 = x < R ? -x : -R, k1 = x + R < w ? R : w - 1 - x;
          for (var k = k0; k <= k1; k++) {
            var e = (cc + k) * 4, f = (cc + k) * 3;
            var dr = orig[e] - orig[c4], dg = orig[e + 1] - orig[c4 + 1], db = orig[e + 2] - orig[c4 + 2];
            if (dr < 0) dr = -dr;
            if (dg < 0) dg = -dg;
            if (db < 0) db = -db;
            var wt = GW[dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db)];
            sw += wt; v0 += wt * P[f]; v1 += wt * P[f + 1]; v2 += wt * P[f + 2];
          }
          H[cc * 3] = v0 / sw; H[cc * 3 + 1] = v1 / sw; H[cc * 3 + 2] = v2 / sw;
        }
      }
      // then along columns for the strip's own rows, and the look
      for (y = s0; y < s1; y++) {
        row = (y - top) * w;
        var j0 = y - top < R ? top - y : -R, j1 = y + R < end ? R : end - 1 - y;
        for (x = 0; x < w; x++) {
          cc = row + x; c4 = cc * 4; sw = 0; v0 = 0; v1 = 0; v2 = 0;
          for (k = j0; k <= j1; k++) {
            e = (cc + k * w) * 4; f = (cc + k * w) * 3;
            dr = orig[e] - orig[c4]; dg = orig[e + 1] - orig[c4 + 1]; db = orig[e + 2] - orig[c4 + 2];
            if (dr < 0) dr = -dr;
            if (dg < 0) dg = -dg;
            if (db < 0) db = -db;
            wt = GW[dr > dg ? (dr > db ? dr : db) : (dg > db ? dg : db)];
            sw += wt; v0 += wt * H[f]; v1 += wt * H[f + 1]; v2 += wt * H[f + 2];
          }
          v0 /= sw; v1 /= sw; v2 /= sw;
          q = cc * 3;
          var r = P[q], g = P[q + 1], b = P[q + 2];
          lookup(T, d, r, g, b, out, 0);
          lookup(T, d, v0, v1, v2, out, 3);
          // the table's answer to the pixel's difference from the smoothed copy, scaled down where it is too large
          var vr = out[0] - out[3], vg = out[1] - out[4], vb = out[2] - out[5];
          var ur = r - v0, ug = g - v1, ub = b - v2;
          var mu = Math.max(ur < 0 ? -ur : ur, ug < 0 ? -ug : ug, ub < 0 ? -ub : ub) * GAIN;
          var mv = Math.max(vr < 0 ? -vr : vr, vg < 0 ? -vg : vg, vb < 0 ? -vb : vb);
          var or = out[0], og = out[1], ob = out[2];
          if (mv > mu) {
            var z = mu / mv;
            or = out[3] + vr * z; og = out[4] + vg * z; ob = out[5] + vb * z;
          }
          // strength blends in the table's space; the result is clipped to it, then decoded
          r = F[(clamp01(r + a * (or - r)) * LUT_N + 0.5) | 0];
          g = F[(clamp01(g + a * (og - g)) * LUT_N + 0.5) | 0];
          b = F[(clamp01(b + a * (ob - b)) * LUT_N + 0.5) | 0];
          if (ADJ) { px[0] = r; px[1] = g; px[2] = b; adjustPixel(px, c); r = px[0]; g = px[1]; b = px[2]; }
          p = ((y - y0) * w + x) * 4;
          dst[p] = S[(clamp01(N[0] * r + N[1] * g + N[2] * b) * LUT_N + 0.5) | 0];
          dst[p + 1] = S[(clamp01(N[3] * r + N[4] * g + N[5] * b) * LUT_N + 0.5) | 0];
          dst[p + 2] = S[(clamp01(N[6] * r + N[7] * g + N[8] * b) * LUT_N + 0.5) | 0];
          dst[p + 3] = 255;
        }
      }
    }
  }

  // Workers. The look is the slow part (seconds for a full-size photo), and every strip of GUARD_STRIP rows only
  // reads GUARD_R rows around it, so the photo is cut into bands that workers do side by side. Each band gets its
  // rows and margins as a copy and comes back as bytes, so the result is the same as lutRows over the whole photo.
  // Pages opened as file:// may not load a worker from a file, so the worker is made from this file's own functions
  // through a Blob; where that fails the look runs here as before.

  /** The worker's message handler: {base} once, then {T?, Y?, C?, d, a, on, WB, col, v, u, w, h, y0, y1, src} for
   *  each band (T, Y and C only when they change; Y and C may be null). */
  function lutWorker(e) {
    var m = e.data, me = lutWorker;
    if (m.base) me.base = m.base;
    if (m.T) me.T = m.T;
    if ('Y' in m) me.Y = m.Y;
    if ('C' in m) me.C = m.C;
    if (!m.src) return;
    var c = me.base, dst = new Uint8ClampedArray((m.y1 - m.y0) * m.w * 4);
    c.T = me.T; c.d = m.d; c.a = m.a;
    c.on = m.on; c.WB = m.WB; c.col = m.col; c.v = m.v; c.u = m.u; c.Y = me.Y || null; c.C = me.C || null;
    lutRows(new Uint8ClampedArray(m.src), dst, m.w, m.h, m.y0, m.y1, c);
    postMessage({ dst: dst.buffer }, [dst.buffer]);
  }

  var LUT_WORKERS_MAX = 16;
  var lutWorkers = null;   // [{worker, T (table it holds), done (callback of its band)}]; false = not available

  function lutPool() {
    if (lutWorkers !== null) return lutWorkers;
    lutWorkers = false;
    var n = Math.min(LUT_WORKERS_MAX, navigator.hardwareConcurrency || 4), list = [];
    if (n < 2 || typeof Worker === 'undefined' || typeof Blob === 'undefined') return false;
    try {
      var code = "(function () {\n'use strict';\n" + [clamp01, lookup, adjustPixel, lutRows, lutWorker].join('\n\n') +
        '\nself.onmessage = lutWorker;\n})();\n';
      var url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), base = lutBase();
      for (var i = 0; i < n; i++) {
        var wk = { worker: new Worker(url), T: null, Y: null, C: null, done: null };
        wk.worker.onmessage = lutReply(wk, false);
        wk.worker.onerror = lutReply(wk, true);
        wk.worker.postMessage({ base: base });
        list.push(wk);
      }
      lutWorkers = list;
    } catch (e) {
      console.warn('workers not available, the looks run on the page', e);
      list.forEach(function (wk) { wk.worker.terminate(); });
    }
    return lutWorkers;
  }

  function lutReply(wk, failed) {
    return function (e) {
      var done = wk.done;
      wk.done = null;
      if (failed) {
        if (e.preventDefault) e.preventDefault();
        console.warn('look worker failed, the looks run on the page from now on', e.message || e);
        if (lutWorkers) lutWorkers.forEach(function (w) { w.worker.terminate(); });
        lutWorkers = false;
      }
      if (done) done(failed ? e.message || 'worker failed' : null, failed ? null : e.data);
    };
  }

  var lutQueue = Promise.resolve();

  /** applyLut on the workers; resolves when dst is written. One photo at a time (later calls wait). */
  function applyLutAsync(src, dst, w, film, strength, adj) {
    var run = lutQueue.then(function () { return lutBands(src, dst, w, film, strength, adj); });
    lutQueue = run.catch(function () {});
    return run;
  }

  function lutBands(src, dst, w, film, strength, adj) {
    var h = src.length / 4 / w, c = lutContext(film, strength, adj), pool = lutPool();
    if (!pool || h < 2 * GUARD_STRIP) { lutRows(src, dst, w, h, 0, h, c); return Promise.resolve(); }
    // a few bands per worker so they finish close together; whole strips, so the strips are those of lutRows
    var rows = Math.ceil(h / GUARD_STRIP / (pool.length * 3)) * GUARD_STRIP, total = Math.ceil(h / rows);
    return new Promise(function (resolve, reject) {
      var sent = 0, written = 0, held = [], over = false;
      function send(wk) {
        var id = sent++, y0 = id * rows, y1 = Math.min(h, y0 + rows);
        var top = Math.max(0, y0 - GUARD_R), end = Math.min(h, y1 + GUARD_R);
        var part = src.slice(top * w * 4, end * w * 4);
        var msg = { d: c.d, a: c.a, on: c.on, WB: c.WB, col: c.col, v: c.v, u: c.u, w: w, h: h, y0: y0, y1: y1, src: part.buffer };
        if (wk.T !== c.T) { msg.T = c.T; wk.T = c.T; }
        if (wk.Y !== c.Y) { msg.Y = c.Y; wk.Y = c.Y; }
        if (wk.C !== c.C) { msg.C = c.C; wk.C = c.C; }
        wk.done = function (err, data) {
          if (over) return;
          if (err) { fail(err); return; }
          held[id] = new Uint8ClampedArray(data.dst);
          if (sent < total) send(wk);
          // a band is written once the band below it has its copy: dst may be src, and that band reads GUARD_R rows up
          while (written < total && held[written] && (written + 1 < sent || written + 1 === total)) {
            dst.set(held[written], written * rows * w * 4);
            held[written++] = null;
          }
          if (written === total) { over = true; resolve(); }
        };
        wk.worker.postMessage(msg, [part.buffer]);
      }
      function fail(err) {
        over = true;
        // start again here, unless some of src is already overwritten
        if (src !== dst || written === 0) {
          try { lutRows(src, dst, w, h, 0, h, c); resolve(); } catch (e) { reject(e); }
        } else {
          reject(new Error(err));
        }
      }
      for (var i = 0; i < pool.length && sent < total; i++) send(pool[i]);
    });
  }

  /** The strength (percent) a film really gets: Lightroom tables go up to 200% (Camera Raw's Amount allows 0..2),
   *  camera-app films stop at 100% like the app's Strength. */
  function strengthOf(film, strength) {
    return Math.max(0, Math.min(film && film.t ? 200 : 100, strength));
  }

  /** " 60%" when a film is not at full strength, for names and captions. */
  function strengthTag(film, strength) {
    var s = strengthOf(film, strength);
    return s === 100 ? '' : ' ' + s + '%';
  }

  /** Applies any film: the FilmLook curve and matrix, or a Lightroom table; src and dst are RGBA, w pixels wide.
   *  adj (Lightroom panel and tone curve, may be left out) only changes Lightroom tables. */
  function paint(src, dst, w, film, strength, adj) {
    if (film.t) applyLut(src, dst, w, film, strength, adj);
    else apply(src, dst, tables(film, strength));
  }

  /** paint() with Lightroom tables on the workers; resolves when dst is written. */
  function paintAsync(src, dst, w, film, strength, adj) {
    if (film.t) return applyLutAsync(src, dst, w, film, strength, adj);
    apply(src, dst, tables(film, strength));
    return Promise.resolve();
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

  var queued = false, painting = false, again = false;

  /** Draws the preview on the next frame. A look being worked out is let finish (and shown), then drawn again
   *  if anything changed meanwhile. */
  function render() {
    if (painting) { again = true; return; }
    if (queued) return;
    queued = true;
    requestAnimationFrame(function () {
      queued = false;
      var src = state.previewSrc, out = state.previewOut;
      if (!src || state.peeking) return;   // 폴더 일괄 저장 owns the preview; batch() draws it again when done
      if (state.comparing || !state.film) {
        vctx.putImageData(src, 0, 0);
        histOf(src.data);
        caption();
        return;
      }
      painting = true;
      var film = state.film, strength = state.strength, adj = adjOf();
      paintAsync(src.data, out.data, src.width, film, strength, adj).catch(function (e) {
        console.warn('preview look failed, done on the page', e);
        paint(src.data, out.data, src.width, film, strength, adj);
      }).then(function () {
        painting = false;
        if (src === state.previewSrc && !state.peeking) { vctx.putImageData(out, 0, 0); histOf(out.data); }
        if (again) { again = false; render(); } else caption();
      });
    });
  }

  /** A copy of the Lightroom panel and tone curve as they are now, for work that runs on while they change. */
  function adjOf() {
    var o = { curve: {} }, a = state.adj;
    ADJ_KEYS.forEach(function (k) { o[k] = a[k]; });
    CURVE_CH.forEach(function (c) { o.curve[c] = a.curve[c].map(function (q) { return [q[0], q[1]]; }); });
    return o;
  }

  function label(film) {
    return film.b + ' ' + film.n;
  }

  function caption() {
    if (state.peeking) return;
    var c = $('caption');
    c.hidden = !state.previewSrc;
    if (state.comparing || !state.film) c.textContent = '원본';
    else {
      var n = state.picked.length, k = state.picked.indexOf(state.film);
      var s = strengthTag(state.film, state.strength), t = adjTag(state.film, state.adj);
      c.textContent = label(state.film) + (s ? ' ·' + s : '') + (t ? ' ·' + t : '') +
        (n > 1 && k >= 0 ? ' · ' + (k + 1) + '/' + n : '');
    }
  }

  // ---------------------------------------------------------------- film list

  // Brands listed here come first, in this order; the rest keep their films.js order.
  var BRAND_ORDER = ['LR_Leica', 'LR_Ricoh', 'LR_Fujifilm', 'LR_Kodak',
    'FILM_Cine', 'FILM_Moods', 'FILM_Agfa', 'FILM_Polaroid', 'FILM_Rollei', 'FILM_More film', 'FILM_Ilford',
    'FILM_Spektrafilm', 'FILM_Kodak', 'FILM_Fujifilm'];
  var brands = [];
  FILMS.forEach(function (f) { if (brands.indexOf(f.b) < 0) brands.push(f.b); });
  brands = BRAND_ORDER.filter(function (b) { return brands.indexOf(b) >= 0; })
    .concat(brands.filter(function (b) { return BRAND_ORDER.indexOf(b) < 0; }));
  FILMS = brands.reduce(function (out, b) {
    return out.concat(FILMS.filter(function (f) { return f.b === b; }));
  }, []);

  // "LR_Leica" -> "LR", "FILM_Kodak" -> "FILM" ("전체" has none); each group starts on its own row of chips
  function brandGroup(b) {
    var i = b.indexOf('_');
    return i < 0 ? '' : b.slice(0, i);
  }

  function buildBrands() {
    var box = $('brands');
    box.textContent = '';
    [ALL].concat(brands).forEach(function (b, i, list) {
      if (i > 0 && brandGroup(b) !== brandGroup(list[i - 1])) {
        var br = document.createElement('span');
        br.className = 'chip-break';
        box.appendChild(br);
      }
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
          paint(src.data, out.data, src.width, f, 100);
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
    strengthNote();
  }

  /** Above 100%, says that camera-app films (shown or picked) stay at 100%; with the Lightroom panel or tone curve
   *  in use, that they leave camera-app films alone. */
  function strengthNote() {
    var films = state.picked.concat(state.film ? [state.film] : []);
    var camera = films.some(function (f) { return !f.t; });
    $('strengthNote').hidden = !(state.strength > 100 && camera);
    $('adjNote').hidden = !(adjActive(state.adj) && camera);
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

  function isRaw(file) {
    return !!(window.CameraRaw && window.CameraRaw.isRaw(file.name));
  }

  /** Develops a Sony ARW or Panasonic RAW file (raw.js) into a full-size canvas: {img, preview}. preview is true when only
   *  the JPEG preview inside the file could be read. img is null when nothing could be read. */
  async function loadRaw(file) {
    try {
      var info = window.CameraRaw.open(await file.arrayBuffer());
      var prev = null;
      if (info.preview) {
        try { prev = await decode(new Blob([info.preview], { type: 'image/jpeg' })); } catch (e) { prev = null; }
      }
      if (info.supported) {
        try {
          // the camera's preview sets the tones (see raw.js)
          var out = await info.developAsync(prev ? pixels(prev, 1024) : null);
          var c = canvas(out.width, out.height);
          c.getContext('2d').putImageData(new ImageData(out.data, out.width, out.height), 0, 0);
          if (prev) URL.revokeObjectURL(prev.src);
          return { img: c, preview: false };
        } catch (e) {
          console.warn('raw develop failed', e);
        }
      }
      if (prev) return { img: prev, preview: true };
    } catch (e) {
      console.warn('raw open failed', e);
    }
    return { img: null, preview: false };
  }

  /** Frees what an opened photo holds: the object URL of an <img>, the pixels of a canvas. */
  function release(img) {
    if (!img) return;
    if (img.src) URL.revokeObjectURL(img.src);
    else img.width = img.height = 0;
  }

  async function open(file) {
    if (!file || saving) return;
    var img = null;
    if (isRaw(file)) {
      busyOn('RAW 여는 중…');
      await pause(30);   // let the overlay paint before the long decode
      var r = await loadRaw(file);
      busyOff();
      img = r.img;
      if (!img) { alert('이 RAW 파일을 열 수 없습니다.\nSony ARW와 Panasonic RAW(비압축) 파일만 열 수 있습니다. 다른 RAW는 JPG로 바꿔서 열어 주세요.'); return; }
      if (r.preview) {
        var ps = sizeOf(img);
        alert('이 RAW 파일의 원본 데이터는 읽지 못해, 파일에 들어 있는 미리보기(' + ps.w + '×' + ps.h + ')로 엽니다.');
      }
    } else {
      try {
        img = await decode(file);
      } catch (e) {
        alert('이 사진을 열 수 없습니다.\n이 브라우저가 읽지 못하는 형식일 수 있습니다 (예: HEIC, CR3·NEF 같은 RAW). JPG나 PNG로 바꿔서 열어 주세요.');
        return;
      }
    }
    if (state.image && state.image !== img) release(state.image);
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

  var saving = false, cancelled = false;

  function busyOn(text, cancellable) {
    $('busyText').textContent = text;
    $('cancel').hidden = !cancellable;
    $('busy').hidden = false;
  }

  function busyOff() {
    $('busy').hidden = true;
  }

  /** "photo_FILM_Kodak Portra 400 60%.jpg", "photo_LR_Ricoh Positive Film 150% 대비+20 톤커브.jpg" */
  function outName(base, film, strength, adj) {
    return safe(base + '_' + label(film) + strengthTag(film, strength) + adjTag(film, adj)) + '.jpg';
  }

  /** Puts img at full size through each film in turn; each(film, jpegBlob, i, canvas) gets the result (null if encoding
   *  failed) and the full-size canvas holding it, which is only valid during the call. */
  async function eachFilm(img, films, strength, adj, each) {
    var s = sizeOf(img), c = canvas(s.w, s.h);
    try {
      var x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      var src = x.getImageData(0, 0, s.w, s.h);
      // one film: work in place to keep memory low; several: keep the original pixels for every pass
      var out = films.length > 1 ? x.createImageData(s.w, s.h) : src;
      for (var i = 0; i < films.length && !cancelled; i++) {
        await paintAsync(src.data, out.data, s.w, films[i], strength, adj);
        x.putImageData(out, 0, 0);
        var blob = await new Promise(function (r) { c.toBlob(r, 'image/jpeg', 0.92); });
        if ((await each(films[i], blob, i, c)) === false) break;
      }
    } finally {
      c.width = c.height = 0;
    }
  }

  /** Writes one full-size JPEG per picked film, in the order they were picked. */
  async function save() {
    var films = state.picked.slice(), strength = state.strength, adj = adjOf();
    if (!state.image || !films.length || saving) return;
    saving = true;
    cancelled = false;
    busyOn('저장하는 중…');
    try {
      await pause(30);   // let the "saving" overlay paint before the long full-size pass
      await eachFilm(state.image, films, strength, adj, async function (film, blob, i) {
        if (!blob) { alert('저장하지 못했습니다. 사진이 이 브라우저에서 다루기에 너무 클 수 있습니다.'); return false; }
        download(blob, outName(state.base, film, strength, adj));
        if (i < films.length - 1) {
          busyOn('저장하는 중… ' + (i + 2) + ' / ' + films.length);
          await pause(400);   // browsers drop downloads fired too close together
        }
      });
    } catch (e) {
      alert('저장하지 못했습니다: ' + e.message);
    } finally {
      busyOff();
      saving = false;
    }
  }

  // ---------------------------------------------------------------- folder to ZIP

  var CRC_TABLE = null;

  function crc32(bytes) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Int32Array(256);
      for (var n = 0; n < 256; n++) {
        var c = n;
        for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        CRC_TABLE[n] = c;
      }
    }
    var crc = -1;
    for (var i = 0, len = bytes.length; i < len; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
    return (crc ^ -1) >>> 0;
  }

  var ZIP_LIMIT = 2000 * 1024 * 1024;   // start a new ZIP before this size (plain ZIP offsets stop at 4 GB)

  /** A ZIP archive with stored (uncompressed) entries: JPEGs do not shrink any further. Names are UTF-8. */
  function Zip() {
    this.parts = [];
    this.entries = [];
    this.size = 0;
    var d = new Date();
    this.time = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1;
    this.date = (Math.max(1980, d.getFullYear()) - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate();
  }

  Zip.prototype.fits = function (bytes) {
    return !this.entries.length || this.size + bytes + 1024 < ZIP_LIMIT && this.entries.length < 65000;
  };

  Zip.prototype.add = async function (name, blob) {
    var crc = crc32(new Uint8Array(await blob.arrayBuffer()));
    var nb = new TextEncoder().encode(name);
    var h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true);
    h.setUint16(4, 20, true);
    h.setUint16(6, 0x0800, true);   // UTF-8 names
    h.setUint16(8, 0, true);        // stored
    h.setUint16(10, this.time, true);
    h.setUint16(12, this.date, true);
    h.setUint32(14, crc, true);
    h.setUint32(18, blob.size, true);
    h.setUint32(22, blob.size, true);
    h.setUint16(26, nb.length, true);
    this.entries.push({ name: nb, crc: crc, size: blob.size, offset: this.size });
    this.parts.push(h, nb, blob);
    this.size += 30 + nb.length + blob.size;
  };

  Zip.prototype.blob = function () {
    var dir = [], dirSize = 0, self = this;
    this.entries.forEach(function (e) {
      var h = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x02014b50, true);
      h.setUint16(4, 20, true);
      h.setUint16(6, 20, true);
      h.setUint16(8, 0x0800, true);
      h.setUint16(10, 0, true);
      h.setUint16(12, self.time, true);
      h.setUint16(14, self.date, true);
      h.setUint32(16, e.crc, true);
      h.setUint32(20, e.size, true);
      h.setUint32(24, e.size, true);
      h.setUint16(28, e.name.length, true);
      h.setUint32(42, e.offset, true);
      dir.push(h, e.name);
      dirSize += 46 + e.name.length;
    });
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.entries.length, true);
    end.setUint16(10, this.entries.length, true);
    end.setUint32(12, dirSize, true);
    end.setUint32(16, this.size, true);
    return new Blob(this.parts.concat(dir, [end]), { type: 'application/zip' });
  };

  var PHOTO = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

  /** During 폴더 일괄 저장: shows a finished full-size result (scaled like the preview) with its name in the caption. */
  function peek(c, path, film, strength, adj) {
    var k = Math.min(1, PREVIEW_MAX / Math.max(c.width, c.height));
    var w = Math.max(1, Math.round(c.width * k)), h = Math.max(1, Math.round(c.height * k));
    state.peeking = true;
    if (view.width !== w || view.height !== h) { view.width = w; view.height = h; }
    vctx.imageSmoothingQuality = 'high';
    vctx.drawImage(c, 0, 0, w, h);
    view.hidden = false;
    $('empty').hidden = true;
    $('busy').classList.add('peek');   // stop dimming the stage now there is something to see
    var cap = $('caption');
    cap.hidden = false;
    cap.textContent = path + ' · ' + label(film) + strengthTag(film, strength) + adjTag(film, adj);
  }

  /** Gives the preview back to the opened photo (or the empty stage) after 폴더 일괄 저장. */
  function unpeek() {
    $('busy').classList.remove('peek');
    if (!state.peeking) return;
    state.peeking = false;
    if (state.previewSrc) {
      view.width = state.previewSrc.width;
      view.height = state.previewSrc.height;
      render();
    } else {
      view.hidden = true;
      $('empty').hidden = false;
      caption();
    }
  }

  /** Every photo in a folder (sub-folders too) through every picked film at the current strength, into one ZIP.
   *  Paths inside the ZIP follow the folder; a ZIP past ZIP_LIMIT is closed and the next one started. */
  async function batch(fileList) {
    var films = state.picked.slice(), strength = state.strength, adj = adjOf();
    if (saving) return;
    if (!films.length) { alert('먼저 가운데 목록에서 적용할 필름을 고르세요.'); return; }
    var files = Array.prototype.filter.call(fileList, function (f) {
      return !/^\._/.test(f.name) && (PHOTO.test(f.name) || isRaw(f));
    }).map(function (f) {
      var parts = (f.webkitRelativePath || f.name).replace(/\\/g, '/').split('/');
      return { file: f, top: parts.length > 1 ? parts[0] : '', path: parts.slice(parts.length > 1 ? 1 : 0).join('/') };
    }).sort(function (a, b) { return a.path < b.path ? -1 : a.path > b.path ? 1 : 0; });
    if (!files.length) { alert('고른 폴더에 열 수 있는 사진(JPG, PNG, ARW, RAW 등)이 없습니다.'); return; }

    saving = true;
    cancelled = false;
    // with several films the strength in the name is the highest one any of them really gets; the Lightroom panel
    // is named when any of them is a Lightroom film
    var top = Math.max.apply(null, films.map(function (f) { return strengthOf(f, strength); }));
    var zipBase = safe((files[0].top || '사진') + '_' + (films.length === 1 ? label(films[0]) : '필름 ' + films.length + '종') +
      (top === 100 ? '' : ' ' + top + '%') + adjTag(films.filter(function (f) { return f.t; })[0], adj));
    var zip = new Zip(), zips = 0, written = 0, failed = [], previews = [], used = {};
    function flush(last) {
      if (!zip.entries.length) return;
      zips++;
      download(zip.blob(), zipBase + (last && zips === 1 ? '' : ' (' + zips + ')') + '.zip');
      zip = new Zip();
    }
    try {
      for (var i = 0; i < files.length && !cancelled; i++) {
        var f = files[i];
        busyOn('폴더 적용 중… ' + (i + 1) + ' / ' + files.length + '\n' + f.path, true);
        await pause(30);
        var img = null;
        if (isRaw(f.file)) {
          var r = await loadRaw(f.file);
          img = r.img;
          if (r.preview) previews.push(f.path);
        } else {
          try { img = await decode(f.file); } catch (e) { img = null; }
        }
        if (!img) { failed.push(f.path); continue; }
        var dir = f.path.indexOf('/') >= 0 ? f.path.slice(0, f.path.lastIndexOf('/') + 1) : '';
        var base = f.file.name.replace(/\.[^.]+$/, '');
        try {
          await eachFilm(img, films, strength, adj, async function (film, blob, k, c) {
            if (!blob) { failed.push(f.path); return false; }
            peek(c, f.path, film, strength, adj);
            // a.jpg and a.png in one folder would give the same name
            var name = dir + outName(base, film, strength, adj), n = 2;
            while (used[name.toLowerCase()]) name = dir + outName(base + ' (' + n++ + ')', film, strength, adj);
            used[name.toLowerCase()] = true;
            if (!zip.fits(blob.size)) { flush(false); await pause(400); }
            await zip.add(name, blob);
            written++;
          });
        } catch (e) {
          console.warn('batch failed on', f.path, e);
          failed.push(f.path);
        } finally {
          release(img);
        }
      }
      if (!cancelled) flush(true);
    } finally {
      busyOff();
      unpeek();
      saving = false;
    }
    var msg = cancelled ? '취소했습니다.' + (zips ? ' 이미 받은 ZIP ' + zips + '개까지만 저장됐습니다.' : ' ZIP을 만들지 않았습니다.') :
      !written ? '저장한 사진이 없습니다.' :
      '사진 ' + (files.length - failed.length) + '장에 필름 ' + films.length + '종을 적용해 ' + written + '장을 ' +
      (zips > 1 ? 'ZIP ' + zips + '개로' : 'ZIP으로') + ' 저장했습니다.';
    if (failed.length) msg += '\n\n열지 못해 건너뛴 파일 ' + failed.length + '개:\n' + failed.slice(0, 10).join('\n') + (failed.length > 10 ? '\n…' : '');
    if (previews.length) msg += '\n\nRAW 원본을 읽지 못해 미리보기 크기로 저장한 파일 ' + previews.length + '개:\n' + previews.slice(0, 10).join('\n');
    if (cancelled || failed.length || previews.length || zips > 1) alert(msg);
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
  $('batch').addEventListener('click', function () {
    if (saving) return;
    if (!state.picked.length) { alert('먼저 가운데 목록에서 적용할 필름을 고르세요.'); return; }
    $('folder').click();
  });
  $('folder').addEventListener('change', function (e) { var fs = Array.prototype.slice.call(e.target.files); e.target.value = ''; batch(fs); });
  $('cancel').addEventListener('click', function () { cancelled = true; $('busyText').textContent = '취소하는 중…'; });

  var cmp = $('compare');
  ['pointerdown'].forEach(function (t) { cmp.addEventListener(t, function () { compare(true); }); view.addEventListener(t, function () { compare(true); }); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) {
    cmp.addEventListener(t, function () { compare(false); });
    view.addEventListener(t, function () { compare(false); });
  });

  $('strength').addEventListener('input', function (e) {
    state.strength = +e.target.value;
    $('strengthOut').textContent = state.strength + '%';
    strengthNote();
    render();
  });

  // Lightroom panel: each slider -100..100 (exposure -5..5 EV); a double click (or 모두 0으로) puts it back to 0
  state.adj = adjZero();
  var ADJ_IDS = { temp: 'adjTemp', tint: 'adjTint', exposure: 'adjExposure', contrast: 'adjContrast',
    highlights: 'adjHighlights', shadows: 'adjShadows', whites: 'adjWhites', blacks: 'adjBlacks',
    vibrance: 'adjVibrance', saturation: 'adjSaturation' };

  /** After any change to the Lightroom panel or the tone curve. */
  function adjChanged() {
    $('adjReset').disabled = !slidersActive(state.adj);
    strengthNote();
    render();
  }

  function setAdjust(k, v) {
    state.adj[k] = v;
    $(ADJ_IDS[k]).value = v;
    $(ADJ_IDS[k] + 'Out').textContent = v === 0 && k === 'exposure' ? '0.00' : fmtAdj(k, v);
    adjChanged();
  }

  ADJ_KEYS.forEach(function (k) {
    var el = $(ADJ_IDS[k]);
    el.addEventListener('input', function () { setAdjust(k, +el.value); });
    el.addEventListener('dblclick', function () { setAdjust(k, 0); });
  });
  $('adjReset').addEventListener('click', function () {
    ADJ_KEYS.forEach(function (k) { if (state.adj[k] !== 0) setAdjust(k, 0); });
  });

  // Tone curve editor: a click on the curve's empty space adds a point on the curve, points are dragged, a double
  // click removes one (the two end points stay). Behind it, the brightness histogram of the preview as shown.
  var CURVE_NAMES = { rgb: 'RGB', r: '빨강', g: '초록', b: '파랑' }, CURVE_CLS = { rgb: 'k', r: 'r', g: 'g', b: 'b' };
  var CURVE_BTN = { rgb: 'crvRGB', r: 'crvR', g: 'crvG', b: 'crvB' };
  var curveCh = 'rgb', curveDrag = -1, curveHot = -1, hist = null;
  var curveSvg = $('curve');

  /** 64-bin luminance histogram of RGBA bytes (every 4th pixel), then the curve is drawn again over it. */
  function histOf(o) {
    hist = new Float64Array(64);
    for (var p = 0; p < o.length; p += 16) hist[(0.2126 * o[p] + 0.7152 * o[p + 1] + 0.0722 * o[p + 2]) >> 2]++;
    drawCurve();
  }

  function drawCurve() {
    var S = 256, Xs = function (v) { return (v * S).toFixed(1); }, Ys = function (v) { return (S - v * S).toFixed(1); };
    var curve = state.adj.curve, s = '<rect class="bg" x="0" y="0" width="256" height="256"/>', i;
    if (hist) {
      var mx = 0;
      for (i = 0; i < 64; i++) mx = Math.max(mx, hist[i]);
      if (mx > 0) {
        s += '<path class="hist" d="M0 256';
        for (i = 0; i < 64; i++) { var hy = (256 - 230 * Math.sqrt(hist[i] / mx)).toFixed(1); s += 'L' + i * 4 + ' ' + hy + 'L' + (i * 4 + 4) + ' ' + hy; }
        s += 'L256 256Z"/>';
      }
    }
    s += '<path class="grid" d="M64 0V256M128 0V256M192 0V256M0 64H256M0 128H256M0 192H256"/><path class="diag" d="M0 256L256 0"/>';
    var line = function (c, cls) {
      var f = spline(curve[c]), d = '';
      for (var k = 0; k <= 128; k++) d += (k ? 'L' : 'M') + Xs(k / 128) + ' ' + Ys(clamp01(f(k / 128)));
      return '<path class="crv ' + CURVE_CLS[c] + cls + '" d="' + d + '"/>';
    };
    CURVE_CH.forEach(function (c) { if (c !== curveCh && !isLinear(curve[c])) s += line(c, ' other'); });
    s += line(curveCh, '');
    curve[curveCh].forEach(function (q, k) {
      s += '<circle class="pt' + (k === curveDrag || k === curveHot ? ' on' : '') + '" cx="' + Xs(q[0]) + '" cy="' + Ys(q[1]) + '" r="5"/>';
    });
    curveSvg.innerHTML = s;
  }

  function curveUnit(e) {
    var r = curveSvg.getBoundingClientRect(), k = 268 / r.width;
    return [clamp01(((e.clientX - r.left) * k - 6) / 256), clamp01(1 - ((e.clientY - r.top) * k - 6) / 256)];
  }

  function curveNearest(u) {
    var best = -1, bd = 0.05;
    state.adj.curve[curveCh].forEach(function (q, k) {
      var d = Math.hypot(q[0] - u[0], q[1] - u[1]);
      if (d < bd) { bd = d; best = k; }
    });
    return best;
  }

  function curveReadout(q) {
    $('curveRead').textContent = q ? '입력 ' + Math.round(q[0] * 255) + ' → 출력 ' + Math.round(q[1] * 255) : '입력 – → 출력 –';
  }

  curveSvg.addEventListener('pointerdown', function (e) {
    var u = curveUnit(e), p = state.adj.curve[curveCh], k = curveNearest(u);
    if (k < 0) {
      var j = 0;
      while (j < p.length && p[j][0] < u[0]) j++;
      if (j === 0 || j === p.length || u[0] - p[j - 1][0] < 0.02 || p[j][0] - u[0] < 0.02) return;
      p.splice(j, 0, [u[0], clamp01(spline(p)(u[0]))]);
      k = j;
    }
    curveDrag = k;
    try { curveSvg.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    e.preventDefault();
    curveReadout(p[k]);
    drawCurve();
    adjChanged();
  });
  curveSvg.addEventListener('pointermove', function (e) {
    var u = curveUnit(e), p = state.adj.curve[curveCh];
    if (curveDrag >= 0) {
      var k = curveDrag, lo = k > 0 ? p[k - 1][0] + 0.01 : 0, hi = k < p.length - 1 ? p[k + 1][0] - 0.01 : 1;
      p[k] = [Math.min(hi, Math.max(lo, u[0])), u[1]];
      curveReadout(p[k]);
      drawCurve();
      adjChanged();
      return;
    }
    var n = curveNearest(u);
    if (n !== curveHot) { curveHot = n; drawCurve(); }
    curveReadout(n >= 0 ? p[n] : [u[0], clamp01(spline(p)(u[0]))]);
  });
  function curveEnd() { if (curveDrag >= 0) { curveDrag = -1; drawCurve(); } }
  curveSvg.addEventListener('pointerup', curveEnd);
  curveSvg.addEventListener('pointercancel', curveEnd);
  curveSvg.addEventListener('pointerleave', function () { if (curveDrag < 0 && curveHot >= 0) { curveHot = -1; drawCurve(); } });
  curveSvg.addEventListener('dblclick', function (e) {
    var p = state.adj.curve[curveCh], k = curveNearest(curveUnit(e));
    if (k > 0 && k < p.length - 1) { p.splice(k, 1); curveHot = -1; curveDrag = -1; curveReadout(null); drawCurve(); adjChanged(); }
  });

  function curveChannel(c) {
    curveCh = c;
    curveHot = -1;
    CURVE_CH.forEach(function (o) { $(CURVE_BTN[o]).setAttribute('aria-pressed', o === c ? 'true' : 'false'); });
    drawCurve();
  }
  function setCurve(c, points) {
    state.adj.curve[c] = points;
    curveReadout(null);
    curveChannel(c);
    adjChanged();
  }
  function preset(name) { return CURVE_PRESET[name].map(function (q) { return [q[0] / 255, q[1] / 255]; }); }
  CURVE_CH.forEach(function (c) { $(CURVE_BTN[c]).addEventListener('click', function () { curveChannel(c); }); });
  $('crvMed').addEventListener('click', function () { setCurve('rgb', preset('med')); });
  $('crvStrong').addEventListener('click', function () { setCurve('rgb', preset('strong')); });
  $('crvInvMed').addEventListener('click', function () { setCurve('rgb', preset('invMed')); });
  $('crvInvStrong').addEventListener('click', function () { setCurve('rgb', preset('invStrong')); });
  $('crvS').addEventListener('click', function () { setCurve('rgb', preset('s')); });
  $('crvInvS').addEventListener('click', function () { setCurve('rgb', preset('invS')); });
  $('crvReset').addEventListener('click', function () { setCurve(curveCh, [[0, 0], [1, 1]]); });
  $('crvAll').addEventListener('click', function () {
    CURVE_CH.forEach(function (c) { state.adj.curve[c] = [[0, 0], [1, 1]]; });
    setCurve(curveCh, state.adj.curve[curveCh]);
  });
  drawCurve();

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
    $('empty').innerHTML = '<p class="big">films.js를 불러오지 못했습니다</p><p>FilmSim_Web.html과 같은 폴더에 films.js가 있어야 합니다.</p>';
    return;
  }
  state.thumbSrc = chart();
  buildBrands();
  buildGrid();
})();
