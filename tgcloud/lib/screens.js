import { PAGE_SIZE } from './config.js'
import {
  addWordForUser,
  countUserWords,
  getUserWord,
  getReminder,
  listUserWords,
  getRandomWordForUser,
} from './queries.js'
import { applyReminderCommand } from './reminders.js'
import { buildShareUrls, getBotUsername, getSharedWord, parseSharePayload } from './shares.js'
import { enterAddMode, leaveAddMode } from './state.js'
import { resolvePage } from './utils.js'
import { deleteWord, deleteWordById, saveWord } from './words.js'
import {
  renderStart,
  renderList,
  renderRandom,
  renderAddPrompt,
  renderAddResult,
  renderDeletePrompt,
  renderDeleteConfirm,
  renderDeleteResult,
  renderHelp,
  renderRemind,
  renderSharedWord,
  renderShareAdded,
  renderShareExpired,
} from './ui.js'

/**
 * Attach a native Telegram share link to each word. The bot username is
 * cached, so this only builds URL strings — it writes nothing to the database.
 *
 * @param {import('./queries.js').UserWord[]} words  Words to decorate.
 * @param {string|null} fromName  Sender's first name, for the prepared message.
 * @returns {Promise<Array<import('./queries.js').UserWord & {shareUrl: string|null}>>}
 */
async function withShareUrls(words, fromName) {
  const username = await getBotUsername()
  return words.map((word) => ({
    ...word,
    shareUrl: buildShareUrls(word, username, fromName)?.shareUrl ?? null,
  }))
}

/**
 * Build a screen: fetch whatever data it needs, then render it. This is the
 * single place that connects a screen name to its data and its UI, so the
 * message handler (typed commands like "/list 2") and the callback handler
 * (button taps like "list:2") share exactly the same logic.
 *
 * Supported screens:
 *  - 'start'     (arg = optional "w<id>" shared-word payload; otherwise the menu)
 *  - 'help'
 *  - 'list'      (arg = page number)
 *  - 'random'
 *  - 'add'       (arg = the word to save; with no arg it shows the prompt)
 *  - 'delete'    (arg = a word to delete, or "<id>:<page>" to confirm a button tap)
 *  - 'deleteYes' (arg = "<id>:<page>"; deletes the word after confirmation)
 *  - 'addShared' (arg = a vocabulary id; adds the shared word to the user's list)
 *  - 'remind'    (arg = '', 'off' or an interval like '2h'; shows the reminder settings)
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
    case 'start': {
      // A shared-word deep link arrives as "/start w<id>". Telegram delivers
      // that command even to someone who has never opened the bot before.
      const id = parseSharePayload(arg)
      if (id === null) return renderStart(user)

      const vocabulary = await getSharedWord(id)
      if (!vocabulary) return renderShareExpired()
      const urls = buildShareUrls(vocabulary, await getBotUsername())
      return renderSharedWord({ vocabulary, urls })
    }

    case 'help':
      return renderHelp()

    case 'list': {
      const total = await countUserWords(user.id)
      const { page, totalPages, offset } = resolvePage(arg, total, PAGE_SIZE)
      const words = await withShareUrls(
        await listUserWords(user.id, { limit: PAGE_SIZE, offset }),
        user.firstName
      )
      return renderList({ words, total, page, totalPages, offset })
    }

    case 'random': {
      const word = await getRandomWordForUser(user.id)
      const urls = word ? buildShareUrls(word, await getBotUsername(), user.firstName) : null
      return renderRandom(word, urls?.shareUrl ?? null)
    }

    case 'add': {
      await enterAddMode(user.tgId) // (re)start add mode so several words can be sent in a row
      if (!arg) return renderAddPrompt()
      return renderAddResult(await saveWord(user.id, arg))
    }

    case 'delete': {
      if (!arg) return renderDeletePrompt()

      // Button taps carry "<vocabularyId>:<page>"; typed commands carry a word.
      const [idPart, pagePart] = arg.split(':')
      const id = Number(idPart)
      const page = Math.max(1, Number(pagePart) || 1)
      if (idPart && Number.isInteger(id) && id > 0) {
        const word = await getUserWord(user.id, id)
        if (!word) return renderDeleteResult({ status: 'not_found', page })
        return renderDeleteConfirm({ word, page })
      }
      return renderDeleteResult(await deleteWord(user.id, arg))
    }

    case 'deleteYes': {
      const [idPart, pagePart] = arg.split(':')
      const id = Number(idPart)
      const page = Math.max(1, Number(pagePart) || 1)
      const result = await deleteWordById(user.id, id)
      return renderDeleteResult({ ...result, page })
    }

    case 'addShared': {
      const vocabulary = await getSharedWord(Number(arg))
      if (!vocabulary) return renderShareExpired()

      // The definition already lives in the shared row, so no dictionary call.
      const result = await addWordForUser(user.id, vocabulary.word, vocabulary.definition)
      if (!result) return renderShareExpired()
      return renderShareAdded({
        status: result.alreadyAdded ? 'exists' : 'added',
        vocabulary: result.vocabulary,
      })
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
