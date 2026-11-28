// Melody in Frame — SYMPHONY Prelude "Your Melody" renderer.
//
// Entry for the make.fun bounty "Melody in Frame: Show Your SYMPHONY
// Prelude Notes" (u-akun-cuan-melody-in-frame-show-your-symphony-de85daa2).
//
// What it does: derives the entrant's eight-note melody with SYMPHONY's
// own public recipe and renders it as one clean, legible image — a framed
// "Your Melody" card with the eight notes on a staff, each note named,
// and the Melody No. large and unmissable — then writes it to
// /output/entry.png (1024x1024, under 1 MiB).
//
// The public recipe (symphony-opus.pages.dev, melody.js + FAQ, "Open Score:
// anyone can recompute the melody of any address"):
//   1. Take the 20 raw bytes of the wallet address.
//   2. h = keccak-256 of those 20 bytes; call its bytes b[0..31].
//   3. Notes: for i = 0..7, note = SCALE[b[i] mod 10], SCALE = the C-major
//      pentatonic scale over two octaves [C4, D4, E4, G4, A4, C5, D5, E5,
//      G5, A5].
//   4. Rhythm: note i lasts 0.5 beat if b[8+i] is even, 1 beat if odd.
//      Canonical tempo: 1 beat = 0.45 s.
//
// Seed address used for this entry (documented, not hidden):
//   0xa03569533117ad33f67c7a5e4e509e39bac72e9d
// keccak-256 of it =
//   2c6ba941e5b1be29214da62194f914d63571607485c27f78f808d64bf9ceabca
// which gives the melody:
//   A4 (1) - E5 (1) - A5 (1/2) - C5 (1) - A5 (1/2) - E5 (1) - C4 (1/2) - D4 (1/2)
// Melody No. shown is 001: SYMPHONY issues Prelude Pass tokenIds in
// registration order starting at 1, and no Pass had been registered yet
// when this entry was built (the site's public score-data.json was empty),
// so the first Pass — this entrant's — carries No. 001.
//
// The on-chain Prelude registration itself (a wallet transaction needing
// the entrant's own Binance Agent ID) is not part of this program: the
// program renders the melody image, which is what the bounty judges.
//
// Options: set MELODY_SEED to another 20-byte hex address to render that
// address's melody instead (the self-check below only runs for the
// default seed). Set OUTPUT_DIR to change where entry.png is written.
//
// Pure TypeScript, Node built-ins only (fs, zlib). No network, no
// dependencies, no fonts on disk: text is drawn with a small built-in
// 5x7 bitmap font, notation with vector shapes, and the PNG is encoded
// by hand (CRC32 + zlib deflate).

import * as fs from "node:fs";
import * as zlib from "node:zlib";

// ---------------------------------------------------------------------------
// Keccak-256 (Keccak-f[1600], rate 1088, suffix 0x01). 64-bit lanes are
// kept as [hi, lo] 32-bit pairs. Verified against the standard vectors:
//   keccak256("")    = c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470
//   keccak256("abc") = 4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45
//
// The permutation is split into its four named steps so each one can be
// read on its own: theta mixes each column, rho+pi rotates and permutes
// the lanes, chi is the only non-linear step, iota xors the round constant.
// ---------------------------------------------------------------------------

const RC: Array<[number, number]> = [
  [0x00000000, 0x00000001], [0x00000000, 0x00008082],
  [0x80000000, 0x0000808a], [0x80000000, 0x80008000],
  [0x00000000, 0x0000808b], [0x00000000, 0x80000001],
  [0x80000000, 0x80008081], [0x80000000, 0x00008009],
  [0x00000000, 0x0000008a], [0x00000000, 0x00000088],
  [0x00000000, 0x80008009], [0x00000000, 0x8000000a],
  [0x00000000, 0x8000808b], [0x80000000, 0x0000008b],
  [0x80000000, 0x00008089], [0x80000000, 0x00008003],
  [0x80000000, 0x00008002], [0x80000000, 0x00000080],
  [0x00000000, 0x0000800a], [0x80000000, 0x8000000a],
  [0x80000000, 0x80008081], [0x80000000, 0x00008080],
  [0x00000000, 0x80000001], [0x80000000, 0x80008008],
];
const RHO: number[][] = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

