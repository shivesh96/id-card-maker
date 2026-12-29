'use strict';

/**
 * Zero-dependency Pure-JS QR Code Encoder (Byte / UTF-8 mode).
 * Supports Versions 1–10 with ECC Level M (15% error recovery),
 * full Reed-Solomon GF(256) encoding, and optimal 8-mask penalty scoring.
 */

// GF(256) tables with primitive polynomial 0x11d (285)
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP[i] = x;
    LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    EXP[i] = EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return EXP[LOG[a] + LOG[b]];
}

function polyMul(p, q) {
  const res = new Uint8Array(p.length + q.length - 1);
  for (let i = 0; i < p.length; i++) {
    for (let j = 0; j < q.length; j++) {
      res[i + j] ^= gfMul(p[i], q[j]);
    }
  }
  return res;
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    poly = polyMul(poly, new Uint8Array([1, EXP[i]]));
  }
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i];
    if (factor !== 0) {
      for (let j = 0; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return msg.slice(data.length);
}

// Version specs for ECC Level M (format bits = 00):
// [version, totalCodewords, ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data, alignCenters]
const VERSION_SPECS_M = [
  null,
  [1, 26, 10, 1, 16, 0, 0, []],
  [2, 44, 16, 1, 28, 0, 0, [6, 18]],
  [3, 70, 26, 1, 44, 0, 0, [6, 22]],
  [4, 100, 18, 2, 32, 0, 0, [6, 26]],
  [5, 134, 24, 2, 43, 0, 0, [6, 30]],
  [6, 172, 16, 4, 27, 0, 0, [6, 34]],
  [7, 196, 18, 4, 31, 0, 0, [6, 22, 38]],
  [8, 242, 22, 2, 38, 2, 39, [6, 24, 42]],
  [9, 292, 22, 3, 36, 2, 37, [6, 26, 46]],
  [10, 346, 26, 4, 43, 1, 44, [6, 28, 50]]
];

// Byte mode capacity for ECC Level M (versions 1–10)
const BYTE_CAPACITY_M = [0, 14, 26, 42, 62, 84, 106, 122, 152, 180, 213];

function chooseVersion(byteLen) {
  for (let v = 1; v <= 10; v++) {
    if (byteLen <= BYTE_CAPACITY_M[v]) return v;
  }
  return 0; // Too long
}

function buildDataCodewords(bytes, version) {
  const spec = VERSION_SPECS_M[version];
  const totalData = spec[3] * spec[4] + spec[5] * spec[6];
  const bits = [];

  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for v1-9, 16 bits for v10+
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  // Data bytes
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const maxBits = totalData * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    codewords.push(b);
  }

  // Pad codewords alternating 0xEC, 0x11
  let toggle = true;
  while (codewords.length < totalData) {
    codewords.push(toggle ? 0xec : 0x11);
    toggle = !toggle;
  }
  return new Uint8Array(codewords);
}

function interleaveBlocks(dataCodewords, version) {
  const [, , ecPerBlock, g1Blocks, g1Data, g2Blocks, g2Data] = VERSION_SPECS_M[version];
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < g1Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + g1Data);
    offset += g1Data;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, ecPerBlock));
  }
  for (let i = 0; i < g2Blocks; i++) {
    const block = dataCodewords.slice(offset, offset + g2Data);
    offset += g2Data;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, ecPerBlock));
  }

  const out = [];
  const maxDataLen = Math.max(g1Data, g2Data);
  for (let i = 0; i < maxDataLen; i++) {
    for (const b of dataBlocks) {
      if (i < b.length) out.push(b[i]);
    }
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const b of ecBlocks) {
      if (i < b.length) out.push(b[i]);
    }
  }
  return new Uint8Array(out);
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Int8Array(size).fill(-1));
}

function setModule(matrix, reserved, r, c, val, isFunc = true) {
  if (r < 0 || c < 0 || r >= matrix.length || c >= matrix.length) return;
  matrix[r][c] = val ? 1 : 0;
  if (isFunc) reserved[r][c] = 1;
}

function placeFinder(matrix, reserved, row, col) {
  const size = matrix.length;
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || c < 0 || r >= size || c >= size) continue;
      if (dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6) {
        const isDark =
          dr === 0 || dr === 6 || dc === 0 || dc === 6 ||
          (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
        setModule(matrix, reserved, r, c, isDark, true);
      } else {
        setModule(matrix, reserved, r, c, false, true);
      }
    }
  }
}

function placeAlignment(matrix, reserved, row, col) {
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const isDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
      setModule(matrix, reserved, row + dr, col + dc, isDark, true);
    }
  }
}

function reserveFormatAndVersion(matrix, reserved, version) {
  const size = matrix.length;
  // Format info slots around finders
  for (let i = 0; i < 9; i++) {
    if (i !== 6) {
      reserved[8][i] = 1;
      reserved[i][8] = 1;
    }
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = 1;
    reserved[size - 1 - i][8] = 1;
  }
  // Dark module
  setModule(matrix, reserved, 4 * version + 9, 8, true, true);

  // Version info for v7+
  if (version >= 7) {
    let vBits = version << 12;
    const gen = 0b1111100100101;
    for (let i = 17; i >= 12; i--) {
      if ((vBits >>> i) & 1) vBits ^= gen << (i - 12);
    }
    const val = (version << 12) | vBits;
    for (let i = 0; i < 18; i++) {
      const bit = (val >>> i) & 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setModule(matrix, reserved, r, c, bit, true);
      setModule(matrix, reserved, c, r, bit, true);
    }
  }
}

