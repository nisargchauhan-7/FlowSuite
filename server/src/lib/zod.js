import { z } from 'zod';

// Optional, nullable date that also treats "" as null (HTML date inputs send "").
export const optDate = z.preprocess((v) => (v === '' ? null : v), z.coerce.date().nullable().optional());

export const boolString = z.enum(['true', 'false']).transform((v) => v === 'true');
