import { z } from 'zod';
import { HttpError } from './errors.js';

/** Parse `data` with `schema` or throw a 400 with per-field messages. */
export function parse<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const key = issue.path.join('.') || '_';
    fields[key] ??= issue.message;
  }
  throw new HttpError(400, 'validation', 'Some fields are invalid.', { fields });
}

/** Positive integer id from a route parameter. */
export const idParam = z.object({ id: z.coerce.number().int().positive() });

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
export const text = { trimmed };

/** Optional free text: empty strings become `null`. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
