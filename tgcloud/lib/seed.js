import { db } from 'sdk'
import { inArray, sql } from 'sdk/db'
import { vocabulary, userVocabulary } from '../schema.js'
import { normalizeWord } from './queries.js'

/**
 * Load words and their definitions into the shared `vocabulary` table, and
 * optionally add them all to one user's list. It is idempotent, so running it
 * twice is harmless:
 *  - words that already exist are not duplicated;
 *  - an existing definition is never overwritten, but a missing one is filled in;
 *  - words a user already has are not linked twice.
 *
 * Work is done in chunks of multi-row statements, so a few dozen queries
 * cover hundreds of words.
 *
 * @param {Array<{word: string, definition: string|null}>} entries  Words to seed.
 * @param {number|null} [userId=null]  Internal user id (`users.id`) whose list
 *   should also receive the words, or null to only fill the shared table.
 * @param {number} [chunkSize=50]      How many words to process per statement.
 * @returns {Promise<{words: number, linked: number}>} `words`: how many entries
 *   were processed; `linked`: how many NEW words were added to the user's list.
 */
export async function seedWords(entries, userId = null, chunkSize = 50) {
  let linked = 0

  for (let i = 0; i < entries.length; i += chunkSize) {
    const chunk = entries
      .slice(i, i + chunkSize)
      .map((e) => ({ word: normalizeWord(e.word), definition: e.definition ?? null }))
      .filter((e) => e.word)

    if (chunk.length === 0) continue

    // Insert new words; for existing ones, only fill in a missing definition.
    await db.insert(vocabulary)
      .values(chunk)
      .onConflictDoUpdate({
        target: vocabulary.word,
        set: { definition: sql`coalesce(vocabulary.definition, excluded.definition)` },
      })
      .run()

    if (userId === null) continue

    // Link every word of this chunk to the user (existing links are ignored).
    const rows = await db.select().from(vocabulary).where(inArray(vocabulary.word, chunk.map((e) => e.word)))
    const result = await db.insert(userVocabulary)
      .values(rows.map((r) => ({ userId, vocabularyId: r.id })))
      .onConflictDoNothing()
      .run()
    linked += result.rowsAffected
  }

  return { words: entries.length, linked }
}
