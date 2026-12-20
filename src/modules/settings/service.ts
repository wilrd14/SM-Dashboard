import { z } from 'zod';

import { appError } from '@/shared/lib/errors';
import { err, ok, type Result } from '@/shared/lib/result';
import { isValidTimeZone } from '@/shared/lib/dates';

import { updateUserPreferences, type ThemePreference } from './repository';

const preferencesSchema = z
  .object({
    timezone: z.string().optional(),
    theme: z.enum(['light', 'dark', 'system']).optional(),
  })
  .refine((value) => value.timezone !== undefined || value.theme !== undefined, {
    message: 'empty',
  });

export type PreferencesUpdate = {
  timezone?: string;
  theme?: ThemePreference;
};

export async function updatePreferences(
  userId: string,
  input: unknown,
): Promise<Result<{ timezone: string; theme: string }>> {
  const parsed = preferencesSchema.safeParse(input);
  if (!parsed.success) {
    return err(appError('VALIDATION', 'Preferencias inválidas'));
  }
  if (parsed.data.timezone !== undefined && !isValidTimeZone(parsed.data.timezone)) {
    return err(
      appError('VALIDATION', 'Zona horaria inválida', { timezone: 'Zona horaria inválida' }),
    );
  }

  const updated = await updateUserPreferences(userId, parsed.data);
  if (!updated) {
    return err(appError('NOT_FOUND', 'Usuario no encontrado'));
  }
  return ok({ timezone: updated.timezone, theme: updated.theme });
}
