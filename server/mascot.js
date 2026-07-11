const DEFAULT_WIDTH = 192;
const DEFAULT_HEIGHT = 128;

export const MASCOT_PREVIEW = [
  '       /\\      /\\',
  '    .-`  `----`  `-.',
  '   /      |          \\',
  '  |       o----\\     |',
  '  |   o    \\__/   o  |',
  '   \\              /',
  '    `-.__________.-`',
  '       /        \\',
  '      /          \\'
];

/**
 * Draws the web app's alarm-clock friend as a sparse, one-bit thermal raster.
 * Set bits are black and the most-significant bit is the left-most pixel in
 * each byte, as expected by Epson raster commands.
 */
export function buildMascotRaster({ width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT } = {}) {
  const bytesPerRow = Math.ceil(width / 8);
  const data = Buffer.alloc(bytesPerRow * height);

  const setPixel = (rawX, rawY) => {
    const x = Math.round(rawX);
    const y = Math.round(rawY);
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    data[y * bytesPerRow + Math.floor(x / 8)] |= 0x80 >> (x % 8);
  };

  const dot = (x, y, radius = 1) => {
    const squaredRadius = radius * radius;
    for (let offsetY = -radius; offsetY <= radius; offsetY += 1) {
      for (let offsetX = -radius; offsetX <= radius; offsetX += 1) {
        if (offsetX * offsetX + offsetY * offsetY <= squaredRadius) {
          setPixel(x + offsetX, y + offsetY);
        }
      }
    }
  };

  const line = (startX, startY, endX, endY, thickness = 2) => {
    const distance = Math.max(Math.abs(endX - startX), Math.abs(endY - startY));
    if (distance === 0) {
      dot(startX, startY, Math.max(1, Math.floor(thickness / 2)));
      return;
    }
    const radius = Math.max(1, Math.floor(thickness / 2));
    for (let step = 0; step <= distance; step += 1) {
      const progress = step / distance;
      dot(
        startX + (endX - startX) * progress,
        startY + (endY - startY) * progress,
        radius
      );
    }
  };

  const polyline = (points, thickness = 2) => {
    for (let index = 1; index < points.length; index += 1) {
      line(...points[index - 1], ...points[index], thickness);
    }
  };

  const ring = (centerX, centerY, radius, thickness = 2) => {
    const outer = radius + thickness / 2;
    const inner = Math.max(0, radius - thickness / 2);
    const outerSquared = outer * outer;
    const innerSquared = inner * inner;
    const bound = Math.ceil(outer);
    for (let y = -bound; y <= bound; y += 1) {
      for (let x = -bound; x <= bound; x += 1) {
        const distanceSquared = x * x + y * y;
        if (distanceSquared <= outerSquared && distanceSquared >= innerSquared) {
          setPixel(centerX + x, centerY + y);
        }
      }
    }
  };

  const quadraticCurve = (start, control, end, thickness = 2) => {
    let previous = start;
    for (let step = 1; step <= 24; step += 1) {
      const progress = step / 24;
      const inverse = 1 - progress;
      const point = [
        inverse * inverse * start[0] + 2 * inverse * progress * control[0] + progress * progress * end[0],
        inverse * inverse * start[1] + 2 * inverse * progress * control[1] + progress * progress * end[1]
      ];
      line(...previous, ...point, thickness);
      previous = point;
    }
  };

  const centerX = Math.floor(width / 2);
  const centerY = 64;

  // Alarm bells and feet echo the SVG mascot used in the dashboard.
  polyline([
    [centerX - 55, 29],
    [centerX - 39, 10],
    [centerX - 25, 31]
  ], 3);
  polyline([
    [centerX + 55, 29],
    [centerX + 39, 10],
    [centerX + 25, 31]
  ], 3);
  polyline([
    [centerX - 25, 104],
    [centerX - 32, 119],
    [centerX - 44, 126]
  ], 3);
  polyline([
    [centerX + 25, 104],
    [centerX + 32, 119],
    [centerX + 44, 126]
  ], 3);

  // Clock casing, face, hour marks, hands and pin.
  ring(centerX, centerY, 49, 4);
  ring(centerX, centerY, 40, 2);
  line(centerX, centerY - 33, centerX, centerY - 26, 2);
  line(centerX, centerY + 26, centerX, centerY + 33, 2);
  line(centerX - 33, centerY, centerX - 26, centerY, 2);
  line(centerX + 26, centerY, centerX + 33, centerY, 2);
  line(centerX, centerY, centerX, centerY - 22, 3);
  line(centerX, centerY, centerX + 18, centerY + 11, 3);
  dot(centerX, centerY, 3);

  // A happy face: two cheeks and the same curved smile as the web mascot.
  dot(centerX - 24, centerY + 15, 3);
  dot(centerX + 24, centerY + 15, 3);
  quadraticCurve(
    [centerX - 17, centerY + 14],
    [centerX, centerY + 28],
    [centerX + 17, centerY + 14],
    2
  );

  // Tiny sparkles give the monochrome drawing some of the UI's warmth.
  line(centerX - 77, centerY - 12, centerX - 69, centerY - 12, 2);
  line(centerX - 73, centerY - 16, centerX - 73, centerY - 8, 2);
  line(centerX + 70, centerY - 25, centerX + 76, centerY - 25, 2);
  line(centerX + 73, centerY - 28, centerX + 73, centerY - 22, 2);

  return { width, height, bytesPerRow, data };
}