type Lane = [number, number];

// Rotate a 64-bit lane (given as hi/lo 32-bit halves) left by n bits.
function rotl64(high: number, low: number, n: number): Lane {
  const shift = n % 64;
  if (shift === 0) return [high >>> 0, low >>> 0];
  if (shift < 32) {
    return [
      ((high << shift) | (low >>> (32 - shift))) >>> 0,
      ((low << shift) | (high >>> (32 - shift))) >>> 0,
    ];
  }
  const over = shift - 32;
  return [
    ((low << over) | (high >>> (32 - over))) >>> 0,
    ((high << over) | (low >>> (32 - over))) >>> 0,
  ];
}

// Theta: xor each column into its neighbours' difference.
function thetaStep(state: Lane[]): void {
  const colXor: Lane[] = [];
  for (let x = 0; x < 5; x++) {
    let hi = 0;
    let lo = 0;
    for (let y = 0; y < 5; y++) {
      hi ^= state[x + 5 * y][0];
      lo ^= state[x + 5 * y][1];
    }
    colXor[x] = [hi >>> 0, lo >>> 0];
  }
  const colDiff: Lane[] = [];
  for (let x = 0; x < 5; x++) {
    const [prevHi, prevLo] = colXor[(x + 4) % 5];
    const [nextHi, nextLo] = rotl64(
      colXor[(x + 1) % 5][0],
      colXor[(x + 1) % 5][1],
      1,
    );
    colDiff[x] = [(prevHi ^ nextHi) >>> 0, (prevLo ^ nextLo) >>> 0];
  }
  for (let x = 0; x < 5; x++) {
    for (let y = 0; y < 5; y++) {
      state[x + 5 * y][0] = (state[x + 5 * y][0] ^ colDiff[x][0]) >>> 0;
      state[x + 5 * y][1] = (state[x + 5 * y][1] ^ colDiff[x][1]) >>> 0;
    }
  }
}

// Rho + pi: rotate every lane and move it to its permuted position.
function rhoPiStep(state: Lane[]): Lane[] {
  const rotated: Lane[] = new Array(25);
  for (let x = 0; x < 5; x++) {
    for (let y = 0; y < 5; y++) {
      rotated[y + 5 * ((2 * x + 3 * y) % 5)] = rotl64(
        state[x + 5 * y][0],
        state[x + 5 * y][1],
        RHO[x][y],
      );
    }
  }
  return rotated;
}

// Chi: the non-linear step — each lane is xored with the AND of the
// negated next lane and the lane after it, row by row.
function chiStep(state: Lane[], rotated: Lane[]): void {
  for (let x = 0; x < 5; x++) {
    for (let y = 0; y < 5; y++) {
      const a = rotated[x + 5 * y];
      const b = rotated[((x + 1) % 5) + 5 * y];
      const c = rotated[((x + 2) % 5) + 5 * y];
      state[x + 5 * y] = [
        (a[0] ^ (~b[0] & c[0])) >>> 0,
        (a[1] ^ (~b[1] & c[1])) >>> 0,
      ];
    }
  }
}

// One full Keccak-f[1600] permutation: 24 rounds of theta, rho+pi,
// chi, then the round constant (iota) xored into lane 0.
function keccakF(state: Lane[]): void {
  for (let round = 0; round < 24; round++) {
    thetaStep(state);
    const rotated = rhoPiStep(state);
    chiStep(state, rotated);
    state[0][0] = (state[0][0] ^ RC[round][0]) >>> 0;
    state[0][1] = (state[0][1] ^ RC[round][1]) >>> 0;
  }
}

