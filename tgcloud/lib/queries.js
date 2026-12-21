import { db } from 'sdk'
import { eq, and, sql } from 'sdk/db'
import { users, vocabulary, userVocabulary, reminders } from '../schema.js'

/* ------------------------------------------------------------------ *
 * Shared type definitions (JSDoc only, no runtime cost)
 * ------------------------------------------------------------------ */

/**
 * A row of the `users` table.
 * @typedef {Object} User
 * @property {number} id            Internal user id.
 * @property {number} tgId          Telegram user id.
 * @property {string|null} username Telegram @username, if the user has one.
 * @property {string|null} firstName
 * @property {string|null} lastName
 * @property {Date|null} created    When the user first contacted the bot.
 */

/**
 * A row of the shared `vocabulary` table (one row per distinct word).
 * @typedef {Object} Vocabulary
 * @property {number} id
 * @property {string} word                Normalized (trimmed, lowercase) word.
 * @property {string|null} definition     Shared definition, if any.
 * @property {Date|null} created
 */

/**
 * A word as it appears in a user's list (result of a join query).
 * NOTE: raw SQL results are not type-converted, so `addedAt` is a unix
 * timestamp in SECONDS (number), not a Date.
 * @typedef {Object} UserWord
 * @property {number} id                  Vocabulary id.
 * @property {string} word
 * @property {string|null} definition
 * @property {number} [addedAt]           Unix seconds when the user added it
 *                                        (not returned by random/search queries).
 */

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * Normalize a word before ANY lookup or insert, so "Efficiency" and
 * " efficiency " map to the same shared vocabulary row. Trims, lowercases
 * and collapses repeated whitespace.
 *
 * @param {string|null|undefined} raw  The word exactly as the user typed it.
 * @returns {string} The normalized word, or '' if nothing usable is left.
 */
