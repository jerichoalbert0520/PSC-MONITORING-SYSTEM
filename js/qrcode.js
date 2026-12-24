// Compact ISO/IEC 18004 QR Code generator (Byte mode, EC Level L, Versions 1-10)
const QRCode = (() => {
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) {
    EXP[i] = EXP[i + 255] = x;
    LOG[x] = i;
    x = (x << 1) ^ (x & 128 ? 0x11d : 0);
  }
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const rsPoly = n => {
    let p = [1];
    for (let i = 0; i < n; i++) {
      const q = [1, EXP[i]], r = new Array(p.length + 1).fill(0);
      for (let j = 0; j < p.length; j++) for (let k = 0; k < 2; k++) r[j + k] ^= mul(p[j], q[k]);
      p = r;
    }
    return p;
  };
  const rsEncode = (data, ecLen) => {
    const gen = rsPoly(ecLen), res = new Uint8Array(ecLen);
    for (const b of data) {
      const f = b ^ res[0];
      res.copyWithin(0, 1);
      res[ecLen - 1] = 0;
      if (f) for (let i = 0; i < ecLen; i++) res[i] ^= mul(gen[i + 1], f);
    }
    return res;
  };

  // [version, dataCapBytes, blocks: [[count, dataLen, ecLen], ...], alignCenters]
  const VERSIONS = [
    [1, 19, [[1, 19, 7]], []],
    [2, 34, [[1, 34, 10]], [6, 18]],
    [3, 55, [[1, 55, 15]], [6, 22]],
    [4, 80, [[1, 80, 20]], [6, 26]],
    [5, 108, [[1, 108, 26]], [6, 30]],
    [6, 136, [[2, 68, 18]], [6, 34]],
    [7, 156, [[2, 78, 20]], [6, 22, 38]],
    [8, 194, [[2, 97, 24]], [6, 24, 42]],
    [9, 232, [[2, 116, 30]], [6, 26, 46]],
    [10, 274, [[2, 68, 18], [2, 69, 18]], [6, 28, 50]]
  ];
  const VER_BITS = { 7: 0x07c94, 8: 0x085bc, 9: 0x09a99, 10: 0x0a4d3 };
  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (((r / 2) | 0) + ((c / 3) | 0)) % 2 === 0,
    (r, c) => ((r * c) % 2 + (r * c) % 3) === 0,
    (r, c) => (((r * c) % 2 + (r * c) % 3) % 2) === 0,
    (r, c) => (((r + c) % 2 + (r * c) % 3) % 2) === 0
  ];

  const formatBits = mask => {
    const data = (1 << 3) | mask; // EC Level L = 01
    let rem = data << 10;
    for (let i = 14; i >= 10; i--) if ((rem >> i) & 1) rem ^= 0x537 << (i - 10);
    return ((data << 10) | rem) ^ 0x5412;
  };

  function encode(text) {
    const bytes = new TextEncoder().encode(String(text));
    const vInfo = VERSIONS.find(([v, cap]) => {
      const overhead = v <= 9 ? 2 : 3;
      return bytes.length + overhead <= cap;
    }) || VERSIONS[VERSIONS.length - 1];
    const [ver, cap, blockSpecs, align] = vInfo;
    const maxBytes = cap - (ver <= 9 ? 2 : 3);
    const payload = bytes.length > maxBytes ? bytes.slice(0, maxBytes) : bytes;

    // Build bit stream
    const bits = [];
    const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(0b0100, 4); // Byte mode
    push(payload.length, ver <= 9 ? 8 : 16);
    for (const b of payload) push(b, 8);
    const capBits = cap * 8;
    for (let i = 0; i < 4 && bits.length < capBits; i++) bits.push(0);
    while (bits.length % 8) bits.push(0);
    const dataCw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      dataCw.push(b);
    }
    for (let pad = 0; dataCw.length < cap; pad++) dataCw.push(pad % 2 === 0 ? 0xec : 0x11);

    // Split into RS blocks & interleave
    const dBlocks = [], eBlocks = [];
    let off = 0;
    for (const [cnt, dLen, eLen] of blockSpecs) {
      for (let i = 0; i < cnt; i++) {
        const blk = dataCw.slice(off, off + dLen);
        off += dLen;
        dBlocks.push(blk);
        eBlocks.push(rsEncode(blk, eLen));
      }
    }
    const finalCw = [];
    const maxD = Math.max(...dBlocks.map(b => b.length));
    for (let i = 0; i < maxD; i++) for (const b of dBlocks) if (i < b.length) finalCw.push(b[i]);
    const maxE = Math.max(...eBlocks.map(b => b.length));
    for (let i = 0; i < maxE; i++) for (const b of eBlocks) if (i < b.length) finalCw.push(b[i]);

    // Build matrix
    const size = 17 + 4 * ver;
    const mat = Array.from({ length: size }, () => new Int8Array(size)); // 0=empty, 1=white, 2=black
    const fn = Array.from({ length: size }, () => new Uint8Array(size));
    const setFn = (r, c, dark) => {
      if (r >= 0 && r < size && c >= 0 && c < size) {
        mat[r][c] = dark ? 2 : 1;
        fn[r][c] = 1;
      }
    };
    const drawFinder = (r0, c0) => {
      for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) {
        const d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
        setFn(r0 + r, c0 + c, d !== 2 && d !== 4);
      }
    };
    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    for (let i = 8; i < size - 8; i++) {
      setFn(6, i, i % 2 === 0);
      setFn(i, 6, i % 2 === 0);
    }
    for (const r0 of align) for (const c0 of align) {
      if (fn[r0][c0]) continue;
      for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) {
        setFn(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
      }
    }
    // Reserve format areas + dark module
    for (let i = 0; i < 9; i++) {
      if (!fn[8][i]) setFn(8, i, false);
      if (!fn[i][8]) setFn(i, 8, false);
    }
    for (let i = 0; i < 8; i++) {
      setFn(8, size - 1 - i, false);
      setFn(size - 1 - i, 8, false);
    }
    setFn(size - 8, 8, true);

    if (VER_BITS[ver]) {
      const vb = VER_BITS[ver];
      for (let i = 0; i < 18; i++) {
        const dark = Boolean((vb >> i) & 1);
        const a = Math.floor(i / 3), b = size - 11 + (i % 3);
        setFn(a, b, dark);
        setFn(b, a, dark);
      }
    }

    // Place data bits
    let bitIdx = 0;
    const totalBits = finalCw.length * 8;
    for (let c = size - 1; c >= 1; c -= 2) {
      if (c === 6) c = 5;
      const up = (((size - 1 - (c < 6 ? c + 1 : c)) / 2) | 0) % 2 === 0;
      for (let i = 0; i < size; i++) {
        const r = up ? size - 1 - i : i;
        for (let dx = 0; dx < 2; dx++) {
          const cc = c - dx;
          if (!fn[r][cc]) {
            const dark = bitIdx < totalBits ? Boolean((finalCw[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) : false;
            mat[r][cc] = dark ? 2 : 1;
            bitIdx++;
          }
        }
      }
    }

    // Choose best mask
    const applyFormat = (m, mask) => {
      const fb = formatBits(mask);
      for (let i = 0; i <= 5; i++) m[8][i] = ((fb >> (14 - i)) & 1) ? 2 : 1;
      m[8][7] = ((fb >> 8) & 1) ? 2 : 1;
      m[8][8] = ((fb >> 7) & 1) ? 2 : 1;
      m[7][8] = ((fb >> 6) & 1) ? 2 : 1;
      for (let i = 9; i < 15; i++) m[14 - i][8] = ((fb >> (14 - i)) & 1) ? 2 : 1;
      for (let i = 0; i < 8; i++) m[8][size - 1 - i] = ((fb >> i) & 1) ? 2 : 1;
      for (let i = 0; i < 7; i++) m[size - 1 - i][8] = ((fb >> (14 - i)) & 1) ? 2 : 1;
    };

    const score = m => {
      let pen = 0, dark = 0;
      for (let r = 0; r < size; r++) {
        let runR = 1, runC = 1;
        for (let c = 0; c < size; c++) {
          if (m[r][c] === 2) dark++;
          if (c > 0) {
            if (m[r][c] === m[r][c - 1]) runR++; else { if (runR >= 5) pen += runR - 2; runR = 1; }
            if (m[c][r] === m[c - 1][r]) runC++; else { if (runC >= 5) pen += runC - 2; runC = 1; }
          }
          if (r < size - 1 && c < size - 1 && m[r][c] === m[r][c + 1] && m[r][c] === m[r + 1][c] && m[r][c] === m[r + 1][c + 1]) pen += 3;
        }
        if (runR >= 5) pen += runR - 2;
        if (runC >= 5) pen += runC - 2;
      }
      pen += Math.floor(Math.abs(dark * 100 / (size * size) - 50) / 5) * 10;
      return pen;
    };

    let best = null, bestPen = Infinity;
    for (let mask = 0; mask < 8; mask++) {
      const m = mat.map((row, r) => row.map((v, c) => (!fn[r][c] && MASKS[mask](r, c)) ? (v === 2 ? 1 : 2) : v));
      applyFormat(m, mask);
      const p = score(m);
      if (p < bestPen) { bestPen = p; best = m; }
    }
    return best;
  }

  function svg(text, px = 148) {
    const m = encode(text), n = m.length, q = 4, dim = n + q * 2;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c] === 2) d += `M${c + q},${r + q}h1v1h-1z`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${px}" height="${px}" role="img" aria-label="Attendance QR Code"><rect width="${dim}" height="${dim}" fill="#fff"/><path d="${d}" fill="#12284b"/></svg>`;
  }

  return { encode, svg };
})();