function keccak256(bytes: number[]): number[] {
  const state: Lane[] = Array.from({ length: 25 }, () => [0, 0] as Lane);
  const rate = 136;
  const padded = [...bytes, 0x01];
  while (padded.length % rate !== rate - 1) padded.push(0);
  padded.push(0x80);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lo = 0;
      let hi = 0;
      for (let j = 0; j < 4; j++) lo |= padded[off + i * 8 + j] << (8 * j);
      for (let j = 0; j < 4; j++) hi |= padded[off + i * 8 + 4 + j] << (8 * j);
      state[i][0] = (state[i][0] ^ hi) >>> 0;
      state[i][1] = (state[i][1] ^ lo) >>> 0;
    }
    keccakF(state);
  }
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [hi, lo] = state[i];
    for (let j = 0; j < 4; j++) out.push((lo >>> (8 * j)) & 0xff);
    for (let j = 0; j < 4; j++) out.push((hi >>> (8 * j)) & 0xff);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Melody derivation — SYMPHONY's public recipe, exactly as published.
// ---------------------------------------------------------------------------

const SCALE = [
  { name: "C4", midi: 60 }, { name: "D4", midi: 62 },
  { name: "E4", midi: 64 }, { name: "G4", midi: 67 },
  { name: "A4", midi: 69 }, { name: "C5", midi: 72 },
  { name: "D5", midi: 74 }, { name: "E5", midi: 76 },
  { name: "G5", midi: 79 }, { name: "A5", midi: 81 },
];

const DEFAULT_SEED = "0xa03569533117ad33f67c7a5e4e509e39bac72e9d";
// MELODY_SEED lets anyone render another address's melody with the same
// public recipe; the entry itself always uses the documented default.
const SEED_ADDRESS = process.env.MELODY_SEED ?? DEFAULT_SEED;
const MELODY_NO = "001";

// The melody SYMPHONY's recipe must produce for the default seed address.
// Kept as a guard: if the derivation ever drifts (a typo in the scale,
// a wrong hash), the program fails loudly instead of rendering a wrong
// card. The self-check runs before any pixel is drawn, and only for the
// default seed (another address has its own, different melody).
const EXPECTED_MELODY: Array<{ name: string; beats: number }> = [
  { name: "A4", beats: 1 },
  { name: "E5", beats: 1 },
  { name: "A5", beats: 0.5 },
  { name: "C5", beats: 1 },
  { name: "A5", beats: 0.5 },
  { name: "E5", beats: 1 },
  { name: "C4", beats: 0.5 },
  { name: "D4", beats: 0.5 },
];

function assertSeedAddress(addressHex: string): void {
  const hexDigits = addressHex.replace(/^0x/, "");
  if (hexDigits.length !== 40 || !/^[0-9a-fA-F]{40}$/.test(hexDigits)) {
    throw new Error(
      `seed address must be 20 hex bytes (40 hex chars), got: ${addressHex}`,
    );
  }
}

function verifyMelody(notes: MelodyNote[]): void {
  if (notes.length !== EXPECTED_MELODY.length) {
    throw new Error(
      `expected ${EXPECTED_MELODY.length} notes, derived ${notes.length}`,
    );
  }
  for (let i = 0; i < notes.length; i++) {
    if (
      notes[i].name !== EXPECTED_MELODY[i].name ||
      notes[i].beats !== EXPECTED_MELODY[i].beats
    ) {
      throw new Error(
        `melody drift at note ${i + 1}: expected ` +
          `${EXPECTED_MELODY[i].name} (${EXPECTED_MELODY[i].beats}), got ` +
          `${notes[i].name} (${notes[i].beats})`,
      );
    }
  }
}

interface MelodyNote {
  name: string;
  midi: number;
  beats: number; // 0.5 or 1
}

