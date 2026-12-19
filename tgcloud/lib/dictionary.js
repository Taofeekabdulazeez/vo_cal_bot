import { fetch } from 'sdk'
import { normalizeWord } from './queries.js'

/**
 * Base URL of the dictionary API (Free Dictionary API, v2).
 * The word is appended to this URL. To switch providers, change this constant
 * and the parsing inside {@link getDefinition}.
 * @type {string}
 */
const DICTIONARY_API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en/'

/**
 * Look up the definition of an English word from the external dictionary API.
 *
 * Designed to be called whenever a word is added, and to be safe to call at
 * any time: it NEVER throws. If the word isn't found, the API is down, the
 * network fails or the response has an unexpected shape, it returns null, so
 * the caller can still save the word (just without a definition).
 *
 * The returned text is the first definition of the first meaning in the
 * response, which is the API's most common sense of the word. It is ready to
 * be stored in the `vocabulary.definition` column.
 *
 * Note: the runtime has no timers, so there is no request timeout here.
 *
 * @param {string} rawWord  The word as typed by the user (normalized internally).
 * @returns {Promise<string|null>} The definition text, or null if none could
 *   be retrieved (empty input, unknown word, HTTP error, network error or
 *   unexpected response).
 */
export async function getDefinition(rawWord) {
  const word = normalizeWord(rawWord)
  if (!word) return null

  try {
    const res = await fetch(DICTIONARY_API_URL + encodeURIComponent(word))

    // Unknown words come back as 404 with a { title, message } body.
    if (!res.ok) {
      if (res.status !== 404) {
        console.warn('dictionary API returned an error', { word, status: res.status })
      }
      return null
    }

    // A successful response is an array of entries, each with `meanings`,
    // each meaning with a list of `definitions`.
    const entries = await res.json()
    if (!Array.isArray(entries)) return null

    for (const entry of entries) {
      for (const meaning of entry?.meanings ?? []) {
        const definition = meaning?.definitions?.[0]?.definition
        if (typeof definition === 'string' && definition.trim()) {
          return definition.trim()
        }
      }
    }
    return null
  } catch (err) {
    // Network failure, invalid JSON, etc. Log it and let the caller carry on.
    console.error('dictionary lookup failed', { word, err })
    return null
  }
}
