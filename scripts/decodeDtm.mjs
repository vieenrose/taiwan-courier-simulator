import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const EXPECTED_WIDTH = 3000;
const EXPECTED_HEIGHT = 6000;
const EXPECTED_CHANNELS = 1;
const EXPECTED_DEPTH = 'ushort';
const EXPECTED_PIXEL_COUNT = 18_000_000;
const EXPECTED_RAW_BYTES = 36_000_000;
const EXPECTED_U16_MIN = 800;
const EXPECTED_U16_MAX = 36591;
const SEA_U16 = 800;

async function resolveSharp(sharpImpl) {
  if (sharpImpl !== undefined && sharpImpl !== null) {
    const fn = typeof sharpImpl === 'function' ? sharpImpl : sharpImpl.default;
    if (typeof fn !== 'function') {
      throw new Error('Provided sharpImpl is not a callable sharp factory');
    }
    return fn;
  }

  let mod;
  const sharpPath = process.env.SHARP_PATH;
  if (sharpPath && sharpPath.trim().length > 0) {
    const trimmed = sharpPath.trim();
    const specUrl = trimmed.startsWith('file://')
      ? trimmed
      : pathToFileURL(trimmed).href;
    try {
      mod = await import(specUrl);
    } catch (err) {
      if (err && err.code === 'ERR_UNSUPPORTED_DIR_IMPORT') {
        const req = createRequire(import.meta.url);
        const resolvedEntry = req.resolve(
          trimmed.startsWith('file://') ? fileURLToPath(trimmed) : resolve(trimmed)
        );
        mod = await import(pathToFileURL(resolvedEntry).href);
      } else {
        throw err;
      }
    }
  } else {
    mod = await import('sharp');
  }

  const sharpFn = mod?.default ?? mod;
  if (typeof sharpFn !== 'function') {
    throw new Error('Resolved sharp module did not export a callable function');
  }
  return sharpFn;
}

/**
 * Loads and validates the Gate 1a 16-bit grayscale MOI 20 m DTM PNG into a `Uint16Array`
 * using `sharp` (`grey16` / `ushort`), preserving full 16-bit precision without writing
 * or modifying any files on disk.
 *
 * @param {string} path - Filesystem path to the 16-bit grayscale DTM PNG.
 * @param {Function} [sharpImpl] - Optional injected `sharp` implementation.
 */
export async function loadDtmU16(path, sharpImpl) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error('DTM PNG path must be a non-empty string');
  }

  const sharp = await resolveSharp(sharpImpl);
  const { data: rawBuffer, info } = await sharp(path)
    .toColourspace('grey16')
    .raw({ depth: 'ushort' })
    .toBuffer({ resolveWithObject: true });

  if (!info || typeof info !== 'object') {
    throw new Error('sharp toBuffer did not return metadata info object');
  }
  if (info.width !== EXPECTED_WIDTH) {
    throw new Error(
      `DTM PNG width assertion failed: expected ${EXPECTED_WIDTH}, got ${info.width}`
    );
  }
  if (info.height !== EXPECTED_HEIGHT) {
    throw new Error(
      `DTM PNG height assertion failed: expected ${EXPECTED_HEIGHT}, got ${info.height}`
    );
  }
  if (info.channels !== EXPECTED_CHANNELS) {
    throw new Error(
      `DTM PNG channels assertion failed: expected ${EXPECTED_CHANNELS}, got ${info.channels}`
    );
  }
  if (info.depth !== EXPECTED_DEPTH) {
    throw new Error(
      `DTM PNG depth assertion failed: expected '${EXPECTED_DEPTH}', got '${info.depth}'`
    );
  }
  if (!rawBuffer || rawBuffer.byteLength !== EXPECTED_RAW_BYTES) {
    throw new Error(
      `DTM PNG raw byteLength assertion failed: expected ${EXPECTED_RAW_BYTES}, got ${rawBuffer?.byteLength}`
    );
  }

  let data;
  if ((rawBuffer.byteOffset & 1) !== 0) {
    const aligned = new ArrayBuffer(rawBuffer.byteLength);
    new Uint8Array(aligned).set(
      new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength)
    );
    data = new Uint16Array(aligned);
  } else {
    data = new Uint16Array(
      rawBuffer.buffer,
      rawBuffer.byteOffset,
      rawBuffer.byteLength / 2
    );
  }

  if (data.length !== EXPECTED_PIXEL_COUNT) {
    throw new Error(
      `DTM Uint16Array length assertion failed: expected ${EXPECTED_PIXEL_COUNT}, got ${data.length}`
    );
  }

  let u16Min = 0xffff;
  let u16Max = 0;
  let seaPixels = 0;
  let landPixels = 0;

  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < u16Min) u16Min = v;
    if (v > u16Max) u16Max = v;
    if (v === SEA_U16) {
      seaPixels++;
    } else if (v > SEA_U16) {
      landPixels++;
    }
  }

  if (u16Min !== EXPECTED_U16_MIN) {
    throw new Error(
      `DTM u16Min assertion failed: expected ${EXPECTED_U16_MIN}, got ${u16Min}`
    );
  }
  if (u16Max !== EXPECTED_U16_MAX) {
    throw new Error(
      `DTM u16Max assertion failed: expected ${EXPECTED_U16_MAX}, got ${u16Max}`
    );
  }

  return {
    data,
    width: info.width,
    height: info.height,
    rawBytes: rawBuffer.byteLength,
    u16Min,
    u16Max,
    seaPixels,
    landPixels,
  };
}

function isCliEntry() {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    return realpathSync(argv1) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return pathToFileURL(resolve(argv1)).href === import.meta.url;
  }
}

async function runCli() {
  const dtmPath = process.argv[2];
  if (!dtmPath) {
    process.stderr.write('Usage: node scripts/decodeDtm.mjs <dtm.png>\n');
    process.exit(1);
  }

  try {
    const stats = await loadDtmU16(dtmPath);
    const output = {
      path: dtmPath,
      width: stats.width,
      height: stats.height,
      rawBytes: stats.rawBytes,
      pixelCount: stats.data.length,
      u16Min: stats.u16Min,
      u16Max: stats.u16Max,
      minHeightM: (stats.u16Min - 1000) / 10,
      maxHeightM: (stats.u16Max - 1000) / 10,
      seaPixels: stats.seaPixels,
      landPixels: stats.landPixels,
    };
    process.stdout.write(`${JSON.stringify(output)}\n`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${message}\n`);
    process.exit(1);
  }
}

if (isCliEntry()) {
  await runCli();
}
