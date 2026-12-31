/** Read a PNG as an image program would. It fails for a file that is damaged. */
import { crc32, inflateSync } from "node:zlib";

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** `pixelsOf` gives the places with this #rrggbb color, from the top left, without those that are see-through. */
export function readPng(bytes: Uint8Array) {
  const file = Buffer.from(bytes);
  if (file.toString("latin1", 0, 8) !== "\x89PNG\r\n\x1a\n") throw new Error("Not a PNG");
  const chunks: { type: string; data: Buffer }[] = [];
  for (let at = 8; at < file.length;) {
    const end = at + 8 + file.readUInt32BE(at);
    const type = file.toString("latin1", at + 4, at + 8);
    if (crc32(file.subarray(at + 4, end)) !== file.readUInt32BE(end)) throw new Error(`Wrong checksum of ${type}`);
    chunks.push({ type, data: file.subarray(at + 8, end) });
    at = end + 4;
  }
  if (chunks[0]?.type !== "IHDR" || chunks.at(-1)?.type !== "IEND") throw new Error("Not a complete PNG");
  const all = (type: string) => Buffer.concat(chunks.filter((chunk) => chunk.type === type).map(({ data }) => data));
  const header = chunks[0].data;
  const [width, height, depth, colorType, interlaced] = [header.readUInt32BE(0), header.readUInt32BE(4), header[8], header[9], header[12]];
  if (interlaced || depth > 8 || !(colorType in CHANNELS)) throw new Error("A kind of PNG that the tests cannot read");
  const channels = CHANNELS[colorType];
  const step = Math.max(1, (channels * depth) / 8);
  const length = Math.ceil((width * channels * depth) / 8);
  const data = inflateSync(all("IDAT"));
  if (data.length !== height * (length + 1)) throw new Error("Not as many pixels as the PNG says");

  const lines: Uint8Array[] = [];
  for (let y = 0; y < height; y++) {
    const filter = data[y * (length + 1)];
    const line = Uint8Array.from(data.subarray(y * (length + 1) + 1, (y + 1) * (length + 1)));
    const above = lines[y - 1] ?? new Uint8Array(length);
    for (let x = 0; x < length; x++) {
      const [a, b, c] = [line[x - step] ?? 0, above[x], above[x - step] ?? 0];
      const [pa, pb, pc] = [Math.abs(b - c), Math.abs(a - c), Math.abs(a + b - 2 * c)];
      const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      line[x] += [0, a, b, (a + b) >> 1, paeth][filter];
    }
    lines.push(line);
  }

  const palette = all("PLTE");
  const paletteAlpha = all("tRNS");
  const sample = (line: Uint8Array, index: number) => (line[(index * depth) >> 3] >> (8 - depth - ((index * depth) % 8))) & (2 ** depth - 1);
  const pixels = lines.flatMap((line, y) => Array.from({ length: width }, (_, x) => {
    const values = Array.from({ length: channels }, (_, channel) => sample(line, x * channels + channel));
    const gray = Math.round((values[0] * 255) / (2 ** depth - 1));
    const [rgb, alpha] = colorType === 3 ? [[...palette.subarray(values[0] * 3, values[0] * 3 + 3)], paletteAlpha[values[0]] ?? 255]
      : channels < 3 ? [[gray, gray, gray], values[1] ?? 255] : [values.slice(0, 3), values[3] ?? 255];
    return { x, y, alpha, color: `#${rgb.map((value) => value.toString(16).padStart(2, "0")).join("")}` };
  }));
  return { width, height, pixelsOf: (color: string) => pixels.filter((pixel) => pixel.color === color && pixel.alpha === 255) };
}
