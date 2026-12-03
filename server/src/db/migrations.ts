/**
 * Versioned schema migrations. Never edit a migration that has shipped —
 * add a new one with the next version number instead.
 *
 * Conventions
 * - ids: TEXT (crypto.randomUUID)
 * - money: INTEGER minor units (e.g. sen / cents) + ISO 4217 currency code
 * - timestamps: TEXT ISO-8601 UTC; dates: TEXT YYYY-MM-DD
 * - provenance: 'verified' | 'estimated' | 'user' | 'unavailable'
 */
export type Migration = { version: number; name: string; sql: string }

export const migrations: Migration[] = [
  {
    version: 1,
    name: 'initial schema',
    sql: `
CREATE TABLE trips (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  destination_name TEXT NOT NULL,
  country_code     TEXT,
  city_name        TEXT,
  lat              REAL,
  lng              REAL,
  start_date       TEXT NOT NULL,
  end_date         TEXT NOT NULL,
  travellers       INTEGER NOT NULL DEFAULT 1 CHECK (travellers >= 1),
  budget_minor     INTEGER CHECK (budget_minor IS NULL OR budget_minor >= 0),
  currency         TEXT NOT NULL DEFAULT 'MYR',
  notes            TEXT NOT NULL DEFAULT '',
  status           TEXT NOT NULL DEFAULT 'planning' CHECK (status IN ('planning','ongoing','completed')),
  cover_photo_id   TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  CHECK (end_date >= start_date)
);

CREATE TABLE trip_days (
  id        TEXT PRIMARY KEY,
  trip_id   TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  day_index INTEGER NOT NULL CHECK (day_index >= 0),
  date      TEXT NOT NULL,
  notes     TEXT NOT NULL DEFAULT '',
  UNIQUE (trip_id, day_index)
);

-- Normalised places from external providers, kept with their source.
CREATE TABLE places (
  id              TEXT PRIMARY KEY,
  provider        TEXT NOT NULL,
  external_id     TEXT NOT NULL,
  kind            TEXT NOT NULL,
  name            TEXT NOT NULL,
  name_local      TEXT,
  lat             REAL NOT NULL,
  lng             REAL NOT NULL,
  address         TEXT,
  categories      TEXT NOT NULL DEFAULT '[]',
  description     TEXT,
  description_source_url TEXT,
  image_url       TEXT,
  image_attribution TEXT,
  opening_hours   TEXT,
  website         TEXT,
  source_url      TEXT,
  fetched_at      TEXT NOT NULL,
  raw             TEXT,
  UNIQUE (provider, external_id)
);
CREATE INDEX places_geo ON places (lat, lng);

CREATE TABLE activities (
  id                 TEXT PRIMARY KEY,
  trip_day_id        TEXT NOT NULL REFERENCES trip_days(id) ON DELETE CASCADE,
  position           INTEGER NOT NULL,
  start_time         TEXT,
  title              TEXT NOT NULL,
  place_id           TEXT REFERENCES places(id) ON DELETE SET NULL,
  place_name         TEXT,
  address            TEXT,
  description        TEXT NOT NULL DEFAULT '',
  image_url          TEXT,
  image_attribution  TEXT,
  lat                REAL,
  lng                REAL,
  duration_min       INTEGER CHECK (duration_min IS NULL OR duration_min > 0),
  duration_provenance TEXT NOT NULL DEFAULT 'user',
  transport_mode     TEXT CHECK (transport_mode IS NULL OR transport_mode IN ('walk','drive','bike','transit','taxi','flight','other')),
  cost_minor         INTEGER CHECK (cost_minor IS NULL OR cost_minor >= 0),
  cost_currency      TEXT,
  cost_provenance    TEXT NOT NULL DEFAULT 'user',
  notes              TEXT NOT NULL DEFAULT '',
  source_provider    TEXT,
  source_url         TEXT,
  external_id        TEXT,
  fetched_at         TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX activities_day ON activities (trip_day_id, position);

CREATE TABLE favourites (
  id         TEXT PRIMARY KEY,
  place_id   TEXT NOT NULL REFERENCES places(id) ON DELETE CASCADE,
  trip_id    TEXT REFERENCES trips(id) ON DELETE CASCADE,
  note       TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (place_id, trip_id)
);

CREATE TABLE expenses (
  id              TEXT PRIMARY KEY,
  trip_id         TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title           TEXT NOT NULL,
  category        TEXT NOT NULL CHECK (category IN ('flights','accommodation','food','transport','attractions','shopping','other')),
  payer           TEXT NOT NULL DEFAULT '',
  spent_on        TEXT,
  planned_minor   INTEGER CHECK (planned_minor IS NULL OR planned_minor >= 0),
  actual_minor    INTEGER CHECK (actual_minor IS NULL OR actual_minor >= 0),
  currency        TEXT NOT NULL,
  fx_rate         REAL,
  fx_date         TEXT,
  fx_provider     TEXT,
  shared          INTEGER NOT NULL DEFAULT 0 CHECK (shared IN (0,1)),
  notes           TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);
CREATE INDEX expenses_trip ON expenses (trip_id);

CREATE TABLE checklist_items (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  title      TEXT NOT NULL,
  category   TEXT NOT NULL,
  assignee   TEXT NOT NULL DEFAULT '',
  done       INTEGER NOT NULL DEFAULT 0 CHECK (done IN (0,1)),
  position   INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE memories (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT REFERENCES trips(id) ON DELETE SET NULL,
  title      TEXT NOT NULL,
  date       TEXT,
  body       TEXT NOT NULL DEFAULT '',
  rating     INTEGER CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE photos (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT REFERENCES trips(id) ON DELETE SET NULL,
  memory_id  TEXT REFERENCES memories(id) ON DELETE CASCADE,
  file_name  TEXT NOT NULL,
  mime       TEXT NOT NULL,
  bytes      INTEGER NOT NULL,
  width      INTEGER,
  height     INTEGER,
  caption    TEXT NOT NULL DEFAULT '',
  taken_at   TEXT,
  created_at TEXT NOT NULL
);

-- Response cache for third-party providers (keyed without secrets).
CREATE TABLE api_cache (
  cache_key  TEXT PRIMARY KEY,
  provider   TEXT NOT NULL,
  status     INTEGER NOT NULL,
  body       TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX api_cache_expiry ON api_cache (expires_at);

-- Real HTTP calls made to each provider per UTC day, for quota protection.
CREATE TABLE api_usage (
  provider TEXT NOT NULL,
  day      TEXT NOT NULL,
  calls    INTEGER NOT NULL DEFAULT 0,
  errors   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, day)
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`,
  },
  {
    version: 2,
    name: 'landmark profiles',
    sql: `
-- Country/city → iconic landmark mapping with the hero image and how it was chosen.
CREATE TABLE landmark_profiles (
  subject_type      TEXT NOT NULL CHECK (subject_type IN ('country','city')),
  subject_key       TEXT NOT NULL,
  primary_qid       TEXT,
  primary_name_en   TEXT,
  primary_name_zh   TEXT,
  secondary         TEXT NOT NULL DEFAULT '[]',
  image_file        TEXT,
  image_author      TEXT,
  image_licence     TEXT,
  image_licence_url TEXT,
  image_source_url  TEXT,
  image_width       INTEGER,
  image_height      INTEGER,
  status            TEXT NOT NULL CHECK (status IN ('curated','auto','none')),
  method            TEXT NOT NULL,
  note              TEXT NOT NULL DEFAULT '',
  updated_at        TEXT NOT NULL,
  PRIMARY KEY (subject_type, subject_key)
);
`,
  },
  {
    version: 3,
    name: 'planner plans',
    sql: `
-- Itineraries produced by the planner, kept so a day can be regenerated or edited before saving as a trip.
-- input / candidates / plan are JSON; engine names the engine that produced the plan (rule-based today).
CREATE TABLE planner_plans (
  id          TEXT PRIMARY KEY,
  engine      TEXT NOT NULL,
  input       TEXT NOT NULL,
  candidates  TEXT NOT NULL,
  plan        TEXT NOT NULL,
  trip_id     TEXT REFERENCES trips(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX planner_plans_created ON planner_plans (created_at);
`,
  },
  {
    version: 4,
    name: 'assistant conversations',
    sql: `
-- Conversations with the AI trip assistant. state holds the trip brief the assistant has
-- understood so far, the last city suggestions and the current plan id (JSON).
CREATE TABLE assistant_conversations (
  id          TEXT PRIMARY KEY,
  title       TEXT NOT NULL,
  state       TEXT NOT NULL,
  messages    TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
CREATE INDEX assistant_conversations_updated ON assistant_conversations (updated_at);
`,
  },
  {
    version: 5,
    name: 'expense conversion target',
    sql: `
-- Which currency fx_rate converts into (the trip currency at the time). If the trip currency
-- changes later, the app knows these conversions are out of date and offers to redo them.
ALTER TABLE expenses ADD COLUMN fx_target TEXT;
CREATE INDEX checklist_items_trip ON checklist_items (trip_id, position);
CREATE INDEX expenses_trip_date ON expenses (trip_id, spent_on);
`,
  },
  {
    version: 6,
    name: 'planner placeholders are marked as planner-made',
    sql: `
-- Meal and break placeholders the planner wrote used to carry no source, so they showed as
-- "entered by you". Mark them as written by the planner.
UPDATE activities SET source_provider = 'planner'
WHERE source_provider IS NULL
  AND notes IN (
    '附近没有可靠的餐厅数据，请自行选择用餐地点。',
    'No reliable restaurant data nearby — choose a place yourself.',
    '规划器安排的休息时间。',
    'Break scheduled by the planner.'
  );
`,
  },
]
