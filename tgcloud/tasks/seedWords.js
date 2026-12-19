import { getUserByTgId } from '../lib/queries.js'
import { seedWords } from '../lib/seed.js'
import { SEED_WORDS } from '../lib/seed-data.js'

/**
 * One-time task that loads the words in lib/seed-data.js, with their
 * definitions, into the database. Run it by hand:
 *
 *   npx tgcloud run tasks/seedWords '{ tgId: 1575156816 }'
 *
 * With `tgId`, the words are also added to that Telegram user's list (the
 * user must already exist, i.e. have sent the bot a message such as /start).
 * Without it, only the shared vocabulary table is filled. Safe to run again.
 *
 * @param {Object} input
 * @param {number} [input.tgId]  Telegram user id whose list should receive the words.
 * @returns {Promise<void>}
 */
export default async function (input) {
  const user = input?.tgId ? await getUserByTgId(input.tgId) : null
  if (input?.tgId && !user) {
    console.warn(`No user with Telegram id ${input.tgId}: send the bot /start first, then run this again. Seeding the shared words only.`)
  }

  const { words, linked } = await seedWords(SEED_WORDS, user?.id ?? null)
  console.log(`Seeded ${words} words into the shared vocabulary.`)
  if (user) console.log(`Added ${linked} new words to the list of user ${user.id} (words they already had were skipped).`)
}
