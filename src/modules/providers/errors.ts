import { ProviderError } from './types';

/** The login worked, but it gave no account that can be connected. */
export class NoAccountsError extends ProviderError {
  constructor(message: string, options?: { status?: number; cause?: unknown }) {
    super('permanent', message, options);
  }
}
