import { MAX_WORD_LENGTH } from './config.js'
import { getDefinition } from './dictionary.js'
import { addWordForUser, getVocabularyByWord, normalizeWord } from './queries.js'
import { isValidWord } from './utils.js'

/**
 * The outcome of trying to save a word.
 * @typedef {Object} SaveWordResult
 * @property {'added'|'exists'|'invalid'} status
 *   'added': the word is now in the user's list;
 *   'exists': the user already had it;
 *   'invalid': the input isn't an acceptable word (nothing was saved).
 * @property {{id: number, word: string, definition: string|null}} [vocabulary]
 *   The shared word row. Present for 'added' and 'exists'.
 */

/**
 * Save a word to a user's list: validate it, fetch its definition from the
 * dictionary API (only if the shared word doesn't have one yet, so a word
 * already added by anyone costs no API call), and link it to the user.
 * Missing definitions never block saving.
 *
 * @param {number} userId   Internal user id (`users.id`, NOT the Telegram id).
 * @param {string} rawWord  The word as typed by the user.
 * @returns {Promise<SaveWordResult>}
 */
export async function saveWord(userId, rawWord) {
  const word = normalizeWord(rawWord)
  if (!isValidWord(word, MAX_WORD_LENGTH)) return { status: 'invalid' }

  const existing = await getVocabularyByWord(word)
  const definition = existing?.definition ? null : await getDefinition(word)

  const { vocabulary, alreadyAdded } = await addWordForUser(userId, word, definition)
  return { status: alreadyAdded ? 'exists' : 'added', vocabulary }
}
