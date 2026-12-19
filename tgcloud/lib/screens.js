import { PAGE_SIZE } from './config.js'
import { countUserWords, getReminder, listUserWords, getRandomWordForUser } from './queries.js'
import { applyReminderCommand } from './reminders.js'
import { enterAddMode, leaveAddMode } from './state.js'
import { resolvePage } from './utils.js'
import { saveWord } from './words.js'
import { renderStart, renderList, renderRandom, renderAddPrompt, renderAddResult, renderRemind } from './ui.js'

/**
 * Build a screen: fetch whatever data it needs, then render it. This is the
 * single place that connects a screen name to its data and its UI, so the
 * message handler (typed commands like "/list 2") and the callback handler
 * (button taps like "list:2") share exactly the same logic.
 *
 * Supported screens:
 *  - 'start'
 *  - 'list'   (arg = page number)
 *  - 'random'
 *  - 'add'    (arg = the word to save; with no arg it shows the prompt)
 *  - 'remind' (arg = '', 'off' or an interval like '2h'; shows the reminder settings)
 *
 * Showing any screen other than 'add' takes the user out of add mode.
 *
 * @param {string} name     Screen name (a command name or callback screen name).
 * @param {Object} user     The user's database row (from `upsertUser`).
 * @param {number} user.id    Internal user id.
 * @param {number} user.tgId  Telegram user id.
 * @param {string} [arg=''] Optional argument (page number for 'list', word for 'add').
 * @returns {Promise<import('./ui.js').RichContent|null>} The rich message
 *   content to send or edit in, or null if `name` is not a known screen.
 */
export async function buildScreen(name, user, arg = '') {
  if (name !== 'add') await leaveAddMode(user.tgId)

  switch (name) {
    case 'start':
      return renderStart(user)

    case 'list': {
      const total = await countUserWords(user.id)
      const { page, totalPages, offset } = resolvePage(arg, total, PAGE_SIZE)
      const words = await listUserWords(user.id, { limit: PAGE_SIZE, offset })
      return renderList({ words, total, page, totalPages, offset })
    }

    case 'random':
      return renderRandom(await getRandomWordForUser(user.id))

    case 'add': {
      await enterAddMode(user.tgId) // (re)start add mode so several words can be sent in a row
      if (!arg) return renderAddPrompt()
      return renderAddResult(await saveWord(user.id, arg))
    }

    case 'remind': {
      const status = await applyReminderCommand(user.id, arg)
      const reminder = await getReminder(user.id)
      return renderRemind({ reminder, status, wordCount: await countUserWords(user.id) })
    }

    default:
      return null
  }
}
