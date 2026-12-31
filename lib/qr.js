'use strict';

/**
 * Zero-dependency Pure-JS QR Code Encoder (ISO/IEC 18004, Byte / UTF-8 mode).
 * Supports Versions 1–40 with ECC Levels L (7%), M (15%), Q (25%), and H (30%),
 * full Reed-Solomon GF(256) encoding, optimal 8-mask penalty scoring (Rules 1–4),
 * and horizontal run-length SVG path optimization.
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

const GEN_POLY_CACHE = new Map();
function rsGeneratorPoly(degree) {
  let poly = GEN_POLY_CACHE.get(degree);
  if (poly) return poly;
  poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    poly = polyMul(poly, new Uint8Array([1, EXP[i]]));
  }
  GEN_POLY_CACHE.set(degree, poly);
  return poly;
}

function rsEncode(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const msg = new Uint8Array(data.length + ecCount);
  msg.set(data, 0);
  for (let i = 0; i < data.length; i++) {
    const factor = msg[i];
    if (factor !== 0) {
      for (let j = 1; j < gen.length; j++) {
        msg[i + j] ^= gfMul(gen[j], factor);
      }
    }
  }
  return msg.subarray(data.length);
}

// ISO/IEC 18004 Table 9 — EC codewords per block & number of EC blocks (Versions 1–40)
const ECC_FORMAT_BITS = { L: 0b01, M: 0b00, Q: 0b11, H: 0b10 };
const ECC_LEVEL_ORDER = ['L', 'M', 'Q', 'H'];

const ECC_CODEWORDS_PER_BLOCK = {
  L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
  Q: [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
  H: [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]
};

const NUM_ERROR_CORRECTION_BLOCKS = {
  L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
  M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
  Q: [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
  H: [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]
};

function normalizeEcc(ecc) {
  const up = String(ecc || 'M').toUpperCase();
  return Object.prototype.hasOwnProperty.call(ECC_FORMAT_BITS, up) ? up : 'M';
}

function getAlignmentPatternPositions(version) {
  if (version === 1) return [];
  const numAlign = Math.floor(version / 7) + 2;
  const step = Math.floor((version * 8 + numAlign * 3 + 5) / (numAlign * 4 - 4)) * 2;
  const result = [6];
  for (let pos = version * 4 + 10; result.length < numAlign; pos -= step) {
    result.splice(1, 0, pos);
  }
  return result;
}

function getNumRawDataModules(version) {
  let result = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const numAlign = Math.floor(version / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (version >= 7) result -= 36;
  }
  return result;
}

function getNumDataCodewords(version, ecc) {
  return Math.floor(getNumRawDataModules(version) / 8)
    - ECC_CODEWORDS_PER_BLOCK[ecc][version] * NUM_ERROR_CORRECTION_BLOCKS[ecc][version];
}

function getByteCapacity(version, ecc) {
  const dataCodewords = getNumDataCodewords(version, ecc);
  const countBits = version >= 10 ? 16 : 8;
  // Total bits = dataCodewords * 8; subtract 4-bit mode indicator + char count bits
  return Math.floor((dataCodewords * 8 - 4 - countBits) / 8);
}

const MAX_BYTE_CAPACITY = {
  L: getByteCapacity(40, 'L'), // 2953
  M: getByteCapacity(40, 'M'), // 2331
  Q: getByteCapacity(40, 'Q'), // 1663
  H: getByteCapacity(40, 'H')  // 1273
};

function chooseVersion(byteLen, ecc) {
  for (let v = 1; v <= 40; v++) {
    if (byteLen <= getByteCapacity(v, ecc)) return v;
  }
  return 0;
}

function truncateUtf8Bytes(buf, maxBytes) {
  if (buf.length <= maxBytes) return buf;
  let end = maxBytes;
  // Walk back past UTF-8 continuation bytes (10xxxxxx) if we split a multi-byte char
  while (end > 0 && (buf[end] & 0b11000000) === 0b10000000) {
    end--;
  }
  return buf.subarray(0, end);
}

function buildDataCodewords(bytes, version, ecc) {
  const totalData = getNumDataCodewords(version, ecc);
  const bits = [];

  const pushBits = (val, count) => {
    for (let i = count - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for v1–9, 16 bits for v10–40
  pushBits(bytes.length, version >= 10 ? 16 : 8);
  for (let i = 0; i < bytes.length; i++) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const maxBits = totalData * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = new Uint8Array(totalData);
  const byteCount = bits.length >>> 3;
  for (let i = 0; i < byteCount; i++) {
    let b = 0;
    const base = i << 3;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[base + j];
    codewords[i] = b;
  }

  // Pad codewords alternating 0xEC, 0x11
  let toggle = true;
  for (let i = byteCount; i < totalData; i++) {
    codewords[i] = toggle ? 0xec : 0x11;
    toggle = !toggle;
  }
  return codewords;
}

function interleaveBlocks(dataCodewords, version, ecc) {
  const numBlocks = NUM_ERROR_CORRECTION_BLOCKS[ecc][version];
  const blockEccLen = ECC_CODEWORDS_PER_BLOCK[ecc][version];
  const rawCodewords = Math.floor(getNumRawDataModules(version) / 8);
  const numShortBlocks = numBlocks - (rawCodewords % numBlocks);
  const shortBlockLen = Math.floor(rawCodewords / numBlocks);

  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (let i = 0; i < numBlocks; i++) {
    const datLen = shortBlockLen - blockEccLen + (i < numShortBlocks ? 0 : 1);
    const block = dataCodewords.subarray(offset, offset + datLen);
    offset += datLen;
    dataBlocks.push(block);
    ecBlocks.push(rsEncode(block, blockEccLen));
  }

  const out = new Uint8Array(rawCodewords);
  let pos = 0;
  const maxDataLen = shortBlockLen - blockEccLen + (numShortBlocks < numBlocks ? 1 : 0);

  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < numBlocks; b++) {
      if (i < dataBlocks[b].length) {
        out[pos++] = dataBlocks[b][i];
      }
    }
  }
  for (let i = 0; i < blockEccLen; i++) {
    for (let b = 0; b < numBlocks; b++) {
      out[pos++] = ecBlocks[b][i];
    }
  }
  return out;
}

function createMatrix(size) {
  return Array.from({ length: size }, () => new Uint8Array(size));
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
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4);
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

  // Version info for v7–v40
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) {
      rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    }
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = (bits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setModule(matrix, reserved, b, a, bit, true);
      setModule(matrix, reserved, a, b, bit, true);
    }
  }
}

function computeFormatBits(mask, ecc) {
  const data = (ECC_FORMAT_BITS[ecc] << 3) | mask;
  let rem = data;
  for (let i = 0; i < 10; i++) {
    rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function writeFormatBits(matrix, mask, ecc) {
  const size = matrix.length;
  const bits = computeFormatBits(mask, ecc);
  const getBit = (i) => (bits >>> i) & 1;

  // Around top-left
  for (let i = 0; i <= 5; i++) matrix[8][i] = getBit(14 - i);
  matrix[8][7] = getBit(8);
  matrix[8][8] = getBit(7);
  matrix[7][8] = getBit(6);
  for (let i = 9; i < 15; i++) matrix[14 - i][8] = getBit(14 - i);

  // Bottom-left and top-right
  for (let i = 0; i < 7; i++) matrix[size - 1 - i][8] = getBit(14 - i);
  for (let i = 0; i < 8; i++) matrix[8][size - 8 + i] = getBit(7 - i);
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

function countFinderLike(line, len) {
  // Rule 3: 1:1:3:1:1 dark:light:dark:light:dark preceded or followed by 4 light modules
  let count = 0;
  for (let i = 0; i <= len - 11; i++) {
    // 10111010000
    if (
      line[i] === 1 && line[i + 1] === 0 && line[i + 2] === 1 && line[i + 3] === 1
      && line[i + 4] === 1 && line[i + 5] === 0 && line[i + 6] === 1
      && line[i + 7] === 0 && line[i + 8] === 0 && line[i + 9] === 0 && line[i + 10] === 0
    ) {
      count += 40;
    } else if (
      // 00001011101
      line[i] === 0 && line[i + 1] === 0 && line[i + 2] === 0 && line[i + 3] === 0
      && line[i + 4] === 1 && line[i + 5] === 0 && line[i + 6] === 1
      && line[i + 7] === 1 && line[i + 8] === 1 && line[i + 9] === 0 && line[i + 10] === 1
    ) {
      count += 40;
    }
  }
  return count;
}

function scorePenalty(matrix) {
  const size = matrix.length;
  let penalty = 0;
  const colBuf = new Uint8Array(size);

  // Rule 1 & Rule 3 on rows
  for (let r = 0; r < size; r++) {
    const row = matrix[r];
    let run = 1;
    let prev = row[0];
    for (let c = 1; c < size; c++) {
      if (row[c] === prev) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
        prev = row[c];
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
    penalty += countFinderLike(row, size);
  }

  // Rule 1 & Rule 3 on columns
  for (let c = 0; c < size; c++) {
    let run = 1;
    let prev = matrix[0][c];
    colBuf[0] = prev;
    for (let r = 1; r < size; r++) {
      const val = matrix[r][c];
      colBuf[r] = val;
      if (val === prev) {
        run++;
      } else {
        if (run >= 5) penalty += 3 + (run - 5);
        run = 1;
        prev = val;
      }
    }
    if (run >= 5) penalty += 3 + (run - 5);
    penalty += countFinderLike(colBuf, size);
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    const rowA = matrix[r];
    const rowB = matrix[r + 1];
    for (let c = 0; c < size - 1; c++) {
      const v = rowA[c];
      if (v === rowA[c + 1] && v === rowB[c] && v === rowB[c + 1]) {
        penalty += 3;
      }
    }
  }

  // Rule 4: Dark ratio deviation
  let dark = 0;
  for (let r = 0; r < size; r++) {
    const row = matrix[r];
    for (let c = 0; c < size; c++) dark += row[c];
  }
  const pct = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(pct - 50) / 5);
  penalty += k * 10;

  return penalty;
}

/**
 * Encodes a UTF-8 string into a QR Code matrix.
 * @param {string} text
 * @param {{ ecc?: 'L'|'M'|'Q'|'H', strict?: boolean, autoFallbackEcc?: boolean }} [options]
 */
