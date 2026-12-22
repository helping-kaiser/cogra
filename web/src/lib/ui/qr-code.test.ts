// @vitest-environment node
// The first-party QR encoder, held to references that are not its own: the
// published worked examples for the correction codewords and the format bits,
// and the symbol libqrencode draws for the same address.

import { describe, expect, it } from "vitest";

import {
  correctionCodewords,
  formatBits,
  QR_MAX_BYTES,
  QR_SIZE,
  qrMatrix,
  qrMatrixMasked,
  qrPath,
  type QrMatrix,
} from "./qr-code";

const ADDRESS = "https://cogra.me";

/** libqrencode's symbol for the address at level L (through ffmpeg's `qrencodesrc`); it chose mask 7. */
const LIBQRENCODE_MASK = 7;
const LIBQRENCODE = [
  "#######..##...#######",
  "#.....#.#.#...#.....#",
  "#.###.#.#.#.#.#.###.#",
  "#.###.#..#..#.#.###.#",
  "#.###.#.###...#.###.#",
  "#.....#.####..#.....#",
  "#######.#.#.#.#######",
  "........#..##........",
  "##.#..##..#...###.##.",
  "..####.#..###.###...#",
  "#.#.#.#####.#.....#.#",
  ".#...#....##..#.##.##",
  "#..#######..#..#.#...",
  "........#####..#....#",
  "#######.#...###.####.",
  "#.....#...###..##..#.",
  "#.###.#..#..##..##.##",
  "#.###.#.#.###...#...#",
  "#.###.#..#.###..#.#.#",
  "#.....#.#.#.##.......",
  "#######.#.#.#.#.#..#.",
];

const drawn = (matrix: QrMatrix) => matrix.map((row) => row.map((dark) => (dark ? "#" : ".")).join(""));

/** The mask a symbol says it wears, read off its own format bits (row 8, columns 2 to 4, unmasked). */
function maskOf(matrix: QrMatrix): number {
  const bits = [2, 3, 4].map((column) => (matrix[8]![column] ? 1 : 0));
  return ((bits[0]! << 2) | (bits[1]! << 1) | bits[2]!) ^ 0b101;
}

describe("the QR encoder", () => {
  it("makes the published correction codewords (HELLO WORLD, 1-M)", () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(correctionCodewords(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it("makes the published format bits for level L, mask by mask", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((mask) => formatBits(mask).toString(2).padStart(15, "0"))).toEqual([
      "111011111000100",
      "111001011110011",
      "111110110101010",
      "111100010011101",
      "110011000101111",
      "110001100011000",
      "110110001000001",
      "110100101110110",
    ]);
  });

  it("draws libqrencode's symbol for the address, module for module", () => {
    expect(drawn(qrMatrixMasked(ADDRESS, LIBQRENCODE_MASK))).toEqual(LIBQRENCODE);
  });

  // The masks only flip modules by a published rule, so a symbol that differs
  // from the reference by its mask alone carries the reference's own text.
  it("draws the same message under the mask it picks", () => {
    const symbol = qrMatrix(ADDRESS);
    const mask = maskOf(symbol);
    expect(drawn(symbol)).toEqual(drawn(qrMatrixMasked(ADDRESS, mask)));
    expect(maskOf(qrMatrixMasked(ADDRESS, LIBQRENCODE_MASK))).toBe(LIBQRENCODE_MASK);
  });

  it("refuses a text the symbol cannot hold rather than drawing a wrong one", () => {
    expect(() => qrMatrix("x".repeat(QR_MAX_BYTES))).not.toThrow();
    expect(() => qrMatrix("x".repeat(QR_MAX_BYTES + 1))).toThrow(RangeError);
  });

  it("draws every dark module, and only those, as one path", () => {
    const matrix = qrMatrix(ADDRESS);
    const painted = Array.from({ length: QR_SIZE }, () => Array<boolean>(QR_SIZE).fill(false));
    for (const [, x, y, run, back] of qrPath(matrix).matchAll(/M(\d+) (\d+)h(\d+)v1h-(\d+)z/g)) {
      expect(back).toBe(run);
      for (let i = 0; i < Number(run); i += 1) painted[Number(y)]![Number(x) + i] = true;
    }
    expect(painted).toEqual(matrix);
  });
});