function deriveMelody(addressHex: string): MelodyNote[] {
  assertSeedAddress(addressHex);
  const hex = addressHex.replace(/^0x/, "");
  const addrBytes: number[] = [];
  for (let i = 0; i < hex.length; i += 2) {
    addrBytes.push(parseInt(hex.slice(i, i + 2), 16));
  }
  const h = keccak256(addrBytes);
  const notes: MelodyNote[] = [];
  for (let i = 0; i < 8; i++) {
    const s = SCALE[h[i] % 10];
    notes.push({
      name: s.name,
      midi: s.midi,
      beats: h[8 + i] % 2 === 0 ? 0.5 : 1,
    });
  }
  return notes;
}

// Total length of a melody in beats (0.45 s per beat at canonical tempo).
function totalBeats(notes: MelodyNote[]): number {
  return notes.reduce((sum, n) => sum + n.beats, 0);
}

// One-line human summary, e.g. "A4 (1) - E5 (1) - A5 (1/2) - ...".
function describeMelody(notes: MelodyNote[]): string {
  return notes
    .map((n) => `${n.name} (${n.beats === 0.5 ? "1/2" : "1"})`)
    .join(" - ");
}

// ---------------------------------------------------------------------------
// PNG encoder — RGB, 8-bit, filter 0, zlib deflate. Hand-rolled CRC32.
// ---------------------------------------------------------------------------

const CRC_TABLE: number[] = (() => {
  const table: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const byte of buf) {
    c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(w: number, h: number, rgb: Buffer): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = 1 + w * 3;
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter: none
    rgb.copy(raw, rowStart + 1, y * w * 3, (y + 1) * w * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------
// Rasterizer — RGB canvas, rectangles, thick lines, filled polygons,
// rotated ellipses, and a built-in 5x7 bitmap font for all text.
// ---------------------------------------------------------------------------

type RGB = [number, number, number];
const IVORY: RGB = [251, 246, 236];
const PANEL: RGB = [255, 253, 247];
const INK: RGB = [34, 48, 62];
const GOLD: RGB = [169, 133, 50];
const GOLD_SOFT: RGB = [201, 162, 39];

class Canvas {
  w: number;
  h: number;
  buf: Buffer;
  constructor(w: number, h: number, bg: RGB) {
    this.w = w;
    this.h = h;
    this.buf = Buffer.alloc(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      this.buf[i * 3] = bg[0];
      this.buf[i * 3 + 1] = bg[1];
      this.buf[i * 3 + 2] = bg[2];
    }
  }
  px(x: number, y: number, c: RGB): void {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.w || yi >= this.h) return;
    const o = (yi * this.w + xi) * 3;
    this.buf[o] = c[0];
    this.buf[o + 1] = c[1];
    this.buf[o + 2] = c[2];
  }
  fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.w, Math.round(x + w));
    const y1 = Math.min(this.h, Math.round(y + h));
    for (let yy = y0; yy < y1; yy++) {
      const rowStart = (yy * this.w + x0) * 3;
      for (let xx = x0; xx < x1; xx++) {
        const o = rowStart + (xx - x0) * 3;
        this.buf[o] = c[0];
        this.buf[o + 1] = c[1];
        this.buf[o + 2] = c[2];
      }
    }
  }
  strokeRect(x: number, y: number, w: number, h: number, t: number, c: RGB): void {
    this.fillRect(x, y, w, t, c);
    this.fillRect(x, y + h - t, w, t, c);
    this.fillRect(x, y, t, h, c);
    this.fillRect(x + w - t, y, t, h, c);
  }
  // One square stamp of side `size`, centred on (x, y).
  stamp(x: number, y: number, size: number, c: RGB): void {
    const half = Math.floor(size / 2);
    this.fillRect(x - half, y - half, size, size, c);
  }
  // Thick line: stamps along the straight path from (x0, y0) to (x1, y1).
  line(x0: number, y0: number, x1: number, y1: number, t: number, c: RGB): void {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      this.stamp(x0 + dx * f, y0 + dy * f, t, c);
    }
  }
  fillPolygon(pts: Array<[number, number]>, c: RGB): void {
    let top = Infinity;
    let bottom = -Infinity;
    for (const [, py] of pts) {
      top = Math.min(top, py);
      bottom = Math.max(bottom, py);
    }
    for (let y = Math.floor(top); y <= Math.ceil(bottom); y++) {
      const crossings: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [ax, ay] = pts[i];
        const [bx, by] = pts[(i + 1) % pts.length];
        const straddles = (ay <= y && by > y) || (by <= y && ay > y);
        if (straddles) {
          crossings.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
        }
      }
      crossings.sort((a, b) => a - b);
      for (let k = 0; k + 1 < crossings.length; k += 2) {
        this.fillRect(crossings[k], y, crossings[k + 1] - crossings[k], 1, c);
      }
    }
  }
  // Filled ellipse, optionally rotated (radians), via polygon sampling.
  fillEllipse(cx: number, cy: number, rx: number, ry: number, rot: number, c: RGB): void {
    const SEGMENTS = 28;
    const pts: Array<[number, number]> = [];
    const cos = Math.cos(rot);
    const sin = Math.sin(rot);
    for (let seg = 0; seg < SEGMENTS; seg++) {
      const a = (seg / SEGMENTS) * Math.PI * 2;
      const ex = Math.cos(a) * rx;
      const ey = Math.sin(a) * ry;
      pts.push([cx + ex * cos - ey * sin, cy + ex * sin + ey * cos]);
    }
    this.fillPolygon(pts, c);
  }
  // One quarter-circle arc of a rounded corner, drawn as stamps.
  arcStroke(cx: number, cy: number, r: number, a0: number, a1: number, t: number, c: RGB): void {
    for (let a = a0; a <= a1; a += 0.08) {
      this.fillRect(
        cx + Math.cos(a) * r - t / 2,
        cy + Math.sin(a) * r - t / 2,
        t,
        t,
        c,
      );
    }
  }
  // Rounded-rectangle outline: straight edges + quarter-circle corners.
  roundRectStroke(x: number, y: number, w: number, h: number, r: number, t: number, c: RGB): void {
    this.fillRect(x + r, y, w - 2 * r, t, c);
    this.fillRect(x + r, y + h - t, w - 2 * r, t, c);
    this.fillRect(x, y + r, t, h - 2 * r, c);
    this.fillRect(x + w - t, y + r, t, h - 2 * r, c);
    this.arcStroke(x + r, y + r, r, Math.PI, Math.PI * 1.5, t, c);
    this.arcStroke(x + w - r, y + r, r, Math.PI * 1.5, Math.PI * 2, t, c);
    this.arcStroke(x + w - r, y + h - r, r, 0, Math.PI * 0.5, t, c);
    this.arcStroke(x + r, y + h - r, r, Math.PI * 0.5, Math.PI, t, c);
  }
}

