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

  /** Output tones (0..255, unrounded) from a fixed curve such as STANDARD_TONE (knots evenly spaced in encoded sRGB). */
  function curveTable(curve) {
    var out = new Float32Array(LUT_N + 1), n = curve.length - 1;
    for (var i = 0; i <= LUT_N; i++) {
      var x = srgbEncode(i / LUT_N) * n, k = Math.min(n - 1, Math.floor(x));
      out[i] = curve[k] + (curve[k + 1] - curve[k]) * (x - k);
    }
    return out;
  }

  /** Output tones (0..255, unrounded): each channel goes through the curve that gives the developed picture the
   *  brightness distribution (histogram of luma) of the camera's JPEG preview. Without a preview, plain sRGB. */
  function toneTable(sample, preview) {
    var out = new Float32Array(LUT_N + 1), i;
    var enc = new Float64Array(LUT_N + 1);
    for (i = 0; i <= LUT_N; i++) enc[i] = srgbEncode(i / LUT_N);
    if (!preview || sample.length < 1000) {
      for (i = 0; i <= LUT_N; i++) out[i] = enc[i] * 255;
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
      out[i] = Math.max(0, Math.min(255, sm[k0] * (1 - f) + sm[k0 + 1] * f));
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
      },
      /** develop() with the slow part on workers (see developAsync); a promise of the same result. */
      developAsync: function (previewPixels) {
        if (!raw && !pana) return Promise.reject(new Error('no readable raw image in this file'));
        try {
          return developAsync(pana ? panaSensor(t, ifd0, pana) : sensor(t, ifd0, raw), model, orientation,
            standard ? previewPixels : null, standard ? null : STANDARD_TONE);
        } catch (e) {
          return Promise.reject(e);
        }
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

  /** For Sony files without DefaultCrop tags: the columns at the right that hold no picture (they come out as
   *  horizontal streaks), by raw width, as dcraw trims them. Returns the area to keep, or null. */
  function sonyTrim(w, h, model) {
    var cut = w === 4288 ? 32 : w === 4928 ? (h < 3280 ? 8 : 0) : w === 5504 ? (h > 3664 ? 8 : 32) :
      w === 6048 ? (/RX1|A99/.test(model) ? 30 : 24) : w === 7392 ? 30 : w === 8000 ? 32 : 0;
    return cut ? { x: 0, y: 0, w: w - cut, h: h } : null;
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
    var crop = defaultCrop(t, raw, w, h) || sonyTrim(w, h, ifd0[272] ? t.str(ifd0[272]) : '');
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

  // ---------------------------------------------------------------- noise

  // Cameras smooth noise in their own JPEGs; a plain development shows grain and coloured blotches, which film looks
  // make stronger. Development runs in strips of rows, each with a margin above and below for the filters.
  // The filters work on Y (luma) and on B - Y, R - Y (chroma) of the toned picture, 0..255 unrounded, and how much
  // they smooth follows the noise measured in the picture (noiseLevel), so clean files are left nearly as they are.
  // Each filter also runs again at a coarser size (luma at half and quarter size, chroma at quarter size): the
  // fine filters only reach a couple of pixels, and blotches a few to tens of pixels wide would stay, which
  // film looks that add contrast make plain in skies. The coarse result comes back as the change it made, scaled up.
  // The margin covers the quarter-size filters (4 x radius 3, at a strip start that is a multiple of 4).
  var NR_STRIP = 256, NR_MARGIN = 16;
  var NR_LUMA = 2, NR_CHROMA = 3;    // filter ranges in units of the measured noise
  var NR_RANGE = new Float32Array(1025);   // exp(-u / 2) at u = i / 64; the last entry stays 0
  for (var nri = 0; nri < 1024; nri++) NR_RANGE[nri] = Math.exp(-nri / 128);
  var NR_LUMA_R = 2, NR_CHROMA_R = 3, NR_COARSE_R = 3;   // filter radii (chroma and coarse luma in their own pixels)
  var NR_LUMA_SPACE = gaussian(NR_LUMA_R, 1.5), NR_CHROMA_SPACE = gaussian(NR_CHROMA_R, 2);
  var NR_COARSE_SPACE = gaussian(NR_COARSE_R, 1.5);

  /** Weights of a 1-D gaussian with standard deviation s at -r..r. */
  function gaussian(r, s) {
    var out = new Float32Array(2 * r + 1);
    for (var t = -r; t <= r; t++) out[t + r] = Math.exp(-t * t / (2 * s * s));
    return out;
  }

  /** Working planes for `rows` rows of width w: Y, U (B - Y), V (R - Y), filtered luma L, their half-size versions
   *  hY, hU, hV, the half-size chroma between filter passes tU, tV and when filtered fU, fV, and quarter-size
   *  planes qY, qU, qV with work space qA..qD for the coarse filters. */
  function planes(w, rows) {
    var n = w * rows, hw = (w + 1) >> 1, hr = (rows + 1) >> 1, m = hw * hr, q = ((hw + 1) >> 1) * ((hr + 1) >> 1);
    return {
      Y: new Float32Array(n), U: new Float32Array(n), V: new Float32Array(n), L: new Float32Array(n),
      hY: new Float32Array(m), hU: new Float32Array(m), hV: new Float32Array(m),
      tU: new Float32Array(m), tV: new Float32Array(m), fU: new Float32Array(m), fV: new Float32Array(m),
      qY: new Float32Array(q), qU: new Float32Array(q), qV: new Float32Array(q),
      qA: new Float32Array(q), qB: new Float32Array(q), qC: new Float32Array(q), qD: new Float32Array(q)
    };
  }

  /** Half size of plane src (w x n) into dst: the mean of each 2x2. */
  function halvePlane(src, w, n, dst) {
    var hw = (w + 1) >> 1, hn = (n + 1) >> 1;
    for (var hy = 0; hy < hn; hy++) {
      var ra = 2 * hy * w, rb = Math.min(n - 1, 2 * hy + 1) * w;
      for (var hx = 0, j = hy * hw; hx < hw; hx++, j++) {
        var xa = 2 * hx, xb = Math.min(w - 1, xa + 1);
        dst[j] = (src[ra + xa] + src[ra + xb] + src[rb + xa] + src[rb + xb]) * 0.25;
      }
    }
  }

  /** Adds to rows r0..r1-1 of dst (w wide, n rows) the half-size plane d scaled up by linear interpolation
   *  (the same sampling as the chroma in develop). */
  function addScaledUp(dst, d, w, n, r0, r1) {
    var hw = (w + 1) >> 1, hn = (n + 1) >> 1;
    for (var y = r0; y < r1; y++) {
      var fy = Math.min(hn - 1, Math.max(0, (y - 0.5) / 2)), y0 = fy | 0, wy = fy - y0;
      var ra = y0 * hw, rb = Math.min(hn - 1, y0 + 1) * hw, o = y * w;
      var p = d[ra], q = d[rb];   // x = 0 (fx clamps to 0)
      dst[o] += p + (q - p) * wy;
      for (var x = 1; x < w; x++) {
        var fx = (x - 0.5) * 0.5, x0 = fx | 0, x1 = x0 + 1 < hw ? x0 + 1 : hw - 1, wx = fx - x0;
        if (x0 >= hw - 1) { x0 = x1 = hw - 1; wx = 0; }
        var a = d[ra + x0] + (d[ra + x1] - d[ra + x0]) * wx, b = d[rb + x0] + (d[rb + x1] - d[rb + x0]) * wx;
        dst[o + x] += a + (b - a) * wy;
      }
    }
  }

  /** Half-size planes of the first n rows: the mean of each 2x2. */
  function halve(P, w, n) {
    var hw = (w + 1) >> 1, hn = (n + 1) >> 1, Y = P.Y, U = P.U, V = P.V;
    for (var hy = 0; hy < hn; hy++) {
      var ra = 2 * hy * w, rb = Math.min(n - 1, 2 * hy + 1) * w;
      for (var hx = 0; hx < hw; hx++) {
        var xa = 2 * hx, xb = Math.min(w - 1, xa + 1), j = hy * hw + hx;
        P.hY[j] = (Y[ra + xa] + Y[ra + xb] + Y[rb + xa] + Y[rb + xb]) * 0.25;
        P.hU[j] = (U[ra + xa] + U[ra + xb] + U[rb + xa] + U[rb + xb]) * 0.25;
        P.hV[j] = (V[ra + xa] + V[ra + xb] + V[rb + xa] + V[rb + xb]) * 0.25;
      }
    }
  }

  /** Adds to out, for each 8x8 block of plane A (w wide, n rows), the mean square difference of pixels two apart,
   *  leaving out blocks that are clipped or nearly black in the luma plane G. */
  function blockNoise(A, G, w, n, out) {
    for (var by = 0; by + 8 <= n; by += 8) {
      for (var bx = 0; bx + 10 <= w; bx += 8) {
        var s = 0, gmax = 0, gsum = 0;
        for (var y = by; y < by + 8; y++) {
          for (var x = bx, i = y * w + bx; x < bx + 8; x++, i++) {
            var d = A[i] - A[i + 2], g = G[i];
            s += d * d; gsum += g;
            if (g > gmax) gmax = g;
          }
        }
        if (gmax < 250 && gsum > 64 * 4) out.push(s / 64);
      }
    }
  }

  /** Noise of the developed picture as standard deviations (0..255): y of full-size luma, hy and c of half-size
   *  luma and chroma. From blocks in bands spread over the picture; the quietest fifth of the blocks stands for
   *  flat areas, so detail is not taken for noise. */
  function noiseLevel(demosaic, w, h, P) {
    var rows = Math.min(32, h), bands = Math.max(1, Math.min(16, Math.floor(h / rows)));
    var hw = (w + 1) >> 1, ly = [], lhy = [], lhu = [], lhv = [];
    for (var k = 0; k < bands; k++) {
      var y0 = Math.floor((h - rows) * (k + 0.5) / bands) & ~1;
      demosaic(y0, y0 + rows, P);
      halve(P, w, rows);
      blockNoise(P.Y, P.Y, w, rows, ly);
      blockNoise(P.hY, P.hY, hw, rows >> 1, lhy);
      blockNoise(P.hU, P.hY, hw, rows >> 1, lhu);
      blockNoise(P.hV, P.hY, hw, rows >> 1, lhv);
    }
    function sd(list) {
      if (!list.length) return 0;
      list.sort(function (a, b) { return a - b; });
      return Math.sqrt(list[Math.floor(list.length * 0.2)] / 2);
    }
    return { y: sd(ly), hy: sd(lhy), c: (sd(lhu) + sd(lhv)) / 2 };
  }

  /** Smooths rows r0..r1-1 of the n rows in P: luma into L, chroma at half size into fU, fV.
   *  All filters are bilateral and separable (a pass along rows, then one along columns). */
  function denoise(P, w, n, r0, r1, noise) {
    halve(P, w, n);   // U and V are free after this; U holds the luma between passes
    var sy = Math.max(0.05, noise.y * NR_LUMA), inv = 64 / (sy * sy);
    smoothLuma(P.Y, P.U, w, n, Math.max(0, r0 - NR_LUMA_R), Math.min(n, r1 + NR_LUMA_R), 1, inv);
    smoothLuma(P.U, P.L, w, n, r0, r1, w, inv);
    var hw = (w + 1) >> 1, hn = (n + 1) >> 1;
    var sc = Math.max(0.05, noise.c * NR_CHROMA), sl = Math.max(0.05, noise.hy * NR_CHROMA);
    var invC = 64 / (2 * sc * sc), invL = 64 / (sl * sl);
    smoothChroma(P.hY, P.hU, P.hV, P.tU, P.tV, hw, hn, 1, invC, invL);
    smoothChroma(P.hY, P.tU, P.tV, P.fU, P.fV, hw, hn, hw, invC, invL);

    // coarse levels: each filter's change at the next size down is added back scaled up
    var qw = (hw + 1) >> 1, qn = (hn + 1) >> 1, qm = qw * qn, i;
    var sh = Math.max(0.05, noise.hy * NR_LUMA), invH = 64 / (sh * sh);
    halvePlane(P.hY, hw, hn, P.qY);
    // chroma at quarter size, on the filtered half-size chroma
    halvePlane(P.fU, hw, hn, P.qU);
    halvePlane(P.fV, hw, hn, P.qV);
    smoothChroma(P.qY, P.qU, P.qV, P.qA, P.qB, qw, qn, 1, invC, invL);
    smoothChroma(P.qY, P.qA, P.qB, P.qC, P.qD, qw, qn, qw, invC, invL);
    for (i = 0; i < qm; i++) { P.qC[i] -= P.qU[i]; P.qD[i] -= P.qV[i]; }
    addScaledUp(P.fU, P.qC, hw, hn, 0, hn);
    addScaledUp(P.fV, P.qD, hw, hn, 0, hn);
    // luma at quarter and half size, on the unfiltered luma; both changes meet at half size (tU), then go to L
    smoothPlane(P.qY, P.qA, qw, qn, 1, invH);
    smoothPlane(P.qA, P.qB, qw, qn, qw, invH);
    for (i = 0; i < qm; i++) P.qB[i] -= P.qY[i];
    smoothPlane(P.hY, P.tV, hw, hn, 1, invH);
    smoothPlane(P.tV, P.tU, hw, hn, hw, invH);
    for (i = 0; i < hw * hn; i++) P.tU[i] -= P.hY[i];
    addScaledUp(P.tU, P.qB, hw, hn, 0, hn);
    addScaledUp(P.L, P.tU, w, n, r0, r1);
  }

  /** One pass of the coarse luma filter (radius NR_COARSE_R) over src (w x n) into dst, along rows (step 1) or
   *  columns (step w). */
  function smoothPlane(src, dst, w, n, step, inv) {
    var S = NR_COARSE_SPACE, r = NR_COARSE_R, len = step === 1 ? w : n, s0 = S[0], s1 = S[1], s2 = S[2], s3 = S[3];
    var s2x = 2 * step, s3x = 3 * step;
    for (var y = 0; y < n; y++) {
      for (var x = 0, i = y * w; x < w; x++, i++) {
        var pos = step === 1 ? x : y, c = src[i];
        if (pos >= 3 && pos < len - 3) {   // the usual case written out (radius 3)
          var a = src[i - s3x], b = src[i - s2x], e = src[i - step], f = src[i + step], g = src[i + s2x], k = src[i + s3x];
          var wa = s0 * rangeWeight(a - c, inv), wb = s1 * rangeWeight(b - c, inv), we = s2 * rangeWeight(e - c, inv);
          var wf = s2 * rangeWeight(f - c, inv), wg = s1 * rangeWeight(g - c, inv), wk = s0 * rangeWeight(k - c, inv);
          dst[i] = (s3 * c + wa * a + wb * b + we * e + wf * f + wg * g + wk * k) / (s3 + wa + wb + we + wf + wg + wk);
          continue;
        }
        var t0 = pos < r ? -pos : -r, t1 = pos + r >= len ? len - 1 - pos : r, sum = 0, ws = 0;
        for (var t = t0; t <= t1; t++) {
          var v = src[i + t * step], wt = S[t + r] * rangeWeight(v - c, inv);
          sum += wt * v; ws += wt;
        }
        dst[i] = sum / ws;
      }
    }
  }

  /** One pass of the luma filter over rows r0..r1-1 of src (w x n) into dst, along rows (step 1) or columns
   *  (step w). inv scales a squared difference to an NR_RANGE index. */
  function smoothLuma(src, dst, w, n, r0, r1, step, inv) {
    var S = NR_LUMA_SPACE, r = NR_LUMA_R, len = step === 1 ? w : n, s0 = S[0], s1 = S[1], s2 = S[2];
    for (var y = r0; y < r1; y++) {
      for (var x = 0, i = y * w; x < w; x++, i++) {
        var pos = step === 1 ? x : y, c = src[i];
        if (pos >= 2 && pos < len - 2) {   // the usual case written out (radius 2), twice as fast
          var a = src[i - 2 * step], b = src[i - step], e = src[i + step], f = src[i + 2 * step];
          var wa = s0 * rangeWeight(a - c, inv), wb = s1 * rangeWeight(b - c, inv);
          var we = s1 * rangeWeight(e - c, inv), wf = s0 * rangeWeight(f - c, inv);
          dst[i] = (s2 * c + wa * a + wb * b + we * e + wf * f) / (s2 + wa + wb + we + wf);
          continue;
        }
        var t0 = pos < r ? -pos : -r, t1 = pos + r >= len ? len - 1 - pos : r, sum = 0, ws = 0;
        for (var t = t0; t <= t1; t++) {
          var v = src[i + t * step], wt = S[t + r] * rangeWeight(v - c, inv);
          sum += wt * v; ws += wt;
        }
        dst[i] = sum / ws;
      }
    }
  }

  /** Bilateral weight of a difference d; inv scales d * d to an NR_RANGE index. */
  function rangeWeight(d, inv) {
    var u = d * d * inv;
    return u < 1024 ? NR_RANGE[u | 0] : 0;
  }

  /** One pass of the chroma filter over the half-size planes (hw x hn): sU, sV into dU, dV, along rows (step 1)
   *  or columns (step hw). It also stops at edges of the luma gY; invC and invL scale squared chroma and luma
   *  differences to an NR_RANGE index. */
  function smoothChroma(gY, sU, sV, dU, dV, hw, hn, step, invC, invL) {
    var S = NR_CHROMA_SPACE, R = NR_RANGE, r = NR_CHROMA_R, len = step === 1 ? hw : hn;
    for (var y = 0; y < hn; y++) {
      for (var x = 0, j = y * hw; x < hw; x++, j++) {
        var pos = step === 1 ? x : y, t0 = pos < r ? -pos : -r, t1 = pos + r >= len ? len - 1 - pos : r;
        var cy = gY[j], cu = sU[j], cv = sV[j], su = 0, sv = 0, ws = 0;
        for (var t = t0; t <= t1; t++) {
          var q = j + t * step, a = gY[q] - cy, bu = sU[q], bv = sV[q], du = bu - cu, dv = bv - cv;
          var e = (du * du + dv * dv) * invC + a * a * invL;
          if (e < 1024) { var wt = S[t + r] * R[e | 0]; su += wt * bu; sv += wt * bv; ws += wt; }
        }
        dU[j] = su / ws; dV[j] = sv / ws;
      }
    }
  }

  /** Hot and dead photosites in normalised sensor data (in place): a value far outside its 8 same-colour
   *  neighbours two pixels away becomes the mean of the nearest four. */
  function fixDefects(data, w, h) {
    for (var y = 2; y < h - 2; y++) {
      for (var x = 2, i = y * w + 2; x < w - 2; x++, i++) {
        var c = data[i], n = data[i - 2 * w], s = data[i + 2 * w], e = data[i + 2], v = data[i - 2];
        var lo = n < s ? n : s, hi = n < s ? s : n;
        if (e < lo) lo = e; else if (e > hi) hi = e;
        if (v < lo) lo = v; else if (v > hi) hi = v;
        if (c <= hi * 2 + 4096 && c * 2 + 4096 >= lo) continue;
        var d1 = data[i - 2 * w - 2], d2 = data[i - 2 * w + 2], d3 = data[i + 2 * w - 2], d4 = data[i + 2 * w + 2];
        lo = Math.min(lo, d1, d2, d3, d4); hi = Math.max(hi, d1, d2, d3, d4);
        if (c > hi * 2 + 4096 || c * 2 + 4096 < lo) data[i] = (n + s + e + v + 2) >> 2;
      }
    }
  }

  /** Develops sensor data (see sensor()) into RGBA pixels, turned by the EXIF orientation. The tones follow
   *  toneCurve when given (see curveTable), else the preview's (see toneTable). */
  function develop(s, model, orientation, previewPixels, toneCurve) {
    var J = prepare(s, model, orientation, previewPixels, toneCurve);
    var P = planes(J.w, NR_STRIP + 2 * NR_MARGIN), out = new Uint8ClampedArray(NR_STRIP * J.w * 4);
    for (var y0 = 0; y0 < J.h; y0 += NR_STRIP) {
      var y1 = Math.min(J.h, y0 + NR_STRIP);
      developRows(J.data, 0, J.w, J.h, J.cfa, J.M, J.k, J.tone, J.noise, y0, y1, P, out);
      place(J, y0, y1, out);
    }
    return { width: J.ow, height: J.oh, data: J.rgba, known: !!CAMERAS[model] };
  }

  /** The work develop() does before the strips: levels, defects, colour matrix, tones and noise level, and the
   *  RGBA picture to write into. */
  function prepare(s, model, orientation, previewPixels, toneCurve) {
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
    fixDefects(data, w, h);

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
    var k = 1 / 65535 * LUT_N / 8;          // kernels sum to 8x the value; to LUT index
    var noise = noiseLevel(function (y0, y1, P) { demosaicRows(data, 0, w, h, cfa, M, k, tone, y0, y1, P); },
      w, h, planes(w, Math.min(32, h)));

    // output size: turned for the EXIF orientation
    var turn = orientation >= 5 && orientation <= 8;
    var ow = turn ? h : w, oh = turn ? w : h;
    return { w: w, h: h, data: data, cfa: cfa, M: M, k: k, tone: tone, noise: noise,
      orientation: orientation, ow: ow, oh: oh, rgba: new Uint8ClampedArray(ow * oh * 4) };
  }

  /** Writes rows y0..y1-1 of the developed picture (out, RGBA, w wide, from its start) into J.rgba, turned. */
  function place(J, y0, y1, out) {
    var w = J.w, h = J.h, ow = J.ow, rgba = J.rgba, o = J.orientation;
    if (o < 2 || o > 8) { rgba.set(out.subarray(0, (y1 - y0) * w * 4), y0 * w * 4); return; }
    for (var y = y0, p = 0; y < y1; y++) {
      for (var x = 0; x < w; x++, p += 4) {
        var d;
        switch (o) {
          case 2: d = y * ow + (w - 1 - x); break;
          case 3: d = (h - 1 - y) * ow + (w - 1 - x); break;
          case 4: d = (h - 1 - y) * ow + x; break;
          case 5: d = x * ow + y; break;
          case 6: d = x * ow + (h - 1 - y); break;
          case 7: d = (w - 1 - x) * ow + (h - 1 - y); break;
          default: d = (w - 1 - x) * ow + y;   // 8
        }
        d *= 4;
        rgba[d] = out[p]; rgba[d + 1] = out[p + 1]; rgba[d + 2] = out[p + 2]; rgba[d + 3] = out[p + 3];
      }
    }
  }

  /** Malvar-He-Cutler demosaic of rows y0..y1-1 into the planes of P (row y at (y - y0) * w), as Y, B - Y, R - Y
   *  after the colour matrix M and the tones. src holds the sensor rows from row `base` on (normalised, w wide, the
   *  whole picture h high); rows and columns past the picture's edge are mirrored (keeps the CFA colour), so src
   *  must reach 2 rows past y0..y1-1 where the picture does. */
  function demosaicRows(src, base, w, h, cfa, M, k, tone, y0, y1, P) {
    var PY = P.Y, PU = P.U, PV = P.V, col = [0, 0, 0];
    function at(xx, yy) {
      if (xx < 0) xx = -xx; else if (xx >= w) xx = 2 * (w - 1) - xx;
      if (yy < 0) yy = -yy; else if (yy >= h) yy = 2 * (h - 1) - yy;
      return src[(yy - base) * w + xx];
    }
    for (var y = y0; y < y1; y++) {
      var o = (y - y0) * w;
      var edgeY = y < 2 || y >= h - 2;
      var cfaRow = (y & 1) * 2;
      for (var x = 0; x < w; x++) {
        var c = cfa[cfaRow + (x & 1)], C, N1, S1, E1, W1, N2, S2, E2, W2, D;
        if (edgeY || x < 2 || x >= w - 2) {
          C = at(x, y); N1 = at(x, y - 1); S1 = at(x, y + 1); E1 = at(x + 1, y); W1 = at(x - 1, y);
          N2 = at(x, y - 2); S2 = at(x, y + 2); E2 = at(x + 2, y); W2 = at(x - 2, y);
          D = at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1);
        } else {
          var i0 = (y - base) * w + x;
          C = src[i0]; N1 = src[i0 - w]; S1 = src[i0 + w]; E1 = src[i0 + 1]; W1 = src[i0 - 1];
          N2 = src[i0 - 2 * w]; S2 = src[i0 + 2 * w]; E2 = src[i0 + 2]; W2 = src[i0 - 2];
          D = src[i0 - w - 1] + src[i0 - w + 1] + src[i0 + w - 1] + src[i0 + w + 1];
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
        var tr = tone[vr <= 0 ? 0 : vr >= LUT_N ? LUT_N : (vr + 0.5) | 0];
        var tg = tone[vg <= 0 ? 0 : vg >= LUT_N ? LUT_N : (vg + 0.5) | 0];
        var tb = tone[vb <= 0 ? 0 : vb >= LUT_N ? LUT_N : (vb + 0.5) | 0];
        var ty = 0.299 * tr + 0.587 * tg + 0.114 * tb;
        PY[o + x] = ty; PU[o + x] = tb - ty; PV[o + x] = tr - ty;
      }
    }
  }

  /** Develops rows y0..y1-1 (y0 a multiple of NR_STRIP) in strips of NR_STRIP rows, each demosaiced with NR_MARGIN
   *  rows more above and below for the noise filters, into out (RGBA, w wide, row y0 first, not yet turned).
   *  src is as for demosaicRows; it must reach NR_MARGIN + 2 rows past y0..y1-1. P is planes(w, NR_STRIP + 2 * NR_MARGIN).
   *  Uses nothing from outside but the noise functions and constants, so it also runs in a worker (see rawWorker). */
  function developRows(src, base, w, h, cfa, M, k, tone, noise, y0, y1, P, out) {
    // chroma comes back from half size: each column's two half-size neighbours and the weight of the second
    var hw = (w + 1) >> 1, hx0 = new Int32Array(w), hx1 = new Int32Array(w), wx = new Float32Array(w), x, y;
    for (x = 0; x < w; x++) {
      var fx = Math.min(hw - 1, Math.max(0, (x - 0.5) / 2));
      hx0[x] = fx | 0; hx1[x] = Math.min(hw - 1, hx0[x] + 1); wx[x] = fx - hx0[x];
    }
    for (var s0 = y0; s0 < y1; s0 += NR_STRIP) {
      var s1 = Math.min(y1, s0 + NR_STRIP), a = Math.max(0, s0 - NR_MARGIN), b = Math.min(h, s1 + NR_MARGIN);
      var hn = (b - a + 1) >> 1;
      demosaicRows(src, base, w, h, cfa, M, k, tone, a, b, P);
      denoise(P, w, b - a, s0 - a, s1 - a, noise);
      for (y = s0; y < s1; y++) {
        var row = (y - a) * w, o = (y - y0) * w * 4;
        var fy = Math.min(hn - 1, Math.max(0, (y - a - 0.5) / 2)), hy0 = fy | 0, wy = fy - hy0;
        var ra = hy0 * hw, rb = Math.min(hn - 1, hy0 + 1) * hw;
        for (x = 0; x < w; x++) {
          var p00 = ra + hx0[x], p01 = ra + hx1[x], p10 = rb + hx0[x], p11 = rb + hx1[x], fw = wx[x];
          var tu = (P.fU[p00] * (1 - fw) + P.fU[p01] * fw) * (1 - wy) + (P.fU[p10] * (1 - fw) + P.fU[p11] * fw) * wy;
          var tv = (P.fV[p00] * (1 - fw) + P.fV[p01] * fw) * (1 - wy) + (P.fV[p10] * (1 - fw) + P.fV[p11] * fw) * wy;
          var ty = P.L[row + x], tr = ty + tv, tb = ty + tu, tg = (ty - 0.299 * tr - 0.114 * tb) / 0.587;
          var d = o + x * 4;
          out[d] = tr; out[d + 1] = tg; out[d + 2] = tb; out[d + 3] = 255;
        }
      }
    }
  }

  // ---------------------------------------------------------------- workers

  // The strips are most of the time (about 4 s of 4.6 s for 24 MP) and each one only reads its own rows and
  // margins, so developAsync hands them to workers: each strip gets its sensor rows as a copy and comes back as RGBA,
  // the same bytes develop() writes. As in app.js, a page opened as file:// cannot load a worker from a file, so the
  // worker is made from this file's functions (and the constants they use) through a Blob. The workers are made for
  // one picture and ended after it, so the planes they hold (about 40 MB each for 24 MP) do not stay.

  // 8 were as fast as 16 for 24 MP (16 strips) on 8 cores with 16 threads, at half the memory
  var RAW_WORKERS_MAX = 8;
  var rawWorkersOff = false;   // set when workers cannot be made here

  /** The worker's message handler: {J (w, h, cfa, M, k, tone, noise)} once, then {y0, y1, base, src} for each strip. */
  function rawWorker(e) {
    var m = e.data, me = rawWorker;
    if (m.J) { me.J = m.J; me.P = planes(m.J.w, NR_STRIP + 2 * NR_MARGIN); }
    if (!m.src) return;
    var J = me.J, out = new Uint8ClampedArray((m.y1 - m.y0) * J.w * 4);
    developRows(new Uint16Array(m.src), m.base, J.w, J.h, J.cfa, J.M, J.k, J.tone, J.noise, m.y0, m.y1, me.P, out);
    postMessage({ out: out.buffer }, [out.buffer]);
  }

  /** Source of the worker: the constants and functions developRows uses, in a function of its own like this file. */
  function rawWorkerCode() {
    var consts = { LUT_N: LUT_N, NR_STRIP: NR_STRIP, NR_MARGIN: NR_MARGIN, NR_LUMA: NR_LUMA, NR_CHROMA: NR_CHROMA,
      NR_RANGE: NR_RANGE, NR_LUMA_R: NR_LUMA_R, NR_CHROMA_R: NR_CHROMA_R, NR_COARSE_R: NR_COARSE_R,
      NR_LUMA_SPACE: NR_LUMA_SPACE, NR_CHROMA_SPACE: NR_CHROMA_SPACE, NR_COARSE_SPACE: NR_COARSE_SPACE };
    var code = "(function () {\n'use strict';\n";
    for (var name in consts) {
      var v = consts[name];
      // a number's text gives it back exactly, so the Float32Array values are the same
      code += 'var ' + name + ' = ' + (typeof v === 'number' ? String(v) : 'new Float32Array([' + Array.prototype.join.call(v, ',') + '])') + ';\n';
    }
    return code + [planes, halvePlane, addScaledUp, halve, denoise, smoothPlane, smoothLuma, rangeWeight, smoothChroma,
      demosaicRows, developRows, rawWorker].join('\n\n') + '\nself.onmessage = rawWorker;\n})();\n';
  }

  /** Workers for one picture, or null where they cannot be made. */
  function rawPool() {
    var n = Math.min(RAW_WORKERS_MAX, typeof navigator !== 'undefined' && navigator.hardwareConcurrency || 4), list = [];
    if (rawWorkersOff || n < 2 || typeof Worker === 'undefined' || typeof Blob === 'undefined') return null;
    try {
      var url = URL.createObjectURL(new Blob([rawWorkerCode()], { type: 'text/javascript' }));
      for (var i = 0; i < n; i++) list.push(new Worker(url));
      URL.revokeObjectURL(url);
      return list;
    } catch (e) {
      console.warn('workers not available, raw files develop on the page', e);
      list.forEach(function (wk) { wk.terminate(); });
      rawWorkersOff = true;
      return null;
    }
  }

  /** develop() with the strips on workers; resolves to the same result. Falls back to develop() on the page. */
  function developAsync(s, model, orientation, previewPixels, toneCurve) {
    var J = prepare(s, model, orientation, previewPixels, toneCurve), pool = rawPool();
    var result = { width: J.ow, height: J.oh, data: J.rgba, known: !!CAMERAS[model] };
    var total = Math.ceil(J.h / NR_STRIP);
    function onPage() {
      var P = planes(J.w, NR_STRIP + 2 * NR_MARGIN), out = new Uint8ClampedArray(NR_STRIP * J.w * 4);
      for (var y0 = 0; y0 < J.h; y0 += NR_STRIP) {
        var y1 = Math.min(J.h, y0 + NR_STRIP);
        developRows(J.data, 0, J.w, J.h, J.cfa, J.M, J.k, J.tone, J.noise, y0, y1, P, out);
        place(J, y0, y1, out);
      }
      return result;
    }
    if (!pool || total < 2) return Promise.resolve().then(onPage);
    var setup = { J: { w: J.w, h: J.h, cfa: J.cfa, M: J.M, k: J.k, tone: J.tone, noise: J.noise } };
    return new Promise(function (resolve, reject) {
      var sent = 0, done = 0, over = false;
      function end() { over = true; pool.forEach(function (wk) { wk.terminate(); }); }
      function send(wk) {
        var y0 = sent++ * NR_STRIP, y1 = Math.min(J.h, y0 + NR_STRIP);
        var top = Math.max(0, y0 - NR_MARGIN - 2), bottom = Math.min(J.h, y1 + NR_MARGIN + 2);
        var part = J.data.slice(top * J.w, bottom * J.w);
        wk.onmessage = function (e) {
          if (over) return;
          place(J, y0, y1, new Uint8ClampedArray(e.data.out));
          if (++done === total) { end(); resolve(result); } else if (sent < total) send(wk);
        };
        wk.postMessage({ y0: y0, y1: y1, base: top, src: part.buffer }, [part.buffer]);
      }
      pool.forEach(function (wk) {
        wk.onerror = function (e) {
          if (e.preventDefault) e.preventDefault();
          if (over) return;
          console.warn('raw worker failed, developing on the page', e.message || e);
          end();
          rawWorkersOff = true;
          try { resolve(onPage()); } catch (err) { reject(err); }
        };
        wk.postMessage(setup);
      });
      for (var i = 0; i < pool.length && sent < total; i++) send(pool[i]);
    });
  }

  /** True when the file name says this is a raw file raw.js may read (Sony, Panasonic). */
  function isRaw(name) {
    return /\.(arw|srf|sr2|raw)$/i.test(name || '');
  }

  window.CameraRaw = { open: open, isRaw: isRaw };
})();
