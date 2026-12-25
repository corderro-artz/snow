// Small original pixel-art globe. Build-time PNGs need no image library.
import { deflateSync } from "node:zlib";
const crcTable = Array.from({ length: 256 }, (_, v) => {
  for (let i = 0; i < 8; i++) v = (v >>> 1) ^ (v & 1 ? 0xedb88320 : 0);
  return v >>> 0;
});
function chunk(tag, bytes) {
  const type = Buffer.from(tag),
    out = Buffer.alloc(12 + bytes.length);
  out.writeUInt32BE(bytes.length);
  type.copy(out, 4);
  bytes.copy(out, 8);
  let crc = 0xffffffff;
  for (const byte of Buffer.concat([type, bytes]))
    crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, out.length - 4);
  return out;
}
export function globeIcon(size) {
  const scene = Array.from({ length: 64 }, (_, y) =>
    Array(64).fill(y < 40 ? "102a39" : "102635"),
  );
  const pixel = (x, y, c) => {
    if (x >= 0 && y >= 0 && x < 64 && y < 64) scene[y][x] = c;
  };
  const rect = (x, y, w, h, c) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) pixel(i, j, c);
  };
  for (let y = 9; y <= 46; y++)
    for (let x = 12; x <= 51; x++) {
      const r = (x - 31.5) ** 2 + (y - 28) ** 2;
      if (r < 375)
        pixel(x, y, r > 332 ? "82bebf" : y < 28 ? "295064" : "34647a");
      if (r < 321 && y > 38 + Math.sin(x * 0.3) * 2) pixel(x, y, "cee7de");
    }
  for (const [x, y, l] of [
    [18, 19, 8],
    [22, 16, 4],
    [39, 13, 3],
  ])
    rect(x, y, l === 8 ? 2 : l, l === 8 ? 5 : 2, "e4fff8");
  for (const [x, y] of [
    [22, 27],
    [31, 17],
    [35, 22],
    [46, 27],
    [17, 32],
    [30, 32],
    [41, 36],
    [25, 20],
  ])
    rect(x, y, 1, 2, "f2e7ee");
  const pine = (x, y, sz) => {
    for (let i = 0; i < sz; i++)
      rect(
        x - Math.floor(i * 0.53),
        y + i,
        1 + 2 * Math.floor(i * 0.53),
        1,
        "70bca6",
      );
    rect(x, y + sz, 2, 3, "214253");
  };
  pine(30, 23, 10);
  pine(30, 28, 12);
  pine(39, 31, 8);
  rect(19, 44, 26, 2, "e6b792");
  rect(18, 46, 28, 3, "b97578");
  rect(16, 49, 32, 3, "a76870");
  rect(16, 52, 32, 2, "6f495b");
  rect(20, 46, 9, 1, "f5c6a7");
  const rows = Buffer.alloc(size * (size * 3 + 1)),
    rgb = scene.map((row) => row.map((hex) => Buffer.from(hex, "hex")));
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++)
      rgb[Math.floor((y * 64) / size)][Math.floor((x * 64) / size)].copy(
        rows,
        y * (size * 3 + 1) + 1 + 3 * x,
      );
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
