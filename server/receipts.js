import { formatDuration, formatReceiptInstant } from './time.js';
import { buildMascotRaster, MASCOT_PREVIEW } from './mascot.js';

const ESC = 0x1b;
const GS = 0x1d;
const MASCOT_RASTER = buildMascotRaster();
const CP1252_EXTRA_CHARACTERS = new Map([
  ['\u20ac', 0x80], ['\u201a', 0x82], ['\u0192', 0x83], ['\u201e', 0x84],
  ['\u2026', 0x85], ['\u2020', 0x86], ['\u2021', 0x87], ['\u02c6', 0x88],
  ['\u2030', 0x89], ['\u0160', 0x8a], ['\u2039', 0x8b], ['\u0152', 0x8c],
  ['\u017d', 0x8e], ['\u2018', 0x91], ['\u2019', 0x92], ['\u201c', 0x93],
  ['\u201d', 0x94], ['\u2022', 0x95], ['\u2013', 0x96], ['\u2014', 0x97],
  ['\u02dc', 0x98], ['\u2122', 0x99], ['\u0161', 0x9a], ['\u203a', 0x9b],
  ['\u0153', 0x9c], ['\u017e', 0x9e], ['\u0178', 0x9f]
]);

export function buildClockInReceipt({ userName, shift, today, recordedAt, timeZone, columns = 48 }) {
  const receiptName = sanitizeText(userName);
  return createReceipt(
    [
      block("BEBU'S", { align: 'center', bold: true, width: 2, height: 2 }),
      block('HOME SHIFT', { align: 'center', bold: true }),
      block('CLOCK-IN RECEIPT', { align: 'center' }),
      block(rule(columns)),
      block(`Hi ${receiptName}!`, { align: 'center', bold: true }),
      block('A little shift makes a lovely home.', { align: 'center' }),
      block(''),
      block(pair('Clocked in', formatReceiptInstant(Date.parse(shift.clockedInAt), timeZone), columns)),
      block(pair('Today so far', formatDuration(today.totalSeconds), columns)),
      block(pair('Shift number', `#${shift.id}`, columns)),
      block(rule(columns)),
      block('You showed up. That already counts.', { align: 'center' }),
      block('Have a cozy, productive shift! <3', { align: 'center', bold: true }),
      block(''),
      block(`Printed ${formatReceiptInstant(Date.parse(recordedAt), timeZone)}`, { align: 'center' })
    ],
    columns
  );
}

export function buildClockOutReceipt({ userName, shift, today, recordedAt, adjusted, timeZone, columns = 48 }) {
  const receiptName = sanitizeText(userName);
  const blocks = [
    block("BEBU'S", { align: 'center', bold: true, width: 2, height: 2 }),
    block('HOME SHIFT', { align: 'center', bold: true }),
    block(adjusted ? 'ADJUSTED CLOCK-OUT' : 'CLOCK-OUT RECEIPT', { align: 'center' }),
    block(rule(columns)),
    block('SHIFT COMPLETE!', { align: 'center', bold: true, width: 2, height: 2 }),
    block(''),
    block(pair('Clocked in', formatReceiptInstant(Date.parse(shift.clockedInAt), timeZone), columns)),
    block(pair('Clocked out', formatReceiptInstant(Date.parse(shift.clockedOutAt), timeZone), columns)),
    block(pair('This shift', formatDuration(shift.durationSeconds), columns), { bold: true }),
    block(pair('Today total', formatDuration(today.totalSeconds), columns), { bold: true }),
    block(pair('Shift number', `#${shift.id}`, columns)),
  ];

  if (adjusted) {
    blocks.push(
      block(rule(columns, '.')),
      block('Clock-out time adjusted retroactively.', { align: 'center' }),
      block(pair('Recorded at', formatReceiptInstant(Date.parse(recordedAt), timeZone), columns))
    );
  }

  blocks.push(
    block(rule(columns)),
    block(`Beautiful work, ${receiptName}.`, { align: 'center', bold: true }),
    block('Rest, reset, and enjoy your home. <3', { align: 'center' }),
    block(''),
    block(`Printed ${formatReceiptInstant(Date.parse(recordedAt), timeZone)}`, { align: 'center' })
  );

  return createReceipt(blocks, columns);
}

