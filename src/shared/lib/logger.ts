export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

export type LogFields = {
  runId?: string;
  userId?: string;
  accountId?: string;
  durationMs?: number;
  [key: string]: unknown;
};

const SENSITIVE_KEY = /token|password|cookie|authorization/i;
const REDACTED = '[REDACTED]';

function redact(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redact(item));
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      output[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(nested);
    }
    return output;
  }
  return value;
}

function write(level: LogLevel, msg: string, fields: LogFields = {}): void {
  const safeFields = redact(fields) as Record<string, unknown>;
  const line = JSON.stringify({ level, msg, ...safeFields });
  process.stdout.write(`${line}\n`);
}

/** JSON logger that redacts token, password, cookie and authorization values. */
export const logger = {
  error(msg: string, fields?: LogFields): void {
    write('error', msg, fields);
  },
  warn(msg: string, fields?: LogFields): void {
    write('warn', msg, fields);
  },
  info(msg: string, fields?: LogFields): void {
    write('info', msg, fields);
  },
  debug(msg: string, fields?: LogFields): void {
    write('debug', msg, fields);
  },
};
