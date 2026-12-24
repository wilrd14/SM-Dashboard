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
// Drizzle appends the bound values (captions, tokens) to the message of a failed query.
const QUERY_PARAMS = /^(Failed query: [\s\S]*?\nparams: )[\s\S]*$/;

function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(QUERY_PARAMS, `$1${REDACTED}`);
  }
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

/**
 * Describes an unexpected error by the name and code (SQLSTATE, `ECONNRESET`…) of its root cause.
 * Never includes the message, which can quote query parameters or a response body.
 */
export function errorReason(error: unknown): string {
  let root = error;
  while (root instanceof Error && root.cause instanceof Error) {
    root = root.cause;
  }
  if (!(root instanceof Error)) {
    return 'Unknown error';
  }
  return 'code' in root ? `${root.name} ${String(root.code)}` : root.name;
}

/** JSON logger that redacts token, password, cookie and authorization values, and query parameters. */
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
