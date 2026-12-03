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
  /**
   * Public transport routes from Transitous (free, community-run). Its terms: non-commercial use only,
   * the app's source code published under an open-source licence (light testing before that is fine),
   * and a contact in every request. Set your e-mail here to agree and turn it on.
   */
  TRANSITOUS_CONTACT: optionalKey,
  /**
   * AI trip assistant (optional — without it the guided planner is used). Any one of:
   * GEMINI_API_KEY (aistudio.google.com, free tier), GROQ_API_KEY (console.groq.com, free plan),
   * or AI_PROVIDER=ollama for a model running on this computer.
   */
  AI_PROVIDER: z.enum(['gemini', 'groq', 'ollama']).optional().catch(undefined),
  AI_MODEL: optionalKey,
  GEMINI_API_KEY: optionalKey,
  GROQ_API_KEY: optionalKey,
  OLLAMA_URL: z.string().url().default('http://localhost:11434'),
})

const parsed = schema.safeParse(process.env)
if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues)
  process.exit(1)
}

export const env = parsed.data
export type Env = typeof env