export function normalizeWord(raw) {
  return String(raw ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/* ------------------------------------------------------------------ *
 * Users
 * ------------------------------------------------------------------ */

/**
 * Find a user by their Telegram id.
 *
 * @param {number} tgId  Telegram user id (e.g. `message.from.id`).
 * @returns {Promise<User|null>} The user row, or null if not found.
 */
export async function getUserByTgId(tgId) {
  return db.select().from(users).where(eq(users.tgId, tgId)).get()
}

/**
 * Create the user on first contact, or refresh their profile fields if they
 * already exist. Safe to call on every incoming message.
 *
 * @param {Object} profile
 * @param {number} profile.tgId               Telegram user id (required).
 * @param {string|null} [profile.username]    Telegram @username.
 * @param {string|null} [profile.firstName]
 * @param {string|null} [profile.lastName]
 * @returns {Promise<User>} The created or updated user row.
 */
export async function upsertUser({ tgId, username = null, firstName = null, lastName = null }) {
  await db.insert(users)
    .values({ tgId, username, firstName, lastName })
    .onConflictDoUpdate({ target: users.tgId, set: { username, firstName, lastName } })
  return getUserByTgId(tgId)
}

/* ------------------------------------------------------------------ *
 * Vocabulary (shared words)
 * ------------------------------------------------------------------ */

/**
 * Find a shared word by its text. The text is normalized first, so the
 * caller can pass raw user input.
 *
 * @param {string} rawWord  The word as typed by the user.
 * @returns {Promise<Vocabulary|null>} The shared word row, or null if the
 *   word doesn't exist (or the input is empty).
 */
export async function getVocabularyByWord(rawWord) {
  const word = normalizeWord(rawWord)
  if (!word) return null
  return db.select().from(vocabulary).where(eq(vocabulary.word, word)).get()
}

/**
 * Find a shared word by its id.
 *
 * @param {number} id  Vocabulary id.
 * @returns {Promise<Vocabulary|null>} The shared word row, or null.
 */
export async function getVocabularyById(id) {
  return db.select().from(vocabulary).where(eq(vocabulary.id, id)).get()
}

/* ------------------------------------------------------------------ *
 * A user's word list (user_vocabulary)
 * ------------------------------------------------------------------ */

/**
 * Add a word to a user's list.
 *  - Reuses the shared word if it already exists, otherwise creates it.
 *  - Links it to the user (a duplicate link is impossible).
 *  - A definition is only stored if the shared word has none yet, so one
 *    user can never overwrite what another user already sees.
 *
 * @param {number} userId             Internal user id (`users.id`, NOT the Telegram id).
 * @param {string} rawWord            The word as typed by the user (normalized internally).
 * @param {string|null} [definition]  Optional definition to store if the word has none.
 * @returns {Promise<{vocabulary: Vocabulary, alreadyAdded: boolean}|null>}
 *   `alreadyAdded` is true if the user already had this word.
 *   Returns null if `rawWord` is empty after normalization.
 */
export async function addWordForUser(userId, rawWord, definition = null) {
  const word = normalizeWord(rawWord)
  if (!word) return null

  // 1. Insert the shared word if it's new (unique constraint makes this race-safe).
  await db.insert(vocabulary)
    .values({ word, definition })
    .onConflictDoNothing({ target: vocabulary.word })

  // 2. Fetch it (whether just inserted or already there).
  const vocab = await db.select().from(vocabulary).where(eq(vocabulary.word, word)).get()

  // 3. Fill in a missing definition without overwriting an existing one.
  if (definition && !vocab.definition) {
    await db.update(vocabulary).set({ definition }).where(eq(vocabulary.id, vocab.id)).run()
    vocab.definition = definition
  }

  // 4. Link to the user; the composite primary key ignores a repeat.
  const link = await db.insert(userVocabulary)
    .values({ userId, vocabularyId: vocab.id })
    .onConflictDoNothing()

  return { vocabulary: vocab, alreadyAdded: link.rowsAffected === 0 }
}

/**
 * Remove a word from ONE user's list. Only the link is deleted; the shared
 * word stays, so other users keep it.
 *
 * @param {number} userId        Internal user id (`users.id`).
 * @param {number} vocabularyId  Id of the shared word to unlink.
 * @returns {Promise<boolean>} true if the user had the word and it was
 *   removed, false if they didn't have it.
 */
export async function removeWordForUser(userId, vocabularyId) {
  const res = await db.delete(userVocabulary)
    .where(and(eq(userVocabulary.userId, userId), eq(userVocabulary.vocabularyId, vocabularyId)))
    .run()
  return res.rowsAffected > 0
}

/**
 * Same as {@link removeWordForUser}, but takes the word text (e.g. from a
 * "/delete efficiency" command) instead of an id.
 *
 * @param {number} userId   Internal user id (`users.id`).
 * @param {string} rawWord  The word as typed by the user (normalized internally).
 * @returns {Promise<boolean>} true if the user had the word and it was
 *   removed, false if the word doesn't exist or wasn't in their list.
 */
export async function removeWordForUserByText(userId, rawWord) {
  const vocab = await getVocabularyByWord(rawWord)
  if (!vocab) return false
  return removeWordForUser(userId, vocab.id)
}

/**
 * Check whether a user has a given word, by vocabulary id.
 *
 * @param {number} userId        Internal user id (`users.id`).
 * @param {number} vocabularyId  Id of the shared word.
 * @returns {Promise<UserWord|null>} The word (with the date the user added
 *   it), or null if it isn't in their list.
 */
export async function getUserWord(userId, vocabularyId) {
  return db.get(sql`
    SELECT v.id, v.word, v.definition, uv.created_at AS addedAt
    FROM user_vocabulary uv
    JOIN vocabulary v ON v.id = uv.vocabulary_id
    WHERE uv.user_id = ${userId} AND uv.vocabulary_id = ${vocabularyId}
  `)
}

/**
 * Look up one word in a user's list by its text.
 *
 * @param {number} userId   Internal user id (`users.id`).
 * @param {string} rawWord  The word as typed by the user (normalized internally).
 * @returns {Promise<UserWord|null>} The word, or null if it isn't in their
 *   list (or the input is empty).
 */
export async function getUserWordByText(userId, rawWord) {
  const word = normalizeWord(rawWord)
  if (!word) return null
  return db.get(sql`
    SELECT v.id, v.word, v.definition, uv.created_at AS addedAt
    FROM user_vocabulary uv
    JOIN vocabulary v ON v.id = uv.vocabulary_id
    WHERE uv.user_id = ${userId} AND v.word = ${word}
  `)
}

/**
 * Get one page of the user's words, sorted alphabetically A-Z. The id is a
 * stable tie-breaker so pagination never jumps between pages. Pair with
 * {@link countUserWords} to build "page 2 of 5" navigation.
 *
 * @param {number} userId                Internal user id (`users.id`).
 * @param {Object} [options]
 * @param {number} [options.limit=10]    Max words to return (page size).
 * @param {number} [options.offset=0]    How many words to skip (page * limit).
 * @returns {Promise<UserWord[]>} The words on this page (empty array if none).
 */
export async function listUserWords(userId, { limit = 10, offset = 0 } = {}) {
  return db.all(sql`
    SELECT v.id, v.word, v.definition, uv.created_at AS addedAt
    FROM user_vocabulary uv
    JOIN vocabulary v ON v.id = uv.vocabulary_id
    WHERE uv.user_id = ${userId}
    ORDER BY v.word ASC, v.id ASC
    LIMIT ${limit} OFFSET ${offset}
  `)
}

/**
 * Count how many words a user has.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @returns {Promise<number>} Total words in the user's list.
 */
export async function countUserWords(userId) {
  return db.$count(userVocabulary, eq(userVocabulary.userId, userId))
}

/**
 * Pick one random word from the user's own list.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @returns {Promise<UserWord|null>} A random word, or null if the user's
 *   list is empty. (`addedAt` is not included.)
 */
export async function getRandomWordForUser(userId) {
  return db.get(sql`
    SELECT v.id, v.word, v.definition
    FROM user_vocabulary uv
    JOIN vocabulary v ON v.id = uv.vocabulary_id
    WHERE uv.user_id = ${userId}
    ORDER BY random()
    LIMIT 1
  `)
}

/**
 * Find words in the user's list that start with a prefix (simple search).
 *
 * @param {number} userId               Internal user id (`users.id`).
 * @param {string} rawPrefix            The start of the word, as typed (normalized internally).
 * @param {Object} [options]
 * @param {number} [options.limit=10]   Max matches to return.
 * @returns {Promise<UserWord[]>} Matching words in alphabetical order (empty
 *   array if none or if the prefix is empty). `addedAt` is not included.
 */
export async function searchUserWords(userId, rawPrefix, { limit = 10 } = {}) {
  const prefix = normalizeWord(rawPrefix)
  if (!prefix) return []
  return db.all(sql`
    SELECT v.id, v.word, v.definition
    FROM user_vocabulary uv
    JOIN vocabulary v ON v.id = uv.vocabulary_id
    WHERE uv.user_id = ${userId} AND v.word LIKE ${prefix + '%'}
    ORDER BY v.word ASC
    LIMIT ${limit}
  `)
}

/* ------------------------------------------------------------------ *
 * Maintenance
 * ------------------------------------------------------------------ */

/**
 * Delete shared words that NO user links to anymore.
 * Optional housekeeping: orphans cost almost nothing, so this is not called
 * automatically. If you use it, run it from a scheduled task (not inside a
 * user's delete) to avoid racing with someone adding the same word.
 *
 * @returns {Promise<number>} The number of shared words removed.
 */
export async function deleteOrphanWords() {
  const res = await db.run(sql`
    DELETE FROM vocabulary
    WHERE NOT EXISTS (
      SELECT 1 FROM user_vocabulary uv WHERE uv.vocabulary_id = vocabulary.id
    )
  `)
  return res.rowsAffected
}

/* ------------------------------------------------------------------ *
 * Reminders
 * ------------------------------------------------------------------ */

/**
 * A row of the `reminders` table. All times are unix seconds.
 * @typedef {Object} Reminder
 * @property {number} id
 * @property {number} userId
 * @property {number} intervalMinutes  How often a word is sent.
 * @property {boolean} enabled         false if the user switched reminders off.
 * @property {number} version          Incremented on every config change; identifies the active task chain.
 * @property {number} nextDueAt        When the next word is due.
 * @property {number|null} lastSentAt  When a word was last sent.
 */

/**
 * A reminder joined with the Telegram chat id needed to send it. Raw SQL
 * results are not converted, so `enabled` is 0/1 here.
 * @typedef {Object} ReminderWithChat
 * @property {number} id
 * @property {number} userId
 * @property {number} tgId
 * @property {number} intervalMinutes
 * @property {number} enabled       0 or 1.
 * @property {number} version
 * @property {number} nextDueAt     Unix seconds.
 * @property {number|null} lastSentAt
 */

/**
 * An enabled reminder, used when bootstrapping task chains.
 * @typedef {Object} EnabledReminder
 * @property {number} id
 * @property {number} userId
 * @property {number} tgId
 * @property {number} intervalMinutes
 * @property {number} version
 * @property {number} nextDueAt     Unix seconds.
 */

/**
 * Get a user's reminder settings.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @returns {Promise<Reminder|null>} The reminder row, or null if the user
 *   never set one up.
 */
export async function getReminder(userId) {
  return db.select().from(reminders).where(eq(reminders.userId, userId)).get()
}

/**
 * Get a user's reminder together with the chat id to send to.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @returns {Promise<ReminderWithChat|null>} The reminder, or null if none.
 */
export async function getReminderWithChat(userId) {
  return db.get(sql`
    SELECT r.id, r.user_id AS userId, u.tg_id AS tgId,
           r.interval_minutes AS intervalMinutes, r.enabled,
           r.version, r.next_due_at AS nextDueAt, r.last_sent_at AS lastSentAt
    FROM reminders r
    JOIN users u ON u.id = r.user_id
    WHERE r.user_id = ${userId}
  `)
}

/**
 * List a page of enabled reminders, with the chat id needed to send them.
 * Used by the one-time bootstrap task, which must stay within the platform's
 * limit of 10 enqueues per run.
 *
 * @param {Object} [options]
 * @param {number} [options.afterId=0]  Only reminders with a larger id.
 * @param {number} [options.limit=10]   Maximum rows to return.
 * @returns {Promise<EnabledReminder[]>} The enabled reminders (empty array if none).
 */
export async function getEnabledReminders({ afterId = 0, limit = 10 } = {}) {
  return db.all(sql`
    SELECT r.id, r.user_id AS userId, u.tg_id AS tgId,
           r.interval_minutes AS intervalMinutes, r.version,
           r.next_due_at AS nextDueAt
    FROM reminders r
    JOIN users u ON u.id = r.user_id
    WHERE r.enabled = 1 AND r.id > ${afterId}
    ORDER BY r.id ASC
    LIMIT ${limit}
  `)
}

/**
 * Create or replace a user's reminder and switch it on. Every save bumps
 * `version`, which invalidates the previous task chain.
 *
 * @param {number} userId           Internal user id (`users.id`).
 * @param {number} intervalMinutes  How often to send a word, in minutes.
 * @param {number} nextDueAt        When the first word is due (unix seconds).
 * @returns {Promise<Reminder>} The saved reminder row, including its new version.
 */
export async function upsertReminder(userId, intervalMinutes, nextDueAt) {
  await db.run(sql`
    INSERT INTO reminders (user_id, interval_minutes, enabled, version, next_due_at)
    VALUES (${userId}, ${intervalMinutes}, 1, 0, ${nextDueAt})
    ON CONFLICT(user_id) DO UPDATE SET
      interval_minutes = excluded.interval_minutes,
      enabled = 1,
      version = version + 1,
      next_due_at = excluded.next_due_at
  `)
  return getReminder(userId)
}

/**
 * Switch a user's reminder off (the settings are kept). The version bump
 * stops the existing task chain.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @returns {Promise<boolean>} true if the user had a reminder, false otherwise.
 */
export async function disableReminder(userId) {
  const res = await db.run(sql`
    UPDATE reminders SET enabled = 0, version = version + 1
    WHERE user_id = ${userId}
  `)
  return res.rowsAffected > 0
}

/**
 * Invalidate an existing chain without changing its config. Used once when
 * bootstrapping reminders that predate per-user chains.
 *
 * @param {number} id  Reminder id.
 * @returns {Promise<{version: number, nextDueAt: number}|null>} The rotated
 *   version and due time, or null if the reminder no longer exists.
 */
export async function rotateReminderChain(id) {
  const res = await db.run(sql`
    UPDATE reminders SET version = version + 1 WHERE id = ${id}
  `)
  if (!res.rowsAffected) return null
  return db.get(sql`
    SELECT version, next_due_at AS nextDueAt FROM reminders WHERE id = ${id}
  `)
}

/**
 * Claim a due reminder by moving its due time forward BEFORE sending. The
 * update only succeeds if the reminder is still enabled and still has the
 * version and due time the caller saw, so stale or duplicate chains cannot
 * send the same word twice.
 *
 * @param {number} id              Reminder id.
 * @param {number} expectedVersion Chain version the caller saw.
 * @param {number} expectedDueAt   The due time the caller saw (unix seconds).
 * @param {number} nextDueAt       The new due time to store (unix seconds).
 * @param {number} now             The current time, stored as the last-sent time (unix seconds).
 * @returns {Promise<boolean>} true if this caller claimed it, false if
 *   another chain won, the config changed, or it was switched off.
 */
export async function claimReminder(id, expectedVersion, expectedDueAt, nextDueAt, now) {
  const res = await db.run(sql`
    UPDATE reminders
    SET next_due_at = ${nextDueAt}, last_sent_at = ${now}
    WHERE id = ${id}
      AND version = ${expectedVersion}
      AND next_due_at = ${expectedDueAt}
      AND enabled = 1
  `)
  return res.rowsAffected > 0
}

/**
 * Put a claimed reminder back to a previous due time, so the chain retries it
 * (used when Telegram rate-limits a send).
 *
 * @param {number} id     Reminder id.
 * @param {number} dueAt  The due time to restore (unix seconds).
 * @returns {Promise<void>}
 */
export async function releaseReminder(id, dueAt) {
  await db.update(reminders).set({ nextDueAt: dueAt }).where(eq(reminders.id, id)).run()
}