export function buildTestReceipt({ userName, timeZone, now = Date.now(), columns = 48 }) {
  const receiptName = sanitizeText(userName);
  const ruler = Array.from({ length: columns }, (_, index) => String((index + 1) % 10)).join('');
  return createReceipt(
    [
      block("BEBU'S", { align: 'center', bold: true, width: 2, height: 2 }),
      block('PRINTER TEST', { align: 'center', bold: true }),
      block(rule(columns)),
      block('Left aligned text'),
      block('Centred text', { align: 'center' }),
      block('Right aligned text', { align: 'right' }),
      block('Bold emphasis', { bold: true }),
      block('DOUBLE SIZE', { align: 'center', width: 2, height: 2 }),
      block(rule(columns, '.')),
      block(`${columns}-column ruler (${columns} configured):`),
      block(ruler),
      block('CP1252: cafe\u0301 -> cafe / EUR \u20ac'),
      block(rule(columns)),
      block(`Hello ${receiptName} - printer ready! <3`, { align: 'center', bold: true }),
      block(formatReceiptInstant(now, timeZone), { align: 'center' }),
      block('A partial cut command follows.', { align: 'center' })
    ],
    columns
  );
}

export function createReceipt(blocks, columns) {
  const content = [mascotBlock(), ...blocks];
  return {
    text: renderPreview(content, columns),
    buffer: compileEscPos(content, columns)
  };
}

function mascotBlock() {
  return {
    type: 'graphics',
    raster: MASCOT_RASTER,
    previewLines: MASCOT_PREVIEW
  };
}

function block(text, options = {}) {
  return {
    type: 'text',
    text: String(text),
    align: options.align || 'left',
    bold: Boolean(options.bold),
    width: options.width || 1,
    height: options.height || 1
  };
}

function compileEscPos(blocks, columns) {
  const chunks = [
    Buffer.from([ESC, 0x40]), // ESC @: initialise
    Buffer.from([ESC, 0x74, 0x10]), // ESC t 16: Windows-1252
    Buffer.from([ESC, 0x4d, 0x00]) // ESC M 0: Font A (48 columns)
  ];

  for (const receiptBlock of blocks) {
    if (receiptBlock.type === 'graphics') {
      chunks.push(
        Buffer.from([ESC, 0x45, 0, GS, 0x21, 0, ESC, 0x61, 1]),
        Buffer.from([GS, 0x28, 0x4c, 0x04, 0x00, 0x30, 0x31, 0x32, 0x32]),
        encodeRasterGraphics(receiptBlock.raster),
        Buffer.from([ESC, 0x61, 0, ESC, 0x4a, 0x08])
      );
      continue;
    }

    chunks.push(
      Buffer.from([ESC, 0x61, alignmentValue(receiptBlock.align)]),
      Buffer.from([ESC, 0x45, receiptBlock.bold ? 1 : 0]),
      Buffer.from([GS, 0x21, sizeValue(receiptBlock.width, receiptBlock.height)])
    );
    const availableColumns = Math.max(1, Math.floor(columns / receiptBlock.width));
    const lines = wrapLines(receiptBlock.text.normalize('NFC'), availableColumns);
    chunks.push(encodeCp1252(`${lines.join('\n')}\n`));
  }

  chunks.push(
    Buffer.from([ESC, 0x45, 0, GS, 0x21, 0, ESC, 0x61, 0]),
    Buffer.from('\n', 'ascii'),
    Buffer.from([GS, 0x56, 0x42, 0x00]) // GS V 66 0: feed to cutter, partial cut
  );
  return Buffer.concat(chunks);
}