function encodeQrMatrix(text, options = {}) {
  const rawStr = text === undefined || text === null ? '' : String(text);
  const str = rawStr.length > 0 ? rawStr : ' ';
  let ecc = normalizeEcc(options.ecc || 'M');
  let bytes = Buffer.from(str, 'utf8');
  let truncated = false;

  let version = chooseVersion(bytes.length, ecc);
  if (!version && options.autoFallbackEcc !== false) {
    // Automatically step down ECC (e.g., M -> L) if data fits at a lower ECC level
    const startIdx = ECC_LEVEL_ORDER.indexOf(ecc);
    for (let i = startIdx - 1; i >= 0; i--) {
      const candidateEcc = ECC_LEVEL_ORDER[i];
      const candidateVer = chooseVersion(bytes.length, candidateEcc);
      if (candidateVer) {
        ecc = candidateEcc;
        version = candidateVer;
        break;
      }
    }
  }

  if (!version) {
    const maxCap = getByteCapacity(40, ecc);
    if (options.strict) {
      const err = new Error(`Data is too large for QR code (${bytes.length} bytes). Maximum capacity at ECC ${ecc} is ${maxCap} bytes (up to ${MAX_BYTE_CAPACITY.L} bytes at ECC L).`);
      err.code = 'QR_TOO_LARGE';
      err.byteLength = bytes.length;
      err.maxBytes = MAX_BYTE_CAPACITY.L;
      throw err;
    }
    bytes = truncateUtf8Bytes(bytes, maxCap);
    version = 40;
    truncated = true;
  }

  const size = version * 4 + 17;
  const baseMatrix = createMatrix(size);
  const reserved = createMatrix(size);

  // Finder patterns
  placeFinder(baseMatrix, reserved, 0, 0);
  placeFinder(baseMatrix, reserved, 0, size - 7);
  placeFinder(baseMatrix, reserved, size - 7, 0);

  // Alignment patterns
  const centers = getAlignmentPatternPositions(version);
  for (let i = 0; i < centers.length; i++) {
    for (let j = 0; j < centers.length; j++) {
      if (i === 0 && j === 0) continue;
      if (i === 0 && j === centers.length - 1) continue;
      if (i === centers.length - 1 && j === 0) continue;
      placeAlignment(baseMatrix, reserved, centers[i], centers[j]);
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    if (!reserved[6][i]) setModule(baseMatrix, reserved, 6, i, i % 2 === 0, true);
    if (!reserved[i][6]) setModule(baseMatrix, reserved, i, 6, i % 2 === 0, true);
  }

  reserveFormatAndVersion(baseMatrix, reserved, version);

  const dataCw = buildDataCodewords(bytes, version, ecc);
  const allCw = interleaveBlocks(dataCw, version, ecc);
  placeDataBits(baseMatrix, reserved, allCw);

  // Evaluate all 8 masks and pick lowest penalty
  let bestMatrix = null;
  let bestScore = Infinity;
  let bestMask = 0;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = baseMatrix.map((row) => Uint8Array.from(row));
    for (let r = 0; r < size; r++) {
      const row = candidate[r];
      const resRow = reserved[r];
      for (let c = 0; c < size; c++) {
        if (!resRow[c] && maskCondition(mask, r, c)) {
          row[c] ^= 1;
        }
      }
    }
    writeFormatBits(candidate, mask, ecc);
    const s = scorePenalty(candidate);
    if (s < bestScore) {
      bestScore = s;
      bestMatrix = candidate;
      bestMask = mask;
    }
  }

  return {
    size,
    matrix: bestMatrix,
    version,
    ecc,
    mask: bestMask,
    byteLength: bytes.length,
    truncated
  };
}

