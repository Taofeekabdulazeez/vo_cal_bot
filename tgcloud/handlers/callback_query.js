import { api, BotApiError } from 'sdk'
import { upsertUser } from '../lib/queries.js'
import { buildScreen } from '../lib/screens.js'
import { parseCallback, toUserProfile } from '../lib/utils.js'

/**
 * Handler for button taps (callback queries) in the bot's rich messages. The
 * tapped message is edited in place into the requested screen, so navigating
 * (next page, another random word, back to the menu) never floods the chat.
 *
 * @param {Object} query                   The Telegram CallbackQuery.
 * @param {string} query.id                Query id, needed to acknowledge the tap.
 * @param {Object} query.from              The user who tapped the button.
 * @param {string} [query.data]            Button data: "<screen>" or "<screen>:<arg>".
 * @param {Object} [query.message]         The message the button is attached to.
 * @param {number} query.message.message_id  Id of that message.
 * @param {Object} query.message.chat      Chat the message is in.
 * @returns {Promise<void>}
 */
export default async function (query) {
  // Acknowledge first so the button's loading spinner stops right away.
  await api.answerCallbackQuery({ callback_query_id: query.id }).catch(() => {})

  const action = parseCallback(query.data)
  if (!query.message || !action) return

  try {
    const user = await upsertUser(toUserProfile(query.from))
    const screen = await buildScreen(action.name, user, action.arg)
    if (!screen) return

    await api.editMessageText({
      chat_id: query.message.chat.id,
      message_id: query.message.message_id,
      ...screen,
    })
  } catch (err) {
    // Tapping "Another" can pick the same word again: nothing changed, nothing to do.
    if (err instanceof BotApiError && /not modified/i.test(err.description)) return
    console.error('callback_query handler failed', { data: query.data, err })
  }
}
