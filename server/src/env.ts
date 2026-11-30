import 'dotenv/config'
import { z } from 'zod'

const optionalKey = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined))

const schema = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  DATABASE_PATH: z.string().default('./data/travel-atlas.db'),
  UPLOAD_DIR: z.string().default('./data/uploads'),
  OPENTRIPMAP_API_KEY: optionalKey,
  GEOAPIFY_API_KEY: optionalKey,
  ORS_API_KEY: optionalKey,
  WIKIMEDIA_CONTACT: optionalKey,
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues)
  process.exit(1)
}

export const env = parsed.data
export type Env = typeof env