/**
 * Builds run-length merged SVG path markup for a QR matrix.
 */
function matrixToPathD(matrix, size, ox, oy, mod, quietModules, useFloat) {
  const parts = [];
  const fmt = useFloat ? (v) => v.toFixed(2) : (v) => String(v);
  const overlap = useFloat ? 0.02 : 0;

  for (let r = 0; r < size; r++) {
    const row = matrix[r];
    let c = 0;
    while (c < size) {
      if (!row[c]) {
        c++;
        continue;
      }
      const startC = c;
      while (c < size && row[c]) c++;
      const runLen = c - startC;
      const px = fmt(ox + (startC + quietModules) * mod);
      const py = fmt(oy + (r + quietModules) * mod);
      const rw = fmt(runLen * mod + overlap);
      const rh = fmt(mod + overlap);
      parts.push(`M${px},${py}h${rw}v${rh}h-${rw}z`);
    }
  }
  return parts.join('');
}

/**
 * Generates SVG path elements for embedding inside a larger SVG card.
 */
function buildQrSvgPath(text, x, y, width, height, color = '#0f172a', quietModules = 4, options = {}) {
  const { size, matrix } = encodeQrMatrix(text, options);
  const total = size + quietModules * 2;
  const side = Math.min(width, height);
  const mod = side / total;
  const ox = x + (width - side) / 2;
  const oy = y + (height - side) / 2;
  const d = matrixToPathD(matrix, size, ox, oy, mod, quietModules, true);
  return `<path d="${d}" fill="${color}" shape-rendering="crispEdges"/>`;
}

