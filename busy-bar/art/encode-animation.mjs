// BUSY Bar's native BICYCLE1 format, defined in the firmware's
// lib/anim_file/anim_file_format.h. Every frame is independent so both
// sections can loop or restart without inheriting pixels from the last frame.
const headerBytes = 34;
const frameHeaderBytes = 5;

function framePayload(rgb) {
  const raw = Buffer.alloc(rgb.length);
  const runs = [];
  for (let i = 0; i < rgb.length; i += 3) {
    raw[i] = rgb[i + 2];
    raw[i + 1] = rgb[i + 1];
    raw[i + 2] = rgb[i];
  }

  // An RLE opcode 1..127 repeats the following BGR triple that many times.
  for (let i = 0; i < raw.length;) {
    let count = 1;
    while (count < 127 && i + count * 3 < raw.length) {
      const next = i + count * 3;
      if (raw[i] !== raw[next] || raw[i + 1] !== raw[next + 1] || raw[i + 2] !== raw[next + 2]) break;
      count++;
    }
    runs.push(count, raw[i], raw[i + 1], raw[i + 2]);
    i += count * 3;
  }
  return runs.length < raw.length
    ? { encoding: 1, bytes: Buffer.from(runs) }
    : { encoding: 0, bytes: raw };
}

export function encodeAnimation(width, height, frames, fps) {
  if (![width, height, fps].every(value => Number.isInteger(value) && value >= 1 && value <= 255)) {
    throw new RangeError('Animation dimensions and frame rate must fit in one byte');
  }
  const frameBytes = width * height * 3;
  if (!frames.length || frameBytes > 65535) throw new RangeError('Invalid animation size');

  const records = [];
  let maxPayload = 0;
  for (const frame of frames) {
    if (frame.length !== frameBytes) throw new RangeError('Unexpected RGB frame size');
    const { bytes, encoding } = framePayload(frame);
    const record = Buffer.alloc(frameHeaderBytes);
    record[0] = 0x10 | encoding; // Full pixel mask; the mask itself occupies no bytes.
    record.writeUInt16LE(bytes.length, 3);
    records.push(record, bytes);
    maxPayload = Math.max(maxPayload, bytes.length);
  }
  const frameChunk = Buffer.concat(records);
  // Firmware requires the first section to be named "default".
  const sections = ['default', 'loop'].map(name => {
    const section = Buffer.alloc(12 + name.length + 1);
    section.writeUInt32LE(frames.length - 1, 4);
    section.write(name, 12, 'ascii');
    return section;
  });
  const sectionBytes = sections.reduce((size, section) => size + section.length, 0);
  for (const section of sections) section.writeUInt32LE(headerBytes + sectionBytes, 8);

  const header = Buffer.alloc(headerBytes);
  header.write('bicycle1', 0, 'ascii');
  header[9] = width;
  header[10] = height;
  header.writeUInt16LE(maxPayload, 14);
  header[16] = fps;
  header.writeUInt32LE(sectionBytes, 18);
  header.writeUInt32LE(frameChunk.length, 22);
  header.writeUInt32LE(sections.length, 26);
  header.writeUInt32LE(frames.length, 30);
  return Buffer.concat([header, ...sections, frameChunk]);
}
