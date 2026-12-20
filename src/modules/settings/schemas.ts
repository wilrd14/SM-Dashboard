import { z } from 'zod';

/** Input of the `deleteUser` action (SYSTEM-ARCHITECTURE.md §8.3). */
export const deleteUserSchema = z.object({
  confirmEmail: z.string().trim().min(1),
});

export type DeleteUserInput = z.infer<typeof deleteUserSchema>;