/**
 * Generates a standalone QR SVG document with integer module viewBox for maximum sharpness.
 */
function renderStandaloneQrSvg(text, sizePx = 320, fg = '#0f172a', bg = '#ffffff', options = {}) {
  const encoded = encodeQrMatrix(text, options);
  const quiet = Number.isInteger(options.quietModules) ? Math.max(0, Math.min(8, options.quietModules)) : 4;
  const totalModules = encoded.size + quiet * 2;
  const minDisplay = Math.max(80, totalModules * 2);
  const s = Math.max(minDisplay, Math.min(2400, Math.round(Number(sizePx) || 320)));
  const bgRect = bg && bg !== 'transparent'
    ? `<rect width="${totalModules}" height="${totalModules}" fill="${bg}"/>`
    : '';
  const d = matrixToPathD(encoded.matrix, encoded.size, 0, 0, 1, quiet, false);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${totalModules} ${totalModules}" shape-rendering="crispEdges">${bgRect}<path d="${d}" fill="${fg}"/></svg>`;
  return {
    svg,
    version: encoded.version,
    size: encoded.size,
    totalModules,
    ecc: encoded.ecc,
    byteLength: encoded.byteLength,
    truncated: encoded.truncated
  };
}

module.exports = {
  MAX_BYTE_CAPACITY,
  getByteCapacity,
  encodeQrMatrix,
  buildQrSvgPath,
  renderStandaloneQrSvg
};
