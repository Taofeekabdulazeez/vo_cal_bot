import { api, cache } from 'sdk'
import { getVocabularyById } from './queries.js'

/**
 * Sharing hands another user a deep link to a word that already lives in the
 * shared `vocabulary` table. Nothing is copied between users.
 *
 * The Share button points at Telegram's own share link, `t.me/share/url`,
 * which opens the native chat picker (the user's contact list). The recipient
 * sends a prepared message containing a `t.me/<bot>?start=w<id>` link; opening
 * that delivers `/start w<id>` to the bot even for a first-time user, who then
 * sees the word and an "Add to my list" button.
 *
 * This project has no Mini App, so the bot link uses `?start=`, not `?startapp=`.
 */

/** @type {string} Cache key for the bot's @username. */
const USERNAME_KEY = 'bot:username'
/** @type {number} How long to cache the bot's @username, in seconds. */
const USERNAME_TTL = 24 * 60 * 60

/**
 * Recognize a shared-word payload in the argument of `/start`, e.g. the
 * `w12` in `/start w12`.
 *
 * @param {string|undefined} arg  The text after `/start`.
 * @returns {number|null} The vocabulary id, or null for a normal `/start`.
 */
export function parseSharePayload(arg) {
  const match = String(arg ?? '').trim().match(/^w([1-9]\d{0,11})$/)
  return match ? Number(match[1]) : null
}

/**
 * Get the bot's @username for building links, caching it because it rarely
 * changes. A bot without a username cannot be deep-linked.
 *
 * @returns {Promise<string|null>} The username, or null if unavailable.
 */
export async function getBotUsername() {
  const cached = await cache.get(USERNAME_KEY)
  if (cached) return cached

  try {
    const me = await api.getMe()
    if (!me?.username) return null
    await cache.set(USERNAME_KEY, me.username, { ttl: USERNAME_TTL })
    return me.username
  } catch (err) {
    console.error('could not look up bot username for share links', err)
    return null
  }
}

/**
 * Build the two links used by sharing: the bot deep link and Telegram's native
 * share link that opens the chat picker with a prepared message.
 *
 * @param {{id: number, word: string}} vocabulary  The word to share.
 * @param {string|null} username  The bot's @username.
 * @param {string|null} [fromName]  Sender's first name, for the prepared text.
 * @returns {{deepLink: string, shareUrl: string}|null} Both links, or null if
 *   the bot has no username.
 */
export function buildShareUrls(vocabulary, username, fromName = null) {
  if (!username) return null

  const deepLink = `https://t.me/${username}?start=w${vocabulary.id}`
  const intro = fromName ? `${fromName} shared` : 'A friend shared'
  const text = `${intro} the word "${vocabulary.word}" with you on Vocabot. Tap to see the meaning and add it to your list.`

  return {
    deepLink,
    shareUrl: `https://t.me/share/url?url=${encodeURIComponent(deepLink)}&text=${encodeURIComponent(text)}`,
  }
}

/**
 * Resolve a shared-word deep link back to its word. Any word id works: the
 * vocabulary table is global, so there is no private data to protect here.
 *
 * @param {number} id  Vocabulary id from the deep link.
 * @returns {Promise<import('./queries.js').Vocabulary|null>} The word, or null
 *   if the id is invalid or the word no longer exists.
 */
export async function getSharedWord(id) {
  if (!Number.isInteger(id) || id <= 0) return null
  return getVocabularyById(id)
}
