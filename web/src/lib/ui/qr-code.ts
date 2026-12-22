// A SMALL QR ENCODER, FIRST-PARTY: the one symbol the web draws is a short
// address (Landing.md: `landing.install.qr` is drawn by the web build and
// never fetched), and the smallest symbol holds it. So this carries exactly
// that symbol, version 1 at error correction level L in byte mode, and no
// dependency: 21 modules a side, one Reed-Solomon block, no alignment
// pattern. Section numbers are ISO/IEC 18004:2015's.

/** Modules on a side of a version 1 symbol (§5.3.1). */
export const QR_SIZE = 21;

/** The light margin a reader needs around the symbol, in modules (§9.1). */
export const QR_QUIET_ZONE = 4;

const DATA_CODEWORDS = 19;
const CORRECTION_CODEWORDS = 7;
/** A version 1-L symbol's byte-mode capacity (§7.4.10, table 7). */
export const QR_MAX_BYTES = 17;

/** Multiplication in GF(2^8) over x^8 + x^4 + x^3 + x^2 + 1 (§7.5.2). */
function multiply(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit -= 1) {
    product = (product << 1) ^ ((product >>> 7) * 0x11d);
    product ^= ((b >>> bit) & 1) * a;
  }
  return product;
}

/** The Reed-Solomon codewords that follow `data` (§7.5.2): the remainder by the product of (x - 2^i). */
export function correctionCodewords(data: readonly number[], count: number): number[] {
  const generator: number[] = [...Array<number>(count - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < count; i += 1) {
    for (let j = 0; j < count; j += 1) {
      generator[j] = multiply(generator[j]!, root) ^ (generator[j + 1] ?? 0);
    }
    root = multiply(root, 2);
  }
  const remainder = Array<number>(count).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    generator.forEach((coefficient, i) => {
      remainder[i]! ^= multiply(coefficient, factor);
    });
  }
  return remainder;
}

/** The text as the symbol's data codewords: mode, length, bytes, terminator, padding (§7.4). */
function dataCodewords(text: string): number[] {
  const bytes = [...new TextEncoder().encode(text)];
  if (bytes.length > QR_MAX_BYTES) {
    throw new RangeError(`a version 1-L symbol holds ${QR_MAX_BYTES} bytes, not ${bytes.length}`);
  }
  // Four mode bits and eight length bits put every byte half a codeword along;
  // the four-bit terminator then ends the message on a codeword's edge.
  const nibbles = [0b0100, bytes.length >>> 4, bytes.length & 15];
  for (const byte of bytes) nibbles.push(byte >>> 4, byte & 15);
  nibbles.push(0);
  const words: number[] = [];
  for (let i = 0; i < nibbles.length; i += 2) words.push((nibbles[i]! << 4) | nibbles[i + 1]!);
  for (let pad = 0xec; words.length < DATA_CODEWORDS; pad ^= 0xec ^ 0x11) words.push(pad);
  return words;
}

