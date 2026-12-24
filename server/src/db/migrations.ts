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
  {
    version: 7,
    name: 'accounts, sessions and shared trips',
    sql: `
-- People who can sign in. email is stored lower-case. password_hash is scrypt (see services/auth.ts).
CREATE TABLE users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

-- Signed-in browsers. Only a SHA-256 of the cookie token is stored.
CREATE TABLE sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  user_agent  TEXT
);
CREATE INDEX sessions_user ON sessions (user_id);

-- Who can open a trip: owner (everything), editor (change the plan), viewer (read only).
CREATE TABLE trip_members (
  trip_id   TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  user_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role      TEXT NOT NULL CHECK (role IN ('owner', 'editor', 'viewer')),
  added_at  TEXT NOT NULL,
  PRIMARY KEY (trip_id, user_id)
);
CREATE INDEX trip_members_user ON trip_members (user_id);

-- E-mail invitations to a trip. Only a SHA-256 of the link token is stored.
CREATE TABLE trip_invites (
  id           TEXT PRIMARY KEY,
  trip_id      TEXT NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('editor', 'viewer')),
  token_hash   TEXT NOT NULL UNIQUE,
  invited_by   TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   TEXT NOT NULL,
  expires_at   TEXT NOT NULL,
  accepted_at  TEXT,
  accepted_by  TEXT REFERENCES users(id) ON DELETE SET NULL,
  revoked_at   TEXT
);
CREATE INDEX trip_invites_trip ON trip_invites (trip_id);

CREATE TABLE password_resets (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  used_at     TEXT
);

-- Personal data belongs to one person. Rows made before accounts existed have no owner yet;
-- the first account to sign up takes them over.
ALTER TABLE planner_plans ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE assistant_conversations ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE memories ADD COLUMN user_id TEXT REFERENCES users(id) ON DELETE CASCADE;
CREATE INDEX planner_plans_user ON planner_plans (user_id, created_at);
CREATE INDEX assistant_conversations_user ON assistant_conversations (user_id, updated_at);
CREATE INDEX memories_user ON memories (user_id);
`,
  },
  {
    version: 8,
    name: 'invite links',
    sql: `
-- Trips are shared with a link (no e-mail): the link itself is kept so the owner can copy it again,
-- and the number of people who joined through it is counted.
ALTER TABLE trip_invites ADD COLUMN link_token TEXT;
ALTER TABLE trip_invites ADD COLUMN uses INTEGER NOT NULL DEFAULT 0;
-- E-mail invitations are no longer used.
UPDATE trip_invites SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP) WHERE link_token IS NULL;
`,
  },
  {
    version: 9,
    name: 'trips across borders',
    sql: `
-- A trip can cross borders (Tokyo, then Seoul). country_code stays the first country; the others
-- follow here in visiting order, comma-separated ISO codes ("KR" or "KR,TW").
ALTER TABLE trips ADD COLUMN other_countries TEXT NOT NULL DEFAULT '';
-- Trips made from multi-city plans before this: take the other countries from the plan's cities.
UPDATE trips SET other_countries = COALESCE((
  SELECT group_concat(DISTINCT cc) FROM (
    SELECT p.trip_id AS tid, json_extract(s.value, '$.destination.countryCode') AS cc
    FROM planner_plans p, json_each(p.input, '$.segments') s
    WHERE p.trip_id IS NOT NULL AND json_valid(p.input)
  ) WHERE tid = trips.id AND cc IS NOT NULL AND cc <> COALESCE(trips.country_code, '')
), '');
`,
  },
  {
    version: 10,
    name: 'stays with nights, app-written facts apart from notes',
    sql: `
-- A stay ("住宿：…") covers several nights from the day it is on: check-in that day, check-out
-- nights later. NULL for everything else (and for stays where it was not given).
ALTER TABLE activities ADD COLUMN nights INTEGER;
-- What the app wrote about a place (opening hours, phone, website, travel times), shown read-only;
-- notes are the traveller's own from now on.
ALTER TABLE activities ADD COLUMN info TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 11,
    name: 'app-written text in the other language too',
    sql: `
-- A plan turned into a trip in Chinese also keeps the app's English (and the other way round), so the
-- handbook in the other language is not half Chinese. JSON; emptied when the traveller edits the text.
ALTER TABLE activities ADD COLUMN alt TEXT NOT NULL DEFAULT '';
ALTER TABLE trip_days ADD COLUMN notes_alt TEXT NOT NULL DEFAULT '';
ALTER TABLE trips ADD COLUMN notes_alt TEXT NOT NULL DEFAULT '';
`,
  },
  {
    version: 12,
    name: 'activities parked by a shorter trip remember their day',
    sql: `
-- Shortening a trip parks the removed days' activities on the new last day without a time; they remember
-- the day (index) and time they had, and go back there if the trip gets that day again.
ALTER TABLE activities ADD COLUMN moved_from INTEGER;
ALTER TABLE activities ADD COLUMN moved_time TEXT;
`,
  },
]
