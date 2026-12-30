import { NextFunction, Request, Response } from 'express';

/**
 * Emits single-line structured JSON request logs without sensitive headers, bodies, or secrets.
 */
export function requestLoggerMiddleware(req: Request, res: Response, next: NextFunction): void {
  const start = process.hrtime.bigint();

  res.on('finish', () => {
    const elapsedNs = process.hrtime.bigint() - start;
    const durationMs = Math.round((Number(elapsedNs) / 1_000_000) * 100) / 100;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    const path = (req.originalUrl || req.url || req.path).split('?')[0];

    const entry = {
      level,
      timestamp: new Date().toISOString(),
      requestId: req.requestId ?? null,
      method: req.method,
      path,
      statusCode: res.statusCode,
      durationMs,
    };

    console.log(JSON.stringify(entry));
  });

  next();
}
