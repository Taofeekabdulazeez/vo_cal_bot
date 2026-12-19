import { api } from 'sdk'
import { upsertUser } from '../lib/queries.js'
import { buildScreen } from '../lib/screens.js'
import { isInAddMode } from '../lib/state.js'
import { parseCommand, toUserProfile } from '../lib/utils.js'
import { renderError } from '../lib/ui.js'

/**
 * Handler for incoming Telegram messages. Supports the commands /start,
 * /list [page], /random and /add [word] (see `buildScreen`). While a user is
 * in add mode, any plain text they send is saved as a word. Everything else
 * is ignored. The sender is created or refreshed in the database whenever the
 * message is acted on.
 *
 * @param {Object} message                    The Telegram Message (`update.message`).
 * @param {Object} message.chat               Chat the message was sent in.
 * @param {number} message.chat.id            Chat id to reply to.
 * @param {Object} [message.from]             Sender (absent for some message types).
 * @param {string} [message.text]             Message text (absent for non-text messages).
 * @returns {Promise<void>}
 */
export default async function (message) {
  if (!message?.from || typeof message.text !== 'string') return

  const chatId = message.chat.id
  const command = parseCommand(message.text)

  try {
    if (!command && !(await isInAddMode(message.from.id))) return

    const user = await upsertUser(toUserProfile(message.from))
    const screen = command
      ? await buildScreen(command.name, user, command.arg)
      : await buildScreen('add', user, message.text)

    if (screen) await api.sendRichMessage({ chat_id: chatId, ...screen })
  } catch (err) {
    console.error('message handler failed', { text: message.text, err })
    await api.sendRichMessage({ chat_id: chatId, ...renderError() }).catch(() => {}) // e.g. user blocked the bot
  }
}
