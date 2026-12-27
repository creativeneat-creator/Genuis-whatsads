import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

interface ExpressLayer {
  prototype: {
    handle_request: (req: unknown, res: unknown, next: (err?: unknown) => void) => unknown;
  };
}

let patched = false;

/**
 * Bridges Express 4 async route handlers to Express error middleware so any
 * rejected promise cleanly reaches next(err) instead of hanging the HTTP request.
 */
export function enableExpressAsyncErrorForwarding(): void {
  if (patched) return;
  patched = true;

  try {
    const Layer = require('express/lib/router/layer') as ExpressLayer;
    if (!Layer?.prototype?.handle_request) return;

    Layer.prototype.handle_request = function handleRequestWithAsync(
      this: { handle: (...args: unknown[]) => unknown },
      req: unknown,
      res: unknown,
      next: (err?: unknown) => void
    ) {
      const fn = this.handle;
      if (typeof fn !== 'function' || fn.length > 3) {
        return next();
      }
      try {
        const result = fn(req, res, next);
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          Promise.resolve(result).catch(next);
        }
        return result;
      } catch (err) {
        return next(err);
      }
    };
  } catch (err) {
    console.warn('[Express Async Patch] Unable to wrap Express Layer:', err instanceof Error ? err.message : err);
  }
}

enableExpressAsyncErrorForwarding();