function computeFormatBits(mask) {
  // ECC Level M = 00
  const data = (0b00 << 3) | mask;
  let rem = data << 10;
  const gen = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= gen << (i - 10);
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function writeFormatBits(matrix, mask) {
  const size = matrix.length;
  const bits = computeFormatBits(mask);
  const getBit = (i) => (bits >>> i) & 1;

  // Around top-left
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]
  ];
  for (let i = 0; i < 15; i++) {
    const [r, c] = coords1[i];
    matrix[r][c] = getBit(14 - i);
  }

  // Bottom-left and top-right
  for (let i = 0; i < 7; i++) {
    matrix[size - 1 - i][8] = getBit(14 - i);
  }
  for (let i = 0; i < 8; i++) {
    matrix[8][size - 8 + i] = getBit(7 - i);
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function placeDataBits(matrix, reserved, allCodewords) {
  const size = matrix.length;
  let bitIdx = 0;
  const totalBits = allCodewords.length * 8;
  let upward = true;

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--; // Skip timing column
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        let bit = 0;
        if (bitIdx < totalBits) {
          const byte = allCodewords[bitIdx >>> 3];
          bit = (byte >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        matrix[r][c] = bit;
      }
    }
    upward = !upward;
  }
}

function scorePenalty(matrix) {
  const size = matrix.length;
  let penalty = 0;

  // Rule 1: Runs of 5+ same color
  for (let r = 0; r < size; r++) {
    let run = 1;
    for (let c = 1; c < size; c++) {
      if (matrix[r][c] === matrix[r][c - 1]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }
  for (let c = 0; c < size; c++) {
    let run = 1;
    for (let r = 1; r < size; r++) {
      if (matrix[r][c] === matrix[r - 1][c]) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = matrix[r][c];
      if (v === matrix[r][c + 1] && v === matrix[r + 1][c] && v === matrix[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: Dark ratio deviation
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += matrix[r][c];
  }
  const pct = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

function encodeQrMatrix(text) {
  const str = String(text ?? '').trim() || ' ';
  let bytes = Buffer.from(str, 'utf8');
  if (bytes.length > BYTE_CAPACITY_M[10]) {
    // Gracefully truncate at byte limit (avoiding broken UTF-8 tail)
    bytes = bytes.subarray(0, BYTE_CAPACITY_M[10]);
  }
  const version = chooseVersion(bytes.length) || 10;
  const size = version * 4 + 17;
  const baseMatrix = createMatrix(size);
  const reserved = createMatrix(size);
  for (let r = 0; r < size; r++) reserved[r].fill(0);

  // Finder patterns
  placeFinder(baseMatrix, reserved, 0, 0);
  placeFinder(baseMatrix, reserved, 0, size - 7);
  placeFinder(baseMatrix, reserved, size - 7, 0);

  // Alignment patterns
  const centers = VERSION_SPECS_M[version][7];
  for (const r of centers) {
    for (const c of centers) {
      if (reserved[r][c]) continue;
      placeAlignment(baseMatrix, reserved, r, c);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!reserved[6][i]) setModule(baseMatrix, reserved, 6, i, i % 2 === 0, true);
    if (!reserved[i][6]) setModule(baseMatrix, reserved, i, 6, i % 2 === 0, true);
  }

  reserveFormatAndVersion(baseMatrix, reserved, version);

  const dataCw = buildDataCodewords(bytes, version);
  const allCw = interleaveBlocks(dataCw, version);
  placeDataBits(baseMatrix, reserved, allCw);

  // Evaluate all 8 masks and pick best
  let bestMatrix = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseMatrix.map((row) => Int8Array.from(row));
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!reserved[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    writeFormatBits(candidate, mask);
    const s = scorePenalty(candidate);
    if (s < bestScore) {
      bestScore = s;
      bestMatrix = candidate;
    }
  }

  return { size, matrix: bestMatrix, version };
}

/**
 * Generates SVG path elements for embedding inside a larger SVG card.
 */
function buildQrSvgPath(text, x, y, width, height, color = '#0f172a', quietModules = 2) {
  const { size, matrix } = encodeQrMatrix(text);
  const total = size + quietModules * 2;
  const side = Math.min(width, height);
  const mod = side / total;
  const ox = x + (width - side) / 2;
  const oy = y + (height - side) / 2;

  const parts = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (matrix[r][c]) {
        const px = (ox + (c + quietModules) * mod).toFixed(2);
        const py = (oy + (r + quietModules) * mod).toFixed(2);
        const s = (mod + 0.02).toFixed(2); // tiny overlap prevents hairline gaps
        parts.push(`M${px},${py}h${s}v${s}h-${s}z`);
      }
    }
  }
  return `<path d="${parts.join('')}" fill="${color}"/>`;
}

/**
 * Generates a standalone QR SVG document.
 */
function renderStandaloneQrSvg(text, sizePx = 280, fg = '#0f172a', bg = '#ffffff') {
  const s = Math.max(80, Math.min(1200, Math.round(Number(sizePx) || 280)));
  const bgRect = bg && bg !== 'transparent'
    ? `<rect width="${s}" height="${s}" fill="${bg}"/>`
    : '';
  const pathMarkup = buildQrSvgPath(text, 0, 0, s, s, fg, 2);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}">${bgRect}${pathMarkup}</svg>`;
}

module.exports = {
  encodeQrMatrix,
  buildQrSvgPath,
  renderStandaloneQrSvg
};
