import { table, integer, text, boolean, index, primaryKey, sql } from 'sdk/db'

/**
 * users
 * One row per Telegram user who talks to the bot.
 * tgId is the Telegram user id (unique); id is our own internal key.
 */
export const users = table('users', {
  id:        integer('id').primaryKey({ autoIncrement: true }),
  tgId:      integer('tg_id').notNull().unique(),
  username:  text('username'),
  firstName: text('first_name'),
  lastName:  text('last_name'),
  created:   integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
})

/**
 * vocabulary
 * Each distinct word is stored ONCE, shared by every user.
 * `word` must be normalized (trim + lowercase) in app code before insert/lookup,
 * so "Efficiency" and "efficiency " resolve to the same row.
 * Only shared, user-independent data belongs here.
 */
export const vocabulary = table('vocabulary', {
  id:         integer('id').primaryKey({ autoIncrement: true }),
  word:       text('word').notNull().unique(),
  definition: text('definition'),
  created:    integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
})

/**
 * user_vocabulary
 * The many-to-many link: "this user has this word in their list".
 * Deleting a word for a user deletes ONLY the row here, never the shared
 * vocabulary row, so other users keep it.
 *
 * NOTE: foreign keys are not supported by the runtime, so userId and
 * vocabularyId are logical links only. Integrity is enforced in app code
 * (insert parents before children, delete links before any parent cleanup).
 */
export const userVocabulary = table('user_vocabulary', {
  userId:       integer('user_id').notNull(),        // -> users.id (logical)
  vocabularyId: integer('vocabulary_id').notNull(),  // -> vocabulary.id (logical)
  created:      integer('created_at', { mode: 'timestamp' }).default(sql`(unixepoch())`),
}, (t) => ({
  // A user can't have the same word twice. Also serves lookups by user.
  pk: primaryKey({ columns: [t.userId, t.vocabularyId] }),
  // Reverse lookup: "who else still uses this word?" (orphan checks)
  vocabIdx: index('idx_user_vocabulary_vocab').on(t.vocabularyId),
}))

/**
 * reminders
 * One row per user who has configured (or switched off) word reminders.
 * Each enabled reminder owns a self-re-enqueueing task chain. This row is
 * the source of truth; `version` invalidates old chains when a user changes
 * or turns off their reminder.
 *
 * All timestamps are unix SECONDS (plain integers, so raw SQL comparisons work).
 * userId is a logical link to users.id (foreign keys are not supported).
 */
export const reminders = table('reminders', {
  id:              integer('id').primaryKey({ autoIncrement: true }),
  userId:          integer('user_id').notNull().unique(),   // one reminder per user
  intervalMinutes: integer('interval_minutes').notNull(),   // how often to send
  enabled:         boolean('enabled').notNull().default(true),
  version:         integer('version').notNull().default(0), // bumped whenever the config changes
  nextDueAt:       integer('next_due_at').notNull(),        // when the next word is due
  lastSentAt:      integer('last_sent_at'),                 // when one was last sent
}, (t) => ({
  // Keeps due-reminder lookups cheap for diagnostics and future maintenance.
  dueIdx: index('idx_reminders_due').on(t.enabled, t.nextDueAt),
}))
