import crypto from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateBase32Secret(bytesLen = 20): string {
  const buf = crypto.randomBytes(bytesLen);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

export function decodeBase32Secret(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpCode(secret: string, timestampMs = Date.now(), stepSec = 30): string {
  const key = decodeBase32Secret(secret);
  const counter = Math.floor(timestampMs / 1000 / stepSec);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(
  secret: string | null | undefined,
  codeInput: string,
  windowSteps = 1,
  timestampMs = Date.now(),
): boolean {
  if (!secret) return false;
  const clean = String(codeInput ?? '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;

  const inputBuf = Buffer.from(clean, 'utf8');
  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const expected = generateTotpCode(secret, timestampMs + offset * 30_000);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === inputBuf.length && crypto.timingSafeEqual(expectedBuf, inputBuf)) {
      return true;
    }
  }
  return false;
}

export function hashBackupCode(code: string): string {
  return crypto.createHash('sha256').update(code.trim().toUpperCase()).digest('hex');
}

export function consumeBackupCode(
  hashes: unknown,
  rawInput: string,
): { matched: boolean; remaining: string[] } {
  const list = Array.isArray(hashes) ? hashes.map((h) => String(h)) : [];
  if (!list.length) return { matched: false, remaining: list };
  const cleaned = String(rawInput ?? '').trim().toUpperCase();
  if (!cleaned) return { matched: false, remaining: list };

  const candidates = new Set<string>([
    hashBackupCode(cleaned),
    ...(cleaned.includes('-')
      ? []
      : cleaned.length === 8
        ? [hashBackupCode(`${cleaned.slice(0, 4)}-${cleaned.slice(4)}`)]
        : []),
  ]);

  const idx = list.findIndex((h) => candidates.has(h));
  if (idx === -1) return { matched: false, remaining: list };
  const remaining = [...list.slice(0, idx), ...list.slice(idx + 1)];
  return { matched: true, remaining };
}
