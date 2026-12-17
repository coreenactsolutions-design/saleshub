import { NextFunction, Request, Response } from 'express';
import zlib from 'zlib';

const COMPRESSIBLE_RE =
  /^(?:text\/|application\/(?:json|javascript|ecmascript|xml|xhtml\+xml|x-javascript|vnd\.ms-excel)|image\/svg\+xml)/i;

const MIN_COMPRESS_BYTES = 1024;

function chooseEncoding(req: Request): 'br' | 'gzip' | null {
  const accept = String(req.headers['accept-encoding'] ?? '').toLowerCase();
  if (!accept) return null;
  if (/\bbr\b/.test(accept)) return 'br';
  if (/\bgzip\b/.test(accept)) return 'gzip';
  return null;
}

/**
 * Lightweight zero-dependency Brotli/Gzip response compression middleware
 * for JSON API payloads and streamed static JS/CSS/HTML assets.
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const encoding = chooseEncoding(req);
  if (!encoding) return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  let stream: zlib.BrotliCompress | zlib.Gzip | null = null;
  let decided = false;
  let bypass = false;
  let streamNeedsDrain = false;
  let endCallback: (() => void) | undefined;
  const pendingChunks: Array<{ chunk: Buffer; enc?: BufferEncoding }> = [];
  let pendingBytes = 0;

  const isCompressible = (): boolean => {
    if (res.headersSent) return false;
    if (res.getHeader('Content-Encoding')) return false;
    const status = res.statusCode;
    if (status < 200 || status === 204 || status === 304) return false;
    const ct = String(res.getHeader('Content-Type') ?? '');
    if (!ct || !COMPRESSIBLE_RE.test(ct)) return false;
    const cl = Number(res.getHeader('Content-Length'));
    if (Number.isFinite(cl) && cl > 0 && cl < MIN_COMPRESS_BYTES) return false;
    return true;
  };

  const startCompression = (): boolean => {
    decided = true;
    res.removeHeader('Content-Length');
    res.setHeader('Content-Encoding', encoding);
    const existingVary = String(res.getHeader('Vary') ?? '');
    if (!existingVary) {
      res.setHeader('Vary', 'Accept-Encoding');
    } else if (!/accept-encoding/i.test(existingVary)) {
      res.setHeader('Vary', `${existingVary}, Accept-Encoding`);
    }

    const z =
      encoding === 'br'
        ? zlib.createBrotliCompress({
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            },
          })
        : zlib.createGzip({ level: 6 });

    stream = z;

    z.on('data', (compressed: Buffer) => {
      if (origWrite(compressed) === false) {
        z.pause();
        const sock = res.socket;
        if (sock) {
          sock.once('drain', () => z.resume());
        } else {
          z.resume();
        }
      }
    });

    z.on('drain', () => {
      if (streamNeedsDrain) {
        streamNeedsDrain = false;
        res.emit('drain');
      }
    });

    z.on('end', () => {
      origEnd(endCallback);
    });

    z.on('error', () => {
      origEnd();
    });

    res.once('close', () => {
      if (!res.writableEnded) {
        z.destroy();
      }
    });

    let ok = true;
    for (const item of pendingChunks) {
      ok = z.write(item.chunk);
    }
    pendingChunks.length = 0;
    if (!ok) streamNeedsDrain = true;
    return ok;
  };

  const flushUncompressed = (): boolean => {
    decided = true;
    bypass = true;
    let ok = true;
    for (const item of pendingChunks) {
      ok = origWrite(item.chunk);
    }
    pendingChunks.length = 0;
    return ok;
  };

  (res as any).write = function (chunk: any, enc?: any, cb?: any): boolean {
    if (typeof enc === 'function') {
      cb = enc;
      enc = undefined;
    }
    const buf =
      chunk === undefined || chunk === null
        ? null
        : Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk, enc);

    if (bypass) {
      return origWrite(chunk, enc, cb);
    }
    if (stream) {
      if (buf) {
        const ok = stream.write(buf, cb);
        if (!ok) streamNeedsDrain = true;
        return ok;
      }
      if (typeof cb === 'function') cb();
      return true;
    }

    if (buf) {
      pendingChunks.push({ chunk: buf, enc });
      pendingBytes += buf.length;
    }

    if (!decided && pendingBytes >= MIN_COMPRESS_BYTES) {
      const ok = isCompressible() ? startCompression() : flushUncompressed();
      if (typeof cb === 'function') cb();
      return ok;
    }

    if (typeof cb === 'function') cb();
    return true;
  };

  (res as any).end = function (chunk?: any, enc?: any, cb?: any): Response {
    if (typeof chunk === 'function') {
      cb = chunk;
      chunk = undefined;
      enc = undefined;
    } else if (typeof enc === 'function') {
      cb = enc;
      enc = undefined;
    }

    const buf =
      chunk === undefined || chunk === null
        ? null
        : Buffer.isBuffer(chunk)
          ? chunk
          : Buffer.from(chunk, enc);

    if (bypass) {
      return origEnd(chunk, enc, cb);
    }

    if (stream) {
      if (typeof cb === 'function') endCallback = cb;
      if (buf) stream.write(buf);
      stream.end();
      return res;
    }

    if (buf) {
      pendingChunks.push({ chunk: buf, enc });
      pendingBytes += buf.length;
    }

    if (pendingBytes >= MIN_COMPRESS_BYTES && isCompressible()) {
      if (typeof cb === 'function') endCallback = cb;
      startCompression();
      stream!.end();
      return res;
    }

    flushUncompressed();
    return origEnd(cb);
  };

  next();
}