function renderPreview(blocks, columns) {
  return blocks
    .flatMap((receiptBlock) => {
      if (receiptBlock.type === 'graphics') {
        const previewWidth = Math.max(...receiptBlock.previewLines.map(encodedWidth));
        const padding = ' '.repeat(Math.max(0, Math.floor((columns - previewWidth) / 2)));
        return receiptBlock.previewLines.map((line) => `${padding}${line}`);
      }

      const availableColumns = Math.max(1, Math.floor(columns / receiptBlock.width));
      return wrapLines(receiptBlock.text.normalize('NFC'), availableColumns).map((line) => {
        const width = encodedWidth(line);
        if (receiptBlock.align === 'center') {
          return `${' '.repeat(Math.max(0, Math.floor((columns - width) / 2)))}${line}`;
        }
        if (receiptBlock.align === 'right') return `${' '.repeat(Math.max(0, columns - width))}${line}`;
        return line;
      });
    })
    .join('\n');
}

export function encodeRasterGraphics({ width, height, bytesPerRow, data }) {
  const expectedStride = Math.ceil(width / 8);
  if (bytesPerRow !== expectedStride || data.length !== expectedStride * height) {
    throw new Error('Raster dimensions do not match its data length.');
  }
  if (width < 1 || width > 2_047 || height < 1 || height > 2_047) {
    throw new Error('Raster dimensions exceed Epson Function 112 limits.');
  }

  const payloadLength = 10 + data.length;
  if (payloadLength > 0xffff) {
    throw new Error('Raster payload is too large for GS ( L; use GS 8 L instead.');
  }

  const store = Buffer.from([
    GS, 0x28, 0x4c,
    payloadLength & 0xff, (payloadLength >>> 8) & 0xff,
    0x30, 0x70, 0x30, 0x01, 0x01, 0x31,
    width & 0xff, (width >>> 8) & 0xff,
    height & 0xff, (height >>> 8) & 0xff
  ]);
  const print = Buffer.from([GS, 0x28, 0x4c, 0x02, 0x00, 0x30, 0x32]);
  return Buffer.concat([store, data, print]);
}

function wrapLines(text, columns) {
  if (text === '') return [''];
  return text.split('\n').flatMap((line) => wrapLine(line, columns));
}

function wrapLine(line, columns) {
  if (encodedWidth(line) <= columns) return [line];
  const words = line.split(/\s+/);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (encodedWidth(word) > columns) {
      if (current) lines.push(current);
      const characters = [...word];
      let segment = '';
      for (const character of characters) {
        if (segment && encodedWidth(segment + character) > columns) {
          lines.push(segment);
          segment = character;
        } else {
          segment += character;
        }
      }
      if (segment) lines.push(segment);
      current = '';
      continue;
    }
    if (!current) current = word;
    else if (encodedWidth(`${current} ${word}`) <= columns) current += ` ${word}`;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function alignmentValue(alignment) {
  if (alignment === 'center') return 1;
  if (alignment === 'right') return 2;
  return 0;
}

function sizeValue(width, height) {
  return ((Math.min(8, width) - 1) << 4) | (Math.min(8, height) - 1);
}

function pair(label, value, columns) {
  const gap = columns - encodedWidth(label) - encodedWidth(value);
  return gap > 0 ? `${label}${' '.repeat(gap)}${value}` : `${label}: ${value}`;
}

function rule(columns, character = '-') {
  return character.repeat(columns);
}

export function encodeCp1252(text) {
  const bytes = [];
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (codePoint === 0x0a) bytes.push(codePoint);
    else if (codePoint < 0x20 || (codePoint >= 0x7f && codePoint <= 0x9f)) bytes.push(0x3f);
    else if (codePoint <= 0x7e || (codePoint >= 0xa0 && codePoint <= 0xff)) bytes.push(codePoint);
    else bytes.push(CP1252_EXTRA_CHARACTERS.get(character) ?? 0x3f);
  }
  return Buffer.from(bytes);
}

function sanitizeText(value) {
  const withoutControls = String(value)
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return [...withoutControls]
    .map((character) => (isCp1252Character(character) ? character : '?'))
    .join('');
}

function encodedWidth(value) {
  return encodeCp1252(value).length;
}

function isCp1252Character(character) {
  const codePoint = character.codePointAt(0);
  return (
    (codePoint >= 0x20 && codePoint <= 0x7e) ||
    (codePoint >= 0xa0 && codePoint <= 0xff) ||
    CP1252_EXTRA_CHARACTERS.has(character)
  );
}
