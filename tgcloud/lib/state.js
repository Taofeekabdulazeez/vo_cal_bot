import { kv } from 'sdk'
import { ADD_MODE_TTL } from './config.js'

/**
 * Build the key-value store key that marks a user as being in add mode.
 *
 * @param {number} tgId  Telegram user id.
 * @returns {string} The store key.
 */
function addModeKey(tgId) {
  return `add_mode:${tgId}`
}

/**
 * Put a user in "add mode": for the next few minutes, plain text they send is
 * treated as a word to add. Calling it again restarts the countdown.
 *
 * @param {number} tgId  Telegram user id.
 * @returns {Promise<void>}
 */
export async function enterAddMode(tgId) {
  await kv.set(addModeKey(tgId), 1, { ttl: ADD_MODE_TTL })
}

/**
 * Check whether a user is currently in add mode.
 *
 * @param {number} tgId  Telegram user id.
 * @returns {Promise<boolean>} true if add mode is active (and hasn't expired).
 */
export async function isInAddMode(tgId) {
  return (await kv.get(addModeKey(tgId))) !== null
}

/**
 * Take a user out of add mode. Safe to call when they aren't in it.
 *
 * @param {number} tgId  Telegram user id.
 * @returns {Promise<void>}
 */
export async function leaveAddMode(tgId) {
  await kv.delete(addModeKey(tgId))
}
