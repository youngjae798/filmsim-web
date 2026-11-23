// FilmSim Web: develops Sony ARW and Panasonic RAW files in the browser, without libraries.
// Reads the TIFF structure, the encrypted SR2 block (white balance, black and white levels) and the raw data
// (Sony lossy "ARW2", lossless JPEG tiles or uncompressed; Panasonic uncompressed), then demosaics (Malvar-He-Cutler),
// converts camera RGB to sRGB with the model's colour matrix and matches the tones of the camera's own JPEG preview
// (Sony files shot with a Creative Style other than Standard get a measured Standard curve instead).
(function () {
  'use strict';

  // ---------------------------------------------------------------- TIFF

  var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4 };

  /** A TIFF reader over the bytes B (little-endian when le). */
  function Tiff(B, le) {
    this.B = B;
    this.le = le;
  }
  Tiff.prototype.u16 = function (p) {
    var B = this.B;
    return this.le ? B[p] | B[p + 1] << 8 : B[p] << 8 | B[p + 1];
  };
  Tiff.prototype.u32 = function (p) {
    var B = this.B;
    return (this.le ? B[p] | B[p + 1] << 8 | B[p + 2] << 16 | B[p + 3] << 24 : B[p] << 24 | B[p + 1] << 16 | B[p + 2] << 8 | B[p + 3]) >>> 0;
  };
  /** The IFD at off as {tag: entry}; delta is subtracted from stored offsets (for the SR2 block read out of place). */
  Tiff.prototype.ifd = function (off, delta) {
    var n = this.u16(off), tags = {};
    if (off + 2 + n * 12 > this.B.length) throw new Error('broken IFD');
    for (var i = 0; i < n; i++) {
      var p = off + 2 + i * 12, type = this.u16(p + 2), count = this.u32(p + 4);
      var size = (TYPE_SIZE[type] || 1) * count;
      tags[this.u16(p)] = { type: type, count: count, at: size > 4 ? this.u32(p + 8) - (delta || 0) : p + 8 };
    }
    tags._next = this.u32(off + 2 + n * 12);
    return tags;
  };
  /** Value i of a tag entry, as a number. */
  Tiff.prototype.num = function (e, i) {
    i = i || 0;
    var p = e.at + i * (TYPE_SIZE[e.type] || 1);
    switch (e.type) {
      case 3: return this.u16(p);
      case 8: return this.u16(p) << 16 >> 16;
      case 4: case 13: return this.u32(p);
      case 5: return this.u32(p) / (this.u32(p + 4) || 1);
      case 9: return this.u32(p) | 0;
      default: return this.B[p];
    }
  };
  Tiff.prototype.nums = function (e) {
    var out = [];
    for (var i = 0; i < e.count; i++) out.push(this.num(e, i));
    return out;
  };
  Tiff.prototype.str = function (e) {
    var s = '';
    for (var i = 0; i < e.count && this.B[e.at + i]; i++) s += String.fromCharCode(this.B[e.at + i]);
    return s.trim();
  };

  // ---------------------------------------------------------------- SR2 (Sony's encrypted settings block)

  /** Sony's SR2 cipher, as in dcraw's sony_decrypt; works on a copy of the bytes, 4 at a time. */
  function sonyDecrypt(src, key) {
    var pad = new Uint32Array(128), p, out = new Uint8Array(src);
    for (p = 0; p < 4; p++) pad[p] = key = (Math.imul(key, 48828125) + 1) >>> 0;
    pad[3] = pad[3] << 1 | (pad[0] ^ pad[2]) >>> 31;
    for (p = 4; p < 127; p++) pad[p] = (pad[p - 4] ^ pad[p - 2]) << 1 | (pad[p - 3] ^ pad[p - 1]) >>> 31;
    p = 127;
    for (var w = 0; w + 4 <= out.length; w += 4, p++) {
      var v = pad[p & 127] = pad[(p + 1) & 127] ^ pad[(p + 65) & 127];
      out[w] ^= v >>> 24;
      out[w + 1] ^= v >>> 16;
      out[w + 2] ^= v >>> 8;
      out[w + 3] ^= v;
    }
    return out;
  }

  /** White balance (R, G, B multipliers), black levels per CFA position and white level, from the SR2 block. */
  function sr2(t, ifd0) {
    var res = {};
    var priv = ifd0[50740];   // DNGPrivateData: offset of the SR2Private IFD
    if (!priv) return res;
    var p = t.ifd(t.num(priv.type === 1 || priv.type === 7 ? { type: 4, at: priv.at } : priv));
    if (!p[0x7200] || !p[0x7201] || !p[0x7221]) return res;
    var off = t.num(p[0x7200]), len = t.num(p[0x7201]);
    var key = t.u32(p[0x7221].at);
    if (off + len > t.B.length) return res;
    var dec = new Tiff(sonyDecrypt(t.B.subarray(off, off + len), key), t.le);
    var s = dec.ifd(0, off);
    var wb = s[0x7313] || s[0x7312];   // WB_RGGBLevels
    if (wb) { var v = dec.nums(wb); res.wb = [v[0], (v[1] + v[2]) / 2, v[3]]; }
    else if (s[0x7303]) { v = dec.nums(s[0x7303]); res.wb = [v[1], (v[0] + v[3]) / 2, v[2]]; }   // WB_GRBGLevels
    if (s[0x7310]) res.black = dec.nums(s[0x7310]).reduce(function (a, v) { return a + v / 4; }, 0);   // 14-bit units
    if (s[0x787f]) res.white = dec.num(s[0x787f]);
    return res;
  }

  /** The Creative Style the picture was shot with, from the Sony MakerNote: {name, contrast}, or null.
   *  name is e.g. "Standard", "Vivid", "BW" ("ST", "VV".. on Creative Look cameras); contrast is -3..+3. */
  function creativeStyle(t, ifds) {
    try {
      var exif = ifds.filter(function (d) { return d[37500]; })[0];
      if (!exif) return null;
      var p = exif[37500].at;   // "SONY DSC \0\0\0" (or another 12-byte "SONY" header), then an IFD
      if (t.B[p] === 0x53 && t.B[p + 1] === 0x4f && t.B[p + 2] === 0x4e && t.B[p + 3] === 0x59) p += 12;
      var m = t.ifd(p);
      if (!m[0xb020]) return null;
      return { name: t.str(m[0xb020]), contrast: m[0x2004] ? t.num(m[0x2004]) : 0 };
    } catch (e) {
      return null;
    }
  }

  // ---------------------------------------------------------------- raw data

  /** Sony's lossy 8-bit-per-pixel format (dcraw's sony_arw2_load_raw): 16 same-colour pixels in 16 bytes. */
  function arw2(B, off, w, h, curve) {
    var out = new Uint16Array(w * h), pix = new Int32Array(16);
    for (var row = 0; row < h; row++) {
      var dp = off + row * w, base = row * w;
      for (var col = 0; col < w - 30; dp += 16) {
        var val = (B[dp] | B[dp + 1] << 8 | B[dp + 2] << 16 | B[dp + 3] << 24) >>> 0;
        var max = val & 0x7ff, min = val >>> 11 & 0x7ff, imax = val >>> 22 & 0x0f, imin = val >>> 26 & 0x0f;
        var sh = 0;
        while (sh < 4 && 0x80 << sh <= max - min) sh++;
        for (var bit = 30, i = 0; i < 16; i++) {
          if (i === imax) pix[i] = max;
          else if (i === imin) pix[i] = min;
          else {
            var q = dp + (bit >> 3);
            var v = (((B[q] | B[q + 1] << 8) >> (bit & 7) & 0x7f) << sh) + min;
            pix[i] = v > 0x7ff ? 0x7ff : v;
            bit += 7;
          }
        }
        for (i = 0; i < 16; i++, col += 2) out[base + col] = curve[pix[i] << 1];
        col -= col & 1 ? 1 : 31;
      }
    }
    return out;
  }

  /** The decoding curve of the lossy format, from tag 0x7010 (dcraw). */
  function arw2Curve(t, raw) {
    var curve = new Uint16Array(0x10000), knots = [0, 0, 0, 0, 0, 4095], i, j;
    for (i = 0; i < curve.length; i++) curve[i] = i;
    if (raw[0x7010]) for (i = 0; i < 4; i++) knots[i + 1] = t.num(raw[0x7010], i) >> 2 & 0xfff;
    for (i = 0; i < 5; i++) for (j = knots[i] + 1; j <= knots[i + 1]; j++) curve[j] = curve[j - 1] + (1 << i);
    return curve;
  }

  /** A lossless JPEG (ITU T.81 process 14) stream: returns {wide, high, comps, data} with comps samples per pixel. */
  function ljpeg(B, p) {
    if (B[p] !== 0xff || B[p + 1] !== 0xd8) throw new Error('not a lossless JPEG');
    p += 2;
    var huff = [], sof = null, comps = [], pred = 1, pt = 0, restart = 0;
    for (;;) {
      if (B[p] !== 0xff) throw new Error('broken JPEG marker');
      var m = B[p + 1], len = B[p + 2] << 8 | B[p + 3], q = p + 4, end = p + 2 + len;
      if (m === 0xc4) {   // DHT
        while (q < end) {
          var id = B[q] & 15, counts = B.subarray(q + 1, q + 17), syms = [], k = q + 17;
          for (var l = 0; l < 16; l++) for (var c = 0; c < counts[l]; c++) syms.push(B[k++]);
          huff[id] = huffTable(counts, syms);
          q = k;
        }
      } else if (m === 0xc3) {   // SOF3
        sof = { bits: B[q], high: B[q + 1] << 8 | B[q + 2], wide: B[q + 3] << 8 | B[q + 4], n: B[q + 5], ids: [] };
        for (c = 0; c < sof.n; c++) sof.ids.push(B[q + 6 + c * 3]);
      } else if (m === 0xdd) {   // DRI
        restart = B[q] << 8 | B[q + 1];
      } else if (m === 0xda) {   // SOS
        var ns = B[q];
        for (c = 0; c < ns; c++) comps.push(B[q + 2 + c * 2] >> 4);
        pred = B[q + 1 + ns * 2];
        pt = B[q + 3 + ns * 2] & 15;
        p = end;
        break;
      } else if (m === 0xd9 || len < 2) {
        throw new Error('JPEG without scan');
      }
      p = end;
    }
    if (!sof || comps.length !== sof.n) throw new Error('unsupported lossless JPEG');
    var n = sof.n, wide = sof.wide, high = sof.high, out = new Uint16Array(wide * high * n);
    var tables = comps.map(function (k) { if (!huff[k]) throw new Error('missing Huffman table'); return huff[k]; });
    // bit reader with 0xFF00 unstuffing; markers read as zeros
    var buf = 0, cnt = 0, pos = p;
    function fill() {
      while (cnt <= 24) {
        var b = 0;
        if (pos < B.length) {
          b = B[pos];
          if (b === 0xff) {
            var nx = B[pos + 1];
            if (nx === 0) pos += 2;
            else b = 0;   // marker: stop consuming
          } else pos++;
        }
        buf = (buf << 8 | b) >>> 0;
        cnt += 8;
      }
    }
    function bits(k) {
      if (!k) return 0;
      if (cnt < k) fill();
      cnt -= k;
      return buf >>> cnt & ((1 << k) - 1);
    }
    function decode(tb) {
      if (cnt < 16) fill();
      var look = buf >>> (cnt - 16) & 0xffff;
      for (var l = 1; l <= 16; l++) {
        var code = look >>> (16 - l);
        if (code <= tb.max[l]) { cnt -= l; return tb.syms[tb.ptr[l] + code - tb.min[l]]; }
      }
      throw new Error('bad Huffman code');
    }
    function diff(tb) {
      var s = decode(tb);
      if (s === 0) return 0;
      if (s === 16) return -32768;
      var v = bits(s);
      return v < 1 << (s - 1) ? v - (1 << s) + 1 : v;
    }
    // prediction: the first sample after the start (or a restart) uses the initial value, the rest of that line
    // the sample to the left, the first sample of later lines the one above, everything else the chosen predictor
    var initial = 1 << (sof.bits - pt - 1), mcu = 0, fresh = true, top = 0, row = wide * n;
    for (var y = 0; y < high; y++) {
      for (var x = 0; x < wide; x++) {
        if (restart && mcu && mcu % restart === 0) {
          while (pos < B.length - 1 && !(B[pos] === 0xff && B[pos + 1] >= 0xd0 && B[pos + 1] <= 0xd7)) pos++;
          pos += 2;
          buf = cnt = 0;
          fresh = true;
          top = y;
        }
        mcu++;
        var o = (y * wide + x) * n;
        for (c = 0; c < n; c++) {
          var pv;
          if (fresh) pv = initial;
          else if (y === top) pv = out[o - n + c];
          else if (x === 0) pv = out[o - row + c];
          else {
            var ra = out[o - n + c], rb = out[o - row + c], rc = out[o - row - n + c];
            pv = pred === 1 ? ra : pred === 2 ? rb : pred === 3 ? rc : pred === 4 ? ra + rb - rc :
              pred === 5 ? ra + ((rb - rc) >> 1) : pred === 6 ? rb + ((ra - rc) >> 1) : (ra + rb) >> 1;
          }
          out[o + c] = (pv + diff(tables[c])) & 0xffff;
        }
        fresh = false;
      }
    }
    return { wide: wide, high: high, comps: n, data: out };
  }

  /** Canonical Huffman lookup by code length. */
  function huffTable(counts, syms) {
    var t = { min: new Int32Array(17), max: new Int32Array(17).fill(-1), ptr: new Int32Array(17), syms: syms };
    var code = 0, k = 0;
    for (var l = 1; l <= 16; l++) {
      t.ptr[l] = k;
      t.min[l] = code;
      code += counts[l - 1];
      k += counts[l - 1];
      t.max[l] = counts[l - 1] ? code - 1 : -1;
      code <<= 1;
    }
    return t;
  }

  /** Sony lossless compressed raw: lossless JPEG tiles, each sample group being one 2x2 Bayer quad (or a pair). */
  function ljpegTiles(t, raw, w, h) {
    var out = new Uint16Array(w * h);
    var tw = t.num(raw[322]), th = t.num(raw[323]), offs = t.nums(raw[324]);
    var across = Math.ceil(w / tw);
    for (var k = 0; k < offs.length; k++) {
      var j = ljpeg(t.B, offs[k]), ty = Math.floor(k / across) * th, tx = (k % across) * tw;
      var n = j.comps, d = j.data, rows = n === 4 ? 2 : 1, perRow = n === 4 ? 2 : n;
      for (var y = 0; y < j.high; y++) {
        for (var x = 0; x < j.wide; x++) {
          for (var c = 0; c < n; c++) {
            var yy = ty + y * rows + (n === 4 ? c >> 1 : 0), xx = tx + x * perRow + (n === 4 ? c & 1 : c);
            if (yy < h && xx < w) out[yy * w + xx] = d[(y * j.wide + x) * n + c];
          }
        }
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- colour

  // XYZ (D65) to camera RGB x10000, from Adobe DNG Converter via dcraw / LibRaw (adobe_coeff)
  var CAMERAS = {
    'ILCE-7': [5271, -712, -347, -6153, 13653, 2763, -1601, 2366, 7242],
    'ILCE-7M2': [5271, -712, -347, -6153, 13653, 2763, -1601, 2366, 7242],
    'ILCE-7M3': [7374, -2389, -551, -5435, 13162, 2519, -1006, 1795, 6552],
    'ILCE-7M4': [7460, -2365, -588, -5687, 13442, 2474, -624, 1156, 6584],
    'ILCE-7C': [7374, -2389, -551, -5435, 13162, 2519, -1006, 1795, 6552],
    'ILCE-7R': [4913, -541, -202, -6130, 13513, 2906, -1564, 2151, 7183],
    'ILCE-7RM2': [6629, -1900, -483, -4618, 12349, 2550, -622, 1381, 6514],
    'ILCE-7RM3': [6640, -1847, -503, -5238, 13010, 2474, -993, 1673, 6527],
    'ILCE-7RM4': [7662, -2686, -660, -5240, 12965, 2530, -796, 1508, 6167],
    'ILCE-7S': [5838, -1430, -246, -3497, 11477, 2297, -748, 1885, 5778],
    'ILCE-7SM3': [6912, -2127, -469, -4470, 12175, 2587, -398, 1478, 6492],
    'ILCE-6000': [5991, -1456, -455, -4764, 12135, 2980, -707, 1425, 6701],
    'ILCE-6400': [5991, -1456, -455, -4764, 12135, 2980, -707, 1425, 6701],
    'ILCE-6500': [5991, -1456, -455, -4764, 12135, 2980, -707, 1425, 6701],
    'ILCE-1': [8161, -2947, -739, -4811, 12668, 2389, -437, 1229, 6524],
    // Panasonic cameras that wrote .RAW files (LibRaw colordata.cpp)
    'DMC-LX1': [10704, -4187, -1230, -8314, 15952, 2501, -920, 945, 8927],
    'DMC-LX2': [8048, -2810, -623, -6450, 13519, 3272, -1700, 2146, 7049],
    'DMC-FZ30': [10976, -4029, -1141, -7918, 15491, 2600, -1670, 2071, 8246],
    'DMC-FZ50': [7906, -2709, -594, -6231, 13351, 3220, -1922, 2631, 6537],
    'DMC-FZ8': [8986, -2755, -802, -6341, 13575, 3077, -1476, 2144, 6379],
    'DMC-FZ18': [9932, -3060, -935, -5809, 13331, 2753, -1267, 2155, 5575],
    'DMC-L1': [8054, -1885, -1025, -8349, 16367, 2040, -2805, 3542, 7629],
    'DMC-L10': [8025, -1942, -1050, -7920, 15904, 2100, -2456, 3005, 7039]
  };
  var FALLBACK_CAMERA = 'ILCE-7M4';
  var XYZ_SRGB = [0.412453, 0.357580, 0.180423, 0.212671, 0.715160, 0.072169, 0.019334, 0.119193, 0.950227];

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

  /** White-balanced camera RGB to linear sRGB, rows scaled so that camera white stays white (dcraw's cam_xyz_coeff). */
  function camToSrgb(model) {
    var camXyz = (CAMERAS[model] || CAMERAS[FALLBACK_CAMERA]).map(function (v) { return v / 10000; });
    var camRgb = mul3(camXyz, XYZ_SRGB);
    for (var i = 0; i < 3; i++) {
      var s = camRgb[i * 3] + camRgb[i * 3 + 1] + camRgb[i * 3 + 2];
      for (var j = 0; j < 3; j++) camRgb[i * 3 + j] /= s;
    }
    return inv3(camRgb);
  }

  function srgbEncode(x) {
    return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
  }

  // ---------------------------------------------------------------- tone matching

  var LUT_N = 65536;   // linear sRGB 0..1 in 65536 steps

  /** Sony's Creative Style "Standard" (contrast 0, DRO Auto) as output level 0..255 at encoded sRGB 0, 1/32, .., 1.
   *  Measured on an ILCE-7 (a7) file: the linear development against the camera's own JPEG, pixel by pixel in the
   *  middle of the frame (the JPEG is lens-corrected), medians smoothed and kept rising. */
  var STANDARD_TONE = [0, 6, 11, 17, 26, 45, 67, 86, 103, 119, 134, 149, 162, 175, 187, 202, 211,
    216, 219, 223, 226, 228, 231, 233, 235, 238, 240, 243, 245, 247, 249, 252, 255];

  /** Output tones from a fixed curve such as STANDARD_TONE (knots evenly spaced in encoded sRGB). */
  function curveTable(curve) {
    var out = new Uint8Array(LUT_N + 1), n = curve.length - 1;
    for (var i = 0; i <= LUT_N; i++) {
      var x = srgbEncode(i / LUT_N) * n, k = Math.min(n - 1, Math.floor(x));
      out[i] = Math.round(curve[k] + (curve[k + 1] - curve[k]) * (x - k));
    }
    return out;
  }

  /** Output tones: each channel goes through the curve that gives the developed picture the brightness
   *  distribution (histogram of luma) of the camera's JPEG preview. Without a preview, plain sRGB. */
  function toneTable(sample, preview) {
    var out = new Uint8Array(LUT_N + 1), i;
    var enc = new Float64Array(LUT_N + 1);
    for (i = 0; i <= LUT_N; i++) enc[i] = srgbEncode(i / LUT_N);
    if (!preview || sample.length < 1000) {
      for (i = 0; i <= LUT_N; i++) out[i] = Math.round(enc[i] * 255);
      return out;
    }
    // histograms of encoded luma: developed sample (1024 bins) and preview (256 levels)
    var B = 1024, hs = new Float64Array(B), hp = new Float64Array(256), d = preview.data, ns = 0, np = 0;
    for (i = 0; i < sample.length; i++) { hs[Math.min(B - 1, Math.floor(sample[i] * B))]++; ns++; }
    for (i = 0; i < d.length; i += 4) { hp[Math.round(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])]++; np++; }
    // quantile of the preview at fraction q, spreading each 8-bit level over its width
    var cp = new Float64Array(257);
    for (i = 0; i < 256; i++) cp[i + 1] = cp[i] + hp[i] / np;
    function previewAt(q) {
      var k = 0;
      while (k < 255 && cp[k + 1] < q) k++;
      var f = hp[k] ? (q - cp[k]) / (hp[k] / np) : 0.5;
      return Math.max(0, Math.min(255, k - 0.5 + Math.max(0, Math.min(1, f))));
    }
    // curve at each bin edge of the sample, from the middle of the cumulative mass
    var curve = new Float64Array(B + 1), cum = 0;
    curve[0] = 0;
    for (i = 0; i < B; i++) {
      cum += hs[i] / ns;
      curve[i + 1] = previewAt(Math.min(1, Math.max(0, cum - hs[i] / ns / 2)));
    }
    curve[B] = Math.max(curve[B], 255);
    // smooth a little and keep it rising
    var sm = new Float64Array(B + 1);
    for (i = 0; i <= B; i++) {
      var s = 0, w = 0;
      for (var k = -6; k <= 6; k++) { var j = i + k; if (j >= 0 && j <= B) { s += curve[j]; w++; } }
      sm[i] = s / w;
    }
    sm[0] = Math.min(sm[0], curve[0]);
    for (i = 1; i <= B; i++) if (sm[i] < sm[i - 1]) sm[i] = sm[i - 1];
    for (i = 0; i <= LUT_N; i++) {
      var x = enc[i] * B, k0 = Math.min(B - 1, Math.floor(x)), f = x - k0;
      out[i] = Math.max(0, Math.min(255, Math.round(sm[k0] * (1 - f) + sm[k0 + 1] * f)));
    }
    return out;
  }

  // ---------------------------------------------------------------- develop

  // ---------------------------------------------------------------- Panasonic

  // Panasonic CFA tag (0x09): the colours of the top-left 2x2 of the whole sensor
  var PANA_CFA = { 1: [0, 1, 1, 2], 2: [1, 0, 2, 1], 3: [1, 2, 0, 1], 4: [2, 1, 1, 0] };

  /** Panasonic (and Leica-made-by-Panasonic) RAW: a TIFF with magic 0x55 whose IFD0 holds the sensor size (0x02, 0x03),
   *  the image area inside it (0x04..0x07), the CFA (0x09), levels and white balance. Returns null unless the data
   *  is uncompressed (12 bits at the top of 16-bit words, as dcraw's unpacked_load_raw with load_flags 4). */
  function panaLayout(t, ifd0) {
    if (!ifd0[2] || !ifd0[3] || !ifd0[273]) return null;
    var fw = t.num(ifd0[2]), fh = t.num(ifd0[3]), off = t.num(ifd0[273]);
    if (!fw || !fh || off + fw * fh * 2 > t.B.length) return null;   // compressed (about 8/7 bytes a pixel)
    var top = ifd0[4] ? t.num(ifd0[4]) : 0, left = ifd0[5] ? t.num(ifd0[5]) : 0;
    var bottom = ifd0[6] ? t.num(ifd0[6]) : fh, right = ifd0[7] ? t.num(ifd0[7]) : fw;
    if (!(top < bottom && bottom <= fh && left < right && right <= fw)) { top = left = 0; bottom = fh; right = fw; }
    return { fw: fw, fh: fh, off: off, top: top, left: left, w: right - left, h: bottom - top };
  }

  /** The image area of a Panasonic RAW, normalised to the shape sensor() returns. */
  function panaSensor(t, ifd0, L) {
    var w = L.w, h = L.h, data = new Uint16Array(w * h), B = t.B;
    for (var y = 0; y < h; y++) {
      var p = L.off + ((y + L.top) * L.fw + L.left) * 2, r = y * w;
      for (var x = 0; x < w; x++, p += 2) data[r + x] = (B[p] | B[p + 1] << 8) >> 4;
    }
    var cfa = shiftCfa(PANA_CFA[ifd0[9] ? t.num(ifd0[9]) : 0] || [0, 1, 1, 2], L.top, L.left), k;
    var black = 0, n = 0;
    for (k = 0x1c; k <= 0x1e; k++) if (ifd0[k]) { black += t.num(ifd0[k]); n++; }
    black = n ? black / n : 0;
    var white = ifd0[0x0e] ? t.num(ifd0[0x0e]) : 4095;
    var wb = null;
    if (ifd0[0x24] && ifd0[0x25] && ifd0[0x26]) wb = [t.num(ifd0[0x24]), t.num(ifd0[0x25]), t.num(ifd0[0x26])];
    else if (ifd0[0x11] && ifd0[0x12]) wb = [t.num(ifd0[0x11]), 256, t.num(ifd0[0x12])];   // red, blue x256 of green
    if (wb && !(wb[0] > 0 && wb[1] > 0 && wb[2] > 0)) wb = null;
    return { w: w, h: h, data: data, cfa: cfa, black: black, white: white, wb: wb };
  }

  /** Parses an ARW or Panasonic RAW file. Returns its metadata, its JPEG preview (bytes) and develop(previewImageData). */
  function open(buffer) {
    var B = new Uint8Array(buffer);
    var le = B[0] === 0x49 && B[1] === 0x49;
    if (!(le || B[0] === 0x4d && B[1] === 0x4d)) throw new Error('not a TIFF-based raw file');
    var t = new Tiff(B, le), magic = t.u16(2);
    if (magic !== 42 && magic !== 0x55) throw new Error('not a TIFF-based raw file');
    // walk IFD0, its chain, SubIFDs and the EXIF IFD
    var ifds = [], seen = {};
    function walk(off) {
      if (!off || seen[off] || off >= B.length - 2 || ifds.length > 32) return;
      seen[off] = true;
      var d = t.ifd(off);
      ifds.push(d);
      if (d[330]) t.nums(d[330]).forEach(walk);
      if (d[34665]) walk(t.num(d[34665]));
    }
    for (var off = t.u32(4), n = 0; off && off < B.length - 2 && !seen[off] && n < 8; n++) {
      walk(off);
      off = t.ifd(off)._next;
    }
    if (!ifds.length) throw new Error('no IFD');
    var ifd0 = ifds[0];
    var make = ifd0[271] ? t.str(ifd0[271]) : '', model = ifd0[272] ? t.str(ifd0[272]) : '';
    var orientation = ifd0[274] ? t.num(ifd0[274]) : 1;

    // the biggest embedded JPEG is the preview
    var preview = null;
    ifds.forEach(function (d) {
      if (d[513] && d[514]) {
        var o = t.num(d[513]), n = t.num(d[514]);
        if (o + n <= B.length && B[o] === 0xff && B[o + 1] === 0xd8 && (!preview || n > preview.length)) preview = B.subarray(o, o + n);
      }
    });

    var pana = magic === 0x55 ? panaLayout(t, ifd0) : null;
    var raw = magic === 42 ? ifds.filter(function (d) { return d[262] && t.num(d[262]) === 32803 && d[256] && d[257]; })[0] : null;   // CFA
    // a Sony file shot with another Creative Style has a preview in that style: develop as Standard instead
    var style = magic === 42 ? creativeStyle(t, ifds) : null;
    var standard = !style || (style.name === 'Standard' || style.name === 'ST') && !style.contrast;
    return {
      make: make,
      model: model,
      orientation: orientation,
      preview: preview,
      style: style,
      supported: !!(raw || pana),
      develop: function (previewPixels) {
        if (!raw && !pana) throw new Error('no readable raw image in this file');
        return develop(pana ? panaSensor(t, ifd0, pana) : sensor(t, ifd0, raw), model, orientation,
          standard ? previewPixels : null, standard ? null : STANDARD_TONE);
      }
    };
  }

  /** The CFA of a picture cut from another one at (top, left). */
  function shiftCfa(cfa, top, left) {
    var out = [];
    for (var k = 0; k < 4; k++) out.push(cfa[((k >> 1) + top & 1) * 2 + ((k & 1) + left & 1)]);
    return out;
  }

  /** The area the camera's own JPEG shows, from the DNG DefaultCrop tags of the raw IFD, or null.
   *  Lossless files are padded out to whole 512-pixel tiles, so this also drops the padding. */
  function defaultCrop(t, raw, w, h) {
    if (!raw[50719] || !raw[50720] || raw[50719].count < 2 || raw[50720].count < 2) return null;
    var x = Math.round(t.num(raw[50719], 0)), y = Math.round(t.num(raw[50719], 1));
    var cw = Math.round(t.num(raw[50720], 0)), ch = Math.round(t.num(raw[50720], 1));
    if (!(x >= 0 && y >= 0 && cw > 16 && ch > 16 && x + cw <= w && y + ch <= h) || (cw === w && ch === h)) return null;
    return { x: x, y: y, w: cw, h: ch };
  }

  /** The raw data of a Sony file as {w, h, data, cfa, black, white, wb}, levels in the units of data. */
  function sensor(t, ifd0, raw) {
    var w = t.num(raw[256]), h = t.num(raw[257]), bps = raw[258] ? t.num(raw[258]) : 14;
    var comp = raw[259] ? t.num(raw[259]) : 1, data, bits = bps;
    if (comp === 7 && raw[324]) {
      data = ljpegTiles(t, raw, w, h);
    } else {
      var off = t.num(raw[273]), bytes = raw[279] ? t.num(raw[279]) : t.B.length - off;
      if (bytes >= w * h * 2) {
        data = new Uint16Array(w * h);
        for (var i = 0, p = off; i < data.length; i++, p += 2) data[i] = t.le ? t.B[p] | t.B[p + 1] << 8 : t.B[p] << 8 | t.B[p + 1];
      } else if (bytes >= w * h) {
        data = arw2(t.B, off, w, h, arw2Curve(t, raw));
        bits = 14;
      } else {
        throw new Error('unsupported raw compression ' + comp);
      }
    }
    var cfa = raw[33422] ? t.nums(raw[33422]).slice(0, 4) : [0, 1, 1, 2];
    var meta = sr2(t, ifd0);
    var range = 1 << bits;
    // SR2 levels are in 14-bit units; 12-bit files have them scaled down
    var scale = bits < 14 ? range / 16384 : 1;
    var black = (meta.black || 512) * scale;
    var white = meta.white ? meta.white * scale : range - 1;
    var crop = defaultCrop(t, raw, w, h);
    if (crop) {
      var cut = new Uint16Array(crop.w * crop.h);
      for (var y = 0; y < crop.h; y++) cut.set(data.subarray((y + crop.y) * w + crop.x, (y + crop.y) * w + crop.x + crop.w), y * crop.w);
      data = cut;
      cfa = shiftCfa(cfa, crop.y, crop.x);
      w = crop.w;
      h = crop.h;
    }
    return { w: w, h: h, data: data, cfa: cfa, black: black, white: white, wb: meta.wb };
  }

  /** Develops sensor data (see sensor()) into RGBA pixels, turned by the EXIF orientation. The tones follow
   *  toneCurve when given (see curveTable), else the preview's (see toneTable). */
  function develop(s, model, orientation, previewPixels, toneCurve) {
    var w = s.w, h = s.h, data = s.data, cfa = s.cfa, black = s.black, white = s.white;
    var wb = s.wb || [2, 1, 1.5];
    var y, x;
    var gmin = Math.min(wb[0], wb[1], wb[2]);
    wb = wb.map(function (v) { return v / gmin; });

    // normalise in place: black removed, white balanced, clipped, 0..65535
    var maps = [0, 1, 2, 3].map(function (k) {
      var c = cfa[k], m = new Uint16Array(0x10000), s = wb[c] / (white - black);
      for (var v = 0; v < 0x10000; v++) m[v] = Math.round(Math.max(0, Math.min(1, (v - black) * s)) * 65535);
      return m;
    });
    for (y = 0; y < h; y++) {
      var m0 = maps[(y & 1) * 2], m1 = maps[(y & 1) * 2 + 1], r = y * w;
      for (x = 0; x < w; x += 2) { data[r + x] = m0[data[r + x]]; if (x + 1 < w) data[r + x + 1] = m1[data[r + x + 1]]; }
    }

    var M = camToSrgb(model);
    // a quick half-size development of every 8th Bayer quad, for the tone curve
    var sample = [];
    if (previewPixels) {
      for (y = 0; y + 1 < h; y += 16) {
        for (x = 0; x + 1 < w; x += 16) {
          var q = [0, 0, 0];
          q[cfa[0]] += data[y * w + x]; q[cfa[1]] += data[y * w + x + 1];
          q[cfa[2]] += data[(y + 1) * w + x]; q[cfa[3]] += data[(y + 1) * w + x + 1];
          q[1] /= 2;
          var lr = Math.min(1, Math.max(0, (M[0] * q[0] + M[1] * q[1] + M[2] * q[2]) / 65535));
          var lg = Math.min(1, Math.max(0, (M[3] * q[0] + M[4] * q[1] + M[5] * q[2]) / 65535));
          var lb = Math.min(1, Math.max(0, (M[6] * q[0] + M[7] * q[1] + M[8] * q[2]) / 65535));
          sample.push(0.2126 * srgbEncode(lr) + 0.7152 * srgbEncode(lg) + 0.0722 * srgbEncode(lb));
        }
      }
    }
    var tone = toneCurve ? curveTable(toneCurve) : toneTable(sample, previewPixels);

    // output size and where each pixel goes for the EXIF orientation
    var turn = orientation >= 5 && orientation <= 8;
    var ow = turn ? h : w, oh = turn ? w : h;
    var rgba = new Uint8ClampedArray(ow * oh * 4);
    function dest(x, y) {
      switch (orientation) {
        case 2: return y * ow + (w - 1 - x);
        case 3: return (h - 1 - y) * ow + (w - 1 - x);
        case 4: return (h - 1 - y) * ow + x;
        case 5: return x * ow + y;
        case 6: return x * ow + (h - 1 - y);
        case 7: return (w - 1 - x) * ow + (h - 1 - y);
        case 8: return (w - 1 - x) * ow + y;
        default: return y * ow + x;
      }
    }
    var step = orientation === 1 ? 4 : 0;   // plain orientation: consecutive pixels
    var k = 1 / 65535 * LUT_N / 8;          // kernels sum to 8x the value; to LUT index

    // Malvar-He-Cutler demosaic; rows and columns past the edge are mirrored (keeps the CFA colour)
    var col = [0, 0, 0];
    function at(xx, yy) {
      if (xx < 0) xx = -xx; else if (xx >= w) xx = 2 * (w - 1) - xx;
      if (yy < 0) yy = -yy; else if (yy >= h) yy = 2 * (h - 1) - yy;
      return data[yy * w + xx];
    }
    for (y = 0; y < h; y++) {
      var o = step ? y * w * 4 : 0;
      var edgeY = y < 2 || y >= h - 2;
      var cfaRow = (y & 1) * 2;
      for (x = 0; x < w; x++) {
        var c = cfa[cfaRow + (x & 1)], C, N1, S1, E1, W1, N2, S2, E2, W2, D;
        if (edgeY || x < 2 || x >= w - 2) {
          C = at(x, y); N1 = at(x, y - 1); S1 = at(x, y + 1); E1 = at(x + 1, y); W1 = at(x - 1, y);
          N2 = at(x, y - 2); S2 = at(x, y + 2); E2 = at(x + 2, y); W2 = at(x - 2, y);
          D = at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1);
        } else {
          var i0 = y * w + x;
          C = data[i0]; N1 = data[i0 - w]; S1 = data[i0 + w]; E1 = data[i0 + 1]; W1 = data[i0 - 1];
          N2 = data[i0 - 2 * w]; S2 = data[i0 + 2 * w]; E2 = data[i0 + 2]; W2 = data[i0 - 2];
          D = data[i0 - w - 1] + data[i0 - w + 1] + data[i0 + w - 1] + data[i0 + w + 1];
        }
        var cross2 = N2 + S2 + E2 + W2;
        if (c === 1) {
          var hk = 5 * C + 4 * (W1 + E1) - D - (W2 + E2) + 0.5 * (N2 + S2);
          var vk = 5 * C + 4 * (N1 + S1) - D - (N2 + S2) + 0.5 * (W2 + E2);
          col[1] = 8 * C;
          if (cfa[cfaRow + ((x + 1) & 1)] === 0) { col[0] = hk; col[2] = vk; } else { col[0] = vk; col[2] = hk; }
        } else {
          col[c] = 8 * C;
          col[1] = 4 * C + 2 * (N1 + S1 + E1 + W1) - cross2;
          col[2 - c] = 6 * C + 2 * D - 1.5 * cross2;
        }
        var R = col[0], G = col[1], Bl = col[2];
        var vr = (M[0] * R + M[1] * G + M[2] * Bl) * k, vg = (M[3] * R + M[4] * G + M[5] * Bl) * k, vb = (M[6] * R + M[7] * G + M[8] * Bl) * k;
        var d = step ? o + x * 4 : dest(x, y) * 4;
        rgba[d] = tone[vr <= 0 ? 0 : vr >= LUT_N ? LUT_N : (vr + 0.5) | 0];
        rgba[d + 1] = tone[vg <= 0 ? 0 : vg >= LUT_N ? LUT_N : (vg + 0.5) | 0];
        rgba[d + 2] = tone[vb <= 0 ? 0 : vb >= LUT_N ? LUT_N : (vb + 0.5) | 0];
        rgba[d + 3] = 255;
      }
    }
    return { width: ow, height: oh, data: rgba, known: !!CAMERAS[model] };
  }

  /** True when the file name says this is a raw file raw.js may read (Sony, Panasonic). */
  function isRaw(name) {
    return /\.(arw|srf|sr2|raw)$/i.test(name || '');
  }

  window.CameraRaw = { open: open, isRaw: isRaw };
})();