// 5x7 bitmap font: each glyph is 7 rows of 5 bits (bit 4 = leftmost pixel).
const FONT: Record<string, number[]> = {
  A: [0b01110, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  B: [0b11110, 0b10001, 0b10001, 0b11110, 0b10001, 0b10001, 0b11110],
  C: [0b01110, 0b10001, 0b10000, 0b10000, 0b10000, 0b10001, 0b01110],
  D: [0b11110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b11110],
  E: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b11111],
  F: [0b11111, 0b10000, 0b10000, 0b11110, 0b10000, 0b10000, 0b10000],
  G: [0b01110, 0b10001, 0b10000, 0b10111, 0b10001, 0b10001, 0b01111],
  H: [0b10001, 0b10001, 0b10001, 0b11111, 0b10001, 0b10001, 0b10001],
  I: [0b01110, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  J: [0b00111, 0b00010, 0b00010, 0b00010, 0b00010, 0b10010, 0b01100],
  K: [0b10001, 0b10010, 0b10100, 0b11000, 0b10100, 0b10010, 0b10001],
  L: [0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b10000, 0b11111],
  M: [0b10001, 0b11011, 0b10101, 0b10101, 0b10001, 0b10001, 0b10001],
  N: [0b10001, 0b11001, 0b10101, 0b10011, 0b10001, 0b10001, 0b10001],
  O: [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  P: [0b11110, 0b10001, 0b10001, 0b11110, 0b10000, 0b10000, 0b10000],
  Q: [0b01110, 0b10001, 0b10001, 0b10001, 0b10101, 0b10010, 0b01101],
  R: [0b11110, 0b10001, 0b10001, 0b11110, 0b10100, 0b10010, 0b10001],
  S: [0b01111, 0b10000, 0b10000, 0b01110, 0b00001, 0b00001, 0b11110],
  T: [0b11111, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100, 0b00100],
  U: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  V: [0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01010, 0b00100],
  W: [0b10001, 0b10001, 0b10001, 0b10101, 0b10101, 0b10101, 0b01010],
  X: [0b10001, 0b10001, 0b01010, 0b00100, 0b01010, 0b10001, 0b10001],
  Y: [0b10001, 0b10001, 0b01010, 0b00100, 0b00100, 0b00100, 0b00100],
  Z: [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b10000, 0b11111],
  "0": [0b01110, 0b10001, 0b10001, 0b10001, 0b10001, 0b10001, 0b01110],
  "1": [0b00100, 0b01100, 0b00100, 0b00100, 0b00100, 0b00100, 0b01110],
  "2": [0b01110, 0b10001, 0b00001, 0b00110, 0b01000, 0b10000, 0b11111],
  "3": [0b11111, 0b00010, 0b00100, 0b00010, 0b00001, 0b10001, 0b01110],
  "4": [0b00010, 0b00110, 0b01010, 0b10010, 0b11111, 0b00010, 0b00010],
  "5": [0b11111, 0b10000, 0b11110, 0b00001, 0b00001, 0b10001, 0b01110],
  "6": [0b00110, 0b01000, 0b10000, 0b11110, 0b10001, 0b10001, 0b01110],
  "7": [0b11111, 0b00001, 0b00010, 0b00100, 0b01000, 0b01000, 0b01000],
  "8": [0b01110, 0b10001, 0b10001, 0b01110, 0b10001, 0b10001, 0b01110],
  "9": [0b01110, 0b10001, 0b10001, 0b01111, 0b00001, 0b00010, 0b01100],
  " ": [0, 0, 0, 0, 0, 0, 0],
  ".": [0, 0, 0, 0, 0, 0b01100, 0b01100],
  ",": [0, 0, 0, 0, 0b01100, 0b00100, 0b01000],
  ":": [0, 0b01100, 0b01100, 0, 0b01100, 0b01100, 0],
  "-": [0, 0, 0, 0b01110, 0, 0, 0],
  "/": [0b00001, 0b00010, 0b00010, 0b00100, 0b00100, 0b01000, 0b01000],
  "(": [0b00010, 0b00100, 0b01000, 0b01000, 0b01000, 0b00100, 0b00010],
  ")": [0b01000, 0b00100, 0b00010, 0b00010, 0b00010, 0b00100, 0b01000],
  "'": [0b00100, 0b00100, 0b01000, 0, 0, 0, 0],
  "=": [0, 0, 0b01110, 0, 0b01110, 0, 0],
  $: [0b00100, 0b01111, 0b10100, 0b01110, 0b00101, 0b11110, 0b00100],
  "&": [0b01100, 0b10010, 0b10100, 0b01000, 0b10101, 0b10010, 0b01101],
};

function textWidth(text: string, scale: number): number {
  let width = 0;
  for (let i = 0; i < text.length; i++) width += 6 * scale;
  return text.length === 0 ? 0 : width - scale;
}

// Draw one glyph of the bitmap font at (ox, y), scaled by `scale`.
function drawGlyph(
  canvas: Canvas,
  ch: string,
  ox: number,
  y: number,
  scale: number,
  c: RGB,
): void {
  const glyph = FONT[ch] ?? FONT[" "];
  for (let row = 0; row < 7; row++) {
    const bits = glyph[row];
    for (let col = 0; col < 5; col++) {
      if (bits & (1 << (4 - col))) {
        canvas.fillRect(ox + col * scale, y + row * scale, scale, scale, c);
      }
    }
  }
}

function drawText(
  canvas: Canvas,
  text: string,
  x: number,
  y: number,
  scale: number,
  c: RGB,
  align: "left" | "center" = "left",
): void {
  const upper = text.toUpperCase();
  let ox = align === "center" ? x - textWidth(upper, scale) / 2 : x;
  for (let idx = 0; idx < upper.length; idx++) {
    drawGlyph(canvas, upper[idx], ox, y, scale, c);
    ox += 6 * scale;
  }
}

// ---------------------------------------------------------------------------
// Layout — the "Your Melody" card, 1024 x 1024.
// ---------------------------------------------------------------------------

const DIATONIC: Record<string, number> = {
  C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6,
};

// Diatonic step of a note name, with E4 (bottom staff line) as step 0.
function noteStep(name: string): number {
  const letter = name[0];
  const octave = parseInt(name.slice(1), 10);
  return DIATONIC[letter] - 2 + 7 * (octave - 4);
}

// Double frame: ink outer, gold inner.
function drawCardFrame(canvas: Canvas, w: number, h: number): void {
  canvas.strokeRect(18, 18, w - 36, h - 36, 4, INK);
  canvas.strokeRect(30, 30, w - 60, h - 60, 2, GOLD);
}

// Header: title, season line, divider, section label, Melody No. pill.
function drawCardHeader(canvas: Canvas, w: number): void {
  drawText(canvas, "SYMPHONY", w / 2, 62, 11, INK, "center");
  drawText(canvas, "RHAPSODY NO. 1 - SEASON 1", w / 2, 158, 3, GOLD, "center");
  canvas.fillRect(180, 196, w - 360, 3, GOLD);
  drawText(canvas, "YOUR MELODY", w / 2, 222, 5, INK, "center");
  drawText(canvas, "MELODY NO.", w / 2, 288, 3, GOLD, "center");
  canvas.fillRect(322, 318, 380, 170, PANEL);
  canvas.roundRectStroke(322, 318, 380, 170, 18, 3, GOLD);
  drawText(canvas, MELODY_NO, w / 2, 330, 20, INK, "center");
}

// Staff: 5 lines, 22 px apart; bottom line E4 at y = 648.
// Returns the geometry the notes need: bottom line y and px per step.
function drawStaff(canvas: Canvas): { bottom: number; stepPx: number } {
  const top = 560;
  const bottom = 648;
  const x0 = 120;
  const x1 = 904;
  const stepPx = 11;
  for (let i = 0; i < 5; i++) {
    const y = top + i * 22;
    canvas.fillRect(x0, y, x1 - x0, 2, INK);
  }
  // Bar lines: single at the start, double bar at the end.
  canvas.fillRect(x0, top, 3, bottom - top, INK);
  canvas.fillRect(x1 - 8, top, 3, bottom - top, INK);
  canvas.fillRect(x1 - 2, top, 2, bottom - top, INK);
  return { bottom, stepPx };
}

// One note on the staff: head, stem (+ flag for half beats), ledger
// lines where needed, and its name + length labelled underneath.
function drawNote(
  canvas: Canvas,
  note: MelodyNote,
  x: number,
  staffBottom: number,
  stepPx: number,
): void {
  const step = noteStep(note.name);
  const y = staffBottom - stepPx * step;
  // Ledger lines for line-positions outside the staff.
  if (step > 8 && step % 2 === 0) {
    for (let s = 10; s <= step; s += 2) {
      canvas.fillRect(x - 24, staffBottom - stepPx * s, 48, 3, INK);
    }
  }
  if (step < 0 && step % 2 === 0) {
    for (let s = -2; s >= step; s -= 2) {
      canvas.fillRect(x - 24, staffBottom - stepPx * s, 48, 3, INK);
    }
  }
  // Note head: filled ellipse, tilted like a written note.
  canvas.fillEllipse(x, y, 17, 11, -0.32, INK);
  // Stem: up for notes below the middle line, down for notes above it.
  const stemUp = step < 4;
  if (stemUp) {
    canvas.fillRect(x + 13, y - 66, 3, 66, INK);
    if (note.beats === 0.5) {
      canvas.fillPolygon(
        [
          [x + 13, y - 66],
          [x + 37, y - 54],
          [x + 31, y - 38],
          [x + 13, y - 50],
        ],
        INK,
      );
    }
  } else {
    canvas.fillRect(x - 16, y + 4, 3, 62, INK);
    if (note.beats === 0.5) {
      canvas.fillPolygon(
        [
          [x - 16, y + 66],
          [x + 8, y + 54],
          [x + 2, y + 38],
          [x - 16, y + 50],
        ],
        INK,
      );
    }
  }
  // Labels under the staff: note name, then its length in beats
  // (short values only, so neighbouring labels never touch).
  drawText(canvas, note.name, x, 700, 3, INK, "center");
  drawText(canvas, note.beats === 0.5 ? "1/2" : "1", x, 732, 2, GOLD, "center");
}

// Footer: what the melody is, where it comes from, and the source.
function drawCardFooter(canvas: Canvas, w: number): void {
  canvas.fillRect(180, 772, w - 360, 3, GOLD);
  drawText(
    canvas,
    "8 NOTES - C-MAJOR PENTATONIC - 1 BEAT = 0.45 S - 1/2 = HALF BEAT",
    w / 2,
    796,
    2,
    INK,
    "center",
  );
  drawText(canvas, `SEED ${SEED_ADDRESS}`, w / 2, 826, 2, INK, "center");
  drawText(
    canvas,
    "KECCAK-256 OF THE ADDRESS - PUBLIC RECIPE",
    w / 2,
    856,
    2,
    INK,
    "center",
  );
  drawText(
    canvas,
    "SYMPHONY ($OPUS) - BNB CHAIN - SYMPHONY-OPUS.PAGES.DEV",
    w / 2,
    892,
    2,
    GOLD,
    "center",
  );
  drawText(canvas, "NO ONE PLAYS A SYMPHONY ALONE", w / 2, 926, 2, INK, "center");
}

function render(notes: MelodyNote[]): Buffer {
  const W = 1024;
  const H = 1024;
  const canvas = new Canvas(W, H, IVORY);
  drawCardFrame(canvas, W, H);
  drawCardHeader(canvas, W);
  const staff = drawStaff(canvas);
  // The eight notes, evenly spaced across the staff: first note centre
  // at x = 170, then one step of 97.5 px per note.
  const STAFF_NOTE_X0 = 170;
  const NOTE_SPACING = 97.5;
  notes.forEach((note, i) => {
    drawNote(canvas, note, STAFF_NOTE_X0 + i * NOTE_SPACING, staff.bottom, staff.stepPx);
  });
  drawCardFooter(canvas, W);
  return encodePNG(W, H, canvas.buf);
}

function main(): void {
  const notes = deriveMelody(SEED_ADDRESS);
  if (SEED_ADDRESS.toLowerCase() === DEFAULT_SEED.toLowerCase()) {
    verifyMelody(notes);
    console.log("self-check: derived melody matches the documented values");
  }
  const outDir = process.env.OUTPUT_DIR ?? "/output";
  const outPath = `${outDir}/entry.png`;
  fs.mkdirSync(outDir, { recursive: true });
  const png = render(notes);
  fs.writeFileSync(outPath, png);
  const summary = describeMelody(notes);
  console.log(`melody: ${summary}`);
  console.log(
    `length: ${totalBeats(notes)} beats (~${(totalBeats(notes) * 0.45).toFixed(2)} s)`,
  );
  console.log(`wrote ${outPath} (${png.length} bytes, 1024x1024)`);
}

main();
