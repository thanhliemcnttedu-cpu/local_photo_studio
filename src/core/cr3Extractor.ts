/**
 * Properly finds the end of a JPEG stream starting at `start` (FF D8 FF),
 * skipping APP/metadata segments (including nested EXIF thumbnails inside APP1)
 * and scanning past SOS (FF DA) until the true EOI marker (FF D9).
 */
function findJpegEnd(bytes: Uint8Array, start: number): number {
  const len = bytes.length;
  let pos = start + 2; // skip SOI (FF D8)
  let sawSos = false;

  while (pos < len - 1) {
    if (bytes[pos] !== 0xff) {
      if (!sawSos) return -1;
      pos++;
      continue;
    }

    // Skip fill bytes (FF FF ...)
    while (pos < len && bytes[pos] === 0xff) pos++;
    if (pos >= len) return -1;
    const marker = bytes[pos++];

    if (marker === 0x00) continue; // byte-stuffed FF in entropy data
    if (marker >= 0xd0 && marker <= 0xd7) continue; // RSTn restart markers
    if (marker === 0xd9) {
      // End Of Image
      return sawSos ? pos : -1;
    }
    if (marker === 0x01 || marker === 0xd8) continue;

    if (marker === 0xda) {
      // Start of Scan: skip SOS header length, then scan entropy-coded stream for FF D9
      if (pos + 1 >= len) return -1;
      const segLen = (bytes[pos] << 8) | bytes[pos + 1];
      if (segLen < 2) return -1;
      pos += segLen;
      sawSos = true;

      // Scan entropy data rapidly for FF D9 (ignoring FF 00 and RST0-7)
      while (pos < len - 1) {
        if (bytes[pos] === 0xff) {
          const next = bytes[pos + 1];
          if (next === 0xd9) return pos + 2;
          if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) {
            pos += next === 0xff ? 1 : 2;
            continue;
          }
          // Unexpected marker inside scan — let outer loop handle or bail
          break;
        }
        pos++;
      }
      continue;
    }

    // Variable-length segment (APP0-APP15, DQT, DHT, SOF0-2, DRI, COM, etc.)
    if (pos + 1 >= len) return -1;
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > len) return -1;
    pos += segLen;
  }

  return -1;
}

/**
 * Extracts the largest embedded JPEG preview stream from a Canon .CR3 (ISOBMFF) binary file.
 * Runs 100% offline in the browser using Uint8Array binary scanning (no server uploads).
 * Note: Returns the camera's embedded full/medium JPEG preview, not demosaiced 14-bit sensor RAW.
 */
export async function extractJpegFromCr3(file: File): Promise<Blob | null> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const len = bytes.length;

  let bestStart = -1;
  let bestEnd = -1;
  let bestSize = 0;

  // Prefer Canon PRVW boxes or scan directly for full JPEG SOI streams
  let i = 0;
  while (i < len - 4) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      const m4 = bytes[i + 3];
      if (
        m4 === 0xe0 ||
        m4 === 0xe1 ||
        m4 === 0xe2 ||
        m4 === 0xdb ||
        m4 === 0xc0 ||
        m4 === 0xc2 ||
        m4 === 0xc4 ||
        m4 === 0xee
      ) {
        const end = findJpegEnd(bytes, i);
        if (end > i) {
          const size = end - i;
          if (size > 20 * 1024 && size > bestSize) {
            bestSize = size;
            bestStart = i;
            bestEnd = end;
          }
          i = end;
          continue;
        }
      }
    }
    i++;
  }

  if (bestStart >= 0 && bestEnd > bestStart) {
    const slice = bytes.slice(bestStart, bestEnd);
    return new Blob([slice], { type: 'image/jpeg' });
  }
  return null;
}