/** The eight data masks, by row and column (§7.8.2). */
const MASKS: readonly ((row: number, column: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The fifteen format bits for level L and a mask: BCH-protected, then masked (§7.9.1). */
export function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask;
  let remainder = data;
  for (let i = 0; i < 10; i += 1) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
  return ((data << 10) | remainder) ^ 0x5412;
}

/** `true` is a dark module; read `matrix[row][column]`. */
export type QrMatrix = readonly (readonly boolean[])[];

/** Finders with their separators, and the two timing lines (§6.3); `null` is still free. */
function functionPatterns(): (boolean | null)[][] {
  const grid = Array.from({ length: QR_SIZE }, () => Array<boolean | null>(QR_SIZE).fill(null));
  for (let i = 0; i < QR_SIZE; i += 1) {
    grid[6]![i] = i % 2 === 0;
    grid[i]![6] = i % 2 === 0;
  }
  for (const [top, left] of [[3, 3], [3, QR_SIZE - 4], [QR_SIZE - 4, 3]] as const) {
    for (let dr = -4; dr <= 4; dr += 1) {
      for (let dc = -4; dc <= 4; dc += 1) {
        const ring = Math.max(Math.abs(dr), Math.abs(dc));
        const line = grid[top + dr];
        if (line !== undefined && left + dc >= 0 && left + dc < QR_SIZE) line[left + dc] = ring !== 2 && ring !== 4;
      }
    }
  }
  return grid;
}

/** Both copies of the format bits and the module that is always dark (§7.9.1, figure 25). */
function drawFormat(grid: (boolean | null)[][], mask: number): void {
  const bits = formatBits(mask);
  for (let i = 0; i < 15; i += 1) {
    const dark = ((bits >>> i) & 1) === 1;
    if (i < 8) {
      grid[i < 6 ? i : i + 1]![8] = dark;
      grid[8]![QR_SIZE - 1 - i] = dark;
    } else {
      grid[8]![i === 8 ? 7 : 14 - i] = dark;
      grid[QR_SIZE - 15 + i]![8] = dark;
    }
  }
  grid[QR_SIZE - 8]![8] = true;
}

/** The free modules in the order the codewords fill them: two columns at a time, up then down (§7.7.3). */
function placementOrder(grid: readonly (readonly (boolean | null)[])[]): [row: number, column: number][] {
  const order: [number, number][] = [];
  let upward = true;
  for (let right = QR_SIZE - 1; right > 0; right -= 2) {
    // The vertical timing line takes a column of its own.
    if (right === 6) right -= 1;
    for (let step = 0; step < QR_SIZE; step += 1) {
      const row = upward ? QR_SIZE - 1 - step : step;
      for (const column of [right, right - 1]) if (grid[row]![column] === null) order.push([row, column]);
    }
    upward = !upward;
  }
  return order;
}

/** How hard a masked symbol is to read; the lowest of the eight is drawn (§7.8.3). */
function penalty(matrix: QrMatrix): number {
  let score = 0;
  let dark = 0;
  const columns = matrix.map((_, c) => matrix.map((row) => row[c]!));
  for (const line of [...matrix, ...columns]) {
    const text = line.map((module) => (module ? "1" : "0")).join("");
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) score += run.length - 2;
    // A finder's own rhythm with four light modules on either side.
    score += 40 * [...text.matchAll(/(?=10111010000|00001011101)/g)].length;
  }
  matrix.forEach((row, r) =>
    row.forEach((module, c) => {
      if (module) dark += 1;
      const below = matrix[r + 1];
      if (below !== undefined && c + 1 < QR_SIZE && row[c + 1] === module && below[c] === module && below[c + 1] === module) {
        score += 3;
      }
    }),
  );
  return score + 10 * Math.floor(Math.abs((dark * 100) / QR_SIZE ** 2 - 50) / 5);
}

/** The symbol for a text of up to 17 bytes, under one of the eight masks; a reader takes any of them. */
export function qrMatrixMasked(text: string, mask: number): QrMatrix {
  const data = dataCodewords(text);
  const words = [...data, ...correctionCodewords(data, CORRECTION_CODEWORDS)];
  const grid = functionPatterns();
  drawFormat(grid, mask);
  placementOrder(grid).forEach(([row, column], i) => {
    const bit = ((words[i >>> 3]! >>> (7 - (i & 7))) & 1) === 1;
    grid[row]![column] = bit !== MASKS[mask]!(row, column);
  });
  return grid as boolean[][];
}

/** The symbol for a text of up to 17 bytes, under the mask that reads easiest. */
export function qrMatrix(text: string): QrMatrix {
  return MASKS.map((_, mask) => qrMatrixMasked(text, mask)).reduce((best, next) =>
    penalty(next) < penalty(best) ? next : best,
  );
}

/** The dark modules as one SVG path, a unit a module: each run of a row is one box. */
export function qrPath(matrix: QrMatrix): string {
  return matrix
    .flatMap((row, r) => {
      const text = row.map((module) => (module ? "1" : "0")).join("");
      return [...text.matchAll(/1+/g)].map((run) => `M${run.index} ${r}h${run[0].length}v1h-${run[0].length}z`);
    })
    .join("");
}
