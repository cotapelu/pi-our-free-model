import pino from 'pino';

/**
 * Structured logger for the free lane.
 *
 * Uses pino under the hood: JSON lines to stdout in production, pretty-printed
 * in development (OFM_LOG_LEVEL=debug). All log records carry a `level`,
 * `time`, `msg` and any caller-supplied fields, so log aggregation can filter
 * and correlate without parsing free-form text.
 *
 * @module pi-extension/core/logger.ts
 */

const isDev = process.env.NODE_ENV !== 'production';
const isDebug = process.env.OFM_LOG_LEVEL === 'debug';

export const logger = pino({
  level: isDebug ? 'debug' : isDev ? 'info' : 'warn',
  transport: isDev
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'yyyy-mm-dd HH:MM:ss.l',
          ignore: 'pid,hostname',
        },
      }
    : undefined,
});

/** Child logger bound to a subsystem name, e.g. `logger('eac-lane')`. */
export function loggerFor(subsystem: string) {
  return logger.child({ subsystem });
}
