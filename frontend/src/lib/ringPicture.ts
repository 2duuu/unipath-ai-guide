/** The ring as a PNG for the Excel file, calculated point by point, because not every browser allows reading from its canvas. */
import { COST_COLORS, drawnSlice, type Slice } from '@/lib/costRing';

const CRC = Array.from({ length: 256 }, (_, byte) => {
  let value = byte;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});
const crc = (bytes: Uint8Array) => (bytes.reduce((sum, byte) => CRC[(sum ^ byte) & 255] ^ (sum >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
const joined = (parts: Uint8Array[]) => {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let place = 0;
  for (const part of parts) {
    all.set(part, place);
    place += part.length;
  }
  return all;
};
const number = (value: number) => Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);

function chunk(name: string, data: Uint8Array): Uint8Array {
  const body = joined([Uint8Array.from(name, (letter) => letter.charCodeAt(0)), data]);
  return joined([number(data.length), body, number(crc(body))]);
}

/** In the format of a PNG but not made smaller: the Excel file does that itself. */
function stored(data: Uint8Array): Uint8Array {
  const parts = [Uint8Array.of(0x78, 0x01)];
  for (let place = 0; place < data.length; place += 65535) {
    const part = data.subarray(place, place + 65535);
    const { length } = part;
    parts.push(Uint8Array.of(place + length >= data.length ? 1 : 0, length, length >> 8, ~length, ~length >> 8), part);
  }
  let [a, b] = [1, 0];
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  return joined([...parts, number(((b << 16) | a) >>> 0)]);
}

/** Red, green and blue in three bytes a point, on white. */
export function ringPicture(slices: Slice[], size: number): Uint8Array {
  const [outer, inner] = [size / 2 - 2, size * 0.31];
  const middle = (outer + inner) / 2;
  const drawn = slices.map((slice) => ({
    ...drawnSlice(slice, 0.007), color: [1, 3, 5].map((at) => parseInt(COST_COLORS[slice.id].slice(at, at + 2), 16)),
  }));
  const rows = new Uint8Array(size * (size * 3 + 1)).fill(255);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 3 + 1);
    rows[row] = 0;
    for (let x = 0; x < size; x++) {
      const [right, up] = [x + 0.5 - size / 2, size / 2 - y - 0.5];
      const distance = Math.hypot(right, up);
      if (distance > outer + 1 || distance < inner - 1) continue;
      const turn = (Math.atan2(right, up) / (2 * Math.PI) + 1) % 1;
      const slice = drawn.find(({ start, end }) => turn >= start && turn < end);
      if (!slice) continue;
      // Half covered points at the edges get a lighter color, so that they look smooth.
      const cover = Math.max(0, Math.min(1, outer - distance + 0.5, distance - inner + 0.5));
      const toSide = drawn.length === 1 ? 1 : Math.min(1, 0.5 + Math.min(turn - slice.start, slice.end - turn) * 2 * Math.PI * middle);
      slice.color.forEach((part, index) => { rows[row + 1 + x * 3 + index] = Math.round(255 + (part - 255) * cover * toSide); });
    }
  }
  const kind = Uint8Array.of(8, 2, 0, 0, 0);
  return joined([
    Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', joined([number(size), number(size), kind])), chunk('IDAT', stored(rows)), chunk('IEND', new Uint8Array()),
  ]);
}
