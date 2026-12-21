import { MAX_WORD_LENGTH } from './config.js'
import { getDefinition } from './dictionary.js'
import {
  addWordForUser,
  getVocabularyByWord,
  getUserWord,
  getUserWordByText,
  normalizeWord,
  removeWordForUser,
} from './queries.js'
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
 * The outcome of trying to delete a word.
 * @typedef {Object} DeleteWordResult
 * @property {'deleted'|'not_found'|'invalid'} status
 *   'deleted': the link was removed from the user's list;
 *   'not_found': the word was not in their list;
 *   'invalid': the input or id was unusable (nothing was changed).
 * @property {{id: number, word: string, definition: string|null}} [vocabulary]
 *   The removed word. Present for 'deleted'.
 * @property {string} [word]  The normalized word typed by the user. Present
 *   for 'not_found' from a word-text lookup.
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

/**
 * Remove a row from one user's list after it has been fetched. Only the link
 * is deleted, so other users keep the shared word.
 *
 * @param {number} userId  Internal user id (`users.id`).
 * @param {import('./queries.js').UserWord} row  The user's word row.
 * @returns {Promise<DeleteWordResult>}
 */
async function deleteUserWord(userId, row) {
  const removed = await removeWordForUser(userId, row.id)
  if (!removed) return { status: 'not_found', word: row.word }
  return { status: 'deleted', vocabulary: row }
}

/**
 * Delete a word from a user's list by its text (e.g. `/delete efficiency`).
 * The text is normalized first, so "Efficiency" and " efficiency " match.
 *
 * @param {number} userId   Internal user id (`users.id`).
 * @param {string} rawWord  The word as typed by the user.
 * @returns {Promise<DeleteWordResult>}
 */
export async function deleteWord(userId, rawWord) {
  const word = normalizeWord(rawWord)
  if (!word) return { status: 'invalid' }

  const existing = await getUserWordByText(userId, word)
  if (!existing) return { status: 'not_found', word }
  return deleteUserWord(userId, existing)
}

/**
 * Delete a word from a user's list by its shared vocabulary id, used by the
 * Delete button in `/list`. The row is checked first so another user's word
 * can never be removed by a crafted callback.
 *
 * @param {number} userId        Internal user id (`users.id`).
 * @param {number} vocabularyId  Shared vocabulary id from the button.
 * @returns {Promise<DeleteWordResult>}
 */
export async function deleteWordById(userId, vocabularyId) {
  if (!Number.isInteger(vocabularyId) || vocabularyId <= 0) return { status: 'invalid' }

  const existing = await getUserWord(userId, vocabularyId)
  if (!existing) return { status: 'not_found' }
  return deleteUserWord(userId, existing)
}
