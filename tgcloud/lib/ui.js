import { MAX_REMINDER_MINUTES, MIN_REMINDER_MINUTES, REMINDER_PRESETS } from './config.js'
import { formatInterval } from './utils.js'

/**
 * Everything the user sees lives in this file. Each `render*` function builds
 * one screen as a Telegram RICH MESSAGE and returns it ready to spread into
 * `api.sendRichMessage({ chat_id, ...renderX() })` or, to update a message in
 * place, `api.editMessageText({ chat_id, message_id, ...renderX() })`.
 *
 * Navigation buttons are `<tg-button type="callback_data">` elements inside
 * the HTML itself; their `data` is "<screen>" or "<screen>:<arg>" and is
 * handled by handlers/callback_query.js.
 *
 * No function here talks to the database or to Telegram.
 */

/**
 * The content of a rich message, in the shape the Bot API expects.
 * @typedef {Object} RichContent
 * @property {{html: string}} rich_message  The rich message markup.
 */

/**
 * Escape text so it can be safely embedded in rich message HTML.
 * Needed because words, names and definitions are user-supplied.
 *
 * @param {string|null|undefined} text  Raw text.
 * @returns {string} The text with &, < and > replaced by HTML entities.
 */
function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * Wrap rich message HTML as message content.
 *
 * @param {string} html  The rich message HTML.
 * @returns {RichContent}
 */
function rich(html) {
  return { rich_message: { html } }
}

/**
 * Build a tappable button that sends callback data back to the bot.
 *
 * @param {string} label           Text on the button.
 * @param {string} data            Callback data, 1-64 bytes: "<screen>" or "<screen>:<arg>".
 * @param {'primary'|'success'|'danger'|'link'} [style]  Optional button colour.
 * @returns {string} The `<tg-button>` HTML.
 */
function button(label, data, style) {
  const styleAttr = style ? ` style="${style}"` : ''
  return `<tg-button type="callback_data"${styleAttr} data="${data}">${label}</tg-button>`
}

/**
 * Build a greyed-out, untappable button (e.g. "Prev" on the first page).
 *
 * @param {string} label  Text on the button.
 * @returns {string} The `<tg-button>` HTML.
 */
function disabledButton(label) {
  return `<tg-button type="disabled">${label}</tg-button>`
}

/**
 * Lay buttons out in one centered row.
 *
 * @param {...string} buttons  Button HTML built with `button`/`disabledButton`.
 * @returns {string} The `<tg-button-row>` HTML.
 */
function row(...buttons) {
  return `<tg-button-row align="center">${buttons.join('')}</tg-button-row>`
}

/**
 * Split a list into consecutive groups of at most `size` items.
 *
 * @template T
 * @param {T[]} items  The items to group.
 * @param {number} size  Maximum group size.
 * @returns {T[][]} The groups, in order.
 */
function chunk(items, size) {
  const groups = []
  for (let i = 0; i < items.length; i += size) groups.push(items.slice(i, i + size))
  return groups
}

/**
 * Format a word's definition for display, with a placeholder if it has none.
 *
 * @param {string|null|undefined} definition  The stored definition, if any.
 * @returns {string} Escaped definition HTML, or an italic placeholder.
 */
function definitionHtml(definition) {
  return definition ? escapeHtml(definition) : '<i>No definition found for this word.</i>'
}

/**
 * Render an "empty state" screen with a way to add a word or go back.
 *
 * @param {string} text  Explanation shown under the heading (plain text).
 * @returns {RichContent}
 */
function renderEmpty(text) {
  return rich(
    `<h2>📭 Nothing here yet</h2>` +
    `<p>${text}</p>` +
    row(button('➕ Add a word', 'add', 'primary'), button('🏠 Menu', 'start'))
  )
}

/**
 * Render the /start welcome screen, also used as the "Menu" screen.
 *
 * @param {Object} user                  The user's database row.
 * @param {string|null} user.firstName   Used to greet the user by name.
 * @returns {RichContent}
 */
export function renderStart(user) {
  const name = user.firstName ? `, <b>${escapeHtml(user.firstName)}</b>` : ''
  return rich(
    `<h1>📖 Vocabot</h1>` +
    `<p>Welcome${name}! Grow your vocabulary one word at a time.</p>` +
    `<hr/>` +
    `<ul>` +
    `<li><b>/add</b> - save a new word (definition included)</li>` +
    `<li><b>/list</b> - browse the words you've saved</li>` +
    `<li><b>/random</b> - get a surprise word from your list</li>` +
    `<li><b>/remind</b> - get a random word sent to you on a schedule</li>` +
    `</ul>` +
    `<footer>Tap a button below to get started.</footer>` +
    row(button('➕ Add word', 'add', 'primary')) +
    row(button('📚 My words', 'list:1'), button('🎲 Random word', 'random')) +
    row(button('⏰ Reminders', 'remind'))
  )
}

/**
 * Render the "add a word" prompt, shown when add mode starts.
 *
 * @returns {RichContent}
 */
export function renderAddPrompt() {
  return rich(
    `<h2>➕ Add a word</h2>` +
    `<p>Send me a word and I'll save it to your list, definition included.</p>` +
    `<footer>You can send several words, one after another. You can also type <code>/add word</code>.</footer>` +
    row(button('✖ Cancel', 'start'))
  )
}

/**
 * Render the result of trying to add a word: saved, already in the list, or
 * rejected as not a valid word. Every variant invites the user to send
 * another word (add mode stays on) or to tap Done.
 *
 * @param {Object} result                       Outcome from `saveWord`.
 * @param {'added'|'exists'|'invalid'} result.status
 * @param {{word: string, definition: string|null}} [result.vocabulary]
 *   The word row; present when status is 'added' or 'exists'.
 * @returns {RichContent}
 */
export function renderAddResult({ status, vocabulary }) {
  const doneRow = row(button('✅ Done', 'start', 'success'), button('📚 My words', 'list:1'))

  if (status === 'invalid') {
    return rich(
      `<h3>🤔 That doesn't look like a word</h3>` +
      `<p>Please send a single word or a short phrase, using letters only (hyphens and apostrophes are fine).</p>` +
      doneRow
    )
  }

  const heading = status === 'added' ? '✅ Saved to your list' : '👌 Already in your list'
  return rich(
    `<h2>${heading}</h2>` +
    `<h1>${escapeHtml(vocabulary.word)}</h1>` +
    `<blockquote>${definitionHtml(vocabulary.definition)}</blockquote>` +
    `<p>Send another word, or tap Done.</p>` +
    doneRow
  )
}

/**
 * Render one page of the user's vocabulary: each word is a collapsible entry
 * (tap to reveal its definition), with page navigation buttons underneath.
 * Shows an empty-state screen if the user has no words.
 *
 * @param {Object} data
 * @param {Array<{word: string, definition: string|null}>} data.words  Words on this page, in display order.
 * @param {number} data.total        Total words the user has (all pages).
 * @param {number} data.page         Current page, 1-based.
 * @param {number} data.totalPages   Total number of pages.
 * @param {number} data.offset       How many words come before this page
 *   (used to number the entries continuously across pages).
 * @returns {RichContent}
 */
export function renderList({ words, total, page, totalPages, offset }) {
  if (total === 0) return renderEmpty('Your vocabulary list is empty. Add your first word to get started.')

  const entries = words.map((w, i) =>
    `<details><summary>${offset + i + 1}. ${escapeHtml(w.word)}</summary>${definitionHtml(w.definition)}</details>`
  ).join('')

  const pagination = totalPages > 1
    ? row(
        page > 1 ? button('‹ Prev', `list:${page - 1}`) : disabledButton('‹ Prev'),
        disabledButton(`${page} / ${totalPages}`),
        page < totalPages ? button('Next ›', `list:${page + 1}`) : disabledButton('Next ›')
      )
    : ''

  return rich(
    `<h2>📚 Your vocabulary</h2>` +
    `<p><mark>${total}</mark> ${total === 1 ? 'word' : 'words'} saved - tap a word to see its definition</p>` +
    entries +
    pagination +
    row(button('➕ Add', 'add'), button('🎲 Random', 'random'), button('🏠 Menu', 'start'))
  )
}

/**
 * Render a random word as a big heading with its definition in a quote block,
 * plus buttons to draw another word. Shows an empty-state screen if there is
 * nothing to pick from.
 *
 * @param {{word: string, definition: string|null}|null} word  The picked word,
 *   or null if the user's list is empty.
 * @returns {RichContent}
 */
export function renderRandom(word) {
  if (!word) return renderEmpty('Your list is empty, so there is nothing to pick from yet. Add a word first.')

  return rich(
    `<h2>🎲 Word of the moment</h2>` +
    `<h1>${escapeHtml(word.word)}</h1>` +
    `<blockquote>${definitionHtml(word.definition)}</blockquote>` +
    row(
      button('🔄 Another', 'random', 'primary'),
      button('📚 Words', 'list:1'),
      button('🏠 Menu', 'start')
    )
  )
}

/**
 * Render the generic error screen shown when something unexpected fails.
 *
 * @returns {RichContent}
 */
export function renderError() {
  return rich(
    `<h3>⚠️ Something went wrong</h3>` +
    `<p>Please try again in a moment.</p>`
  )
}

/**
 * Render the reminder settings screen: current status, one-tap interval
 * buttons (the active one highlighted) and a way to turn reminders off. An
 * optional notice at the top tells the user what their last action did.
 *
 * @param {Object} data
 * @param {import('./queries.js').Reminder|null} data.reminder  The user's reminder row, or null if never set up.
 * @param {'none'|'saved'|'off'|'invalid'|'out_of_range'} data.status  Result of the action just applied
 *   (see `applyReminderCommand`); 'none' shows no notice.
 * @param {number} data.wordCount  How many words the user has (a warning is shown when 0).
 * @returns {RichContent}
 */
export function renderRemind({ reminder, status, wordCount }) {
  const notices = {
    saved: '✅ Reminder saved.',
    off: '⏸ Reminders are off.',
    invalid: `🤔 I couldn't read that. Try <code>/remind 45m</code>, <code>/remind 2h</code> or <code>/remind 1d</code>.`,
    out_of_range: `⚠️ Pick an interval between ${formatInterval(MIN_REMINDER_MINUTES)} and ${formatInterval(MAX_REMINDER_MINUTES)}.`,
  }
  const notice = notices[status] ? `<blockquote>${notices[status]}</blockquote>` : ''

  const active = Boolean(reminder?.enabled)
  const summary = active
    ? `<p>I'll send you a random word from your list <b>every ${formatInterval(reminder.intervalMinutes)}</b>.</p>` +
      `<p>Next one: <tg-time unix="${reminder.nextDueAt}" format="wDT">on schedule</tg-time></p>`
    : `<p>Reminders are <b>off</b>. Choose how often you'd like a random word from your list:</p>`

  const emptyWarning = wordCount === 0
    ? `<blockquote>📭 Your list is empty, so there is nothing to send yet. Add some words first.</blockquote>`
    : ''

  const presetRows = chunk(
    REMINDER_PRESETS.map((p) =>
      button(p.label, `remind:${p.arg}`, active && reminder.intervalMinutes === p.minutes ? 'success' : undefined)
    ),
    3
  ).map((buttons) => row(...buttons)).join('')

  return rich(
    `<h2>⏰ Word reminders</h2>` +
    notice +
    summary +
    emptyWarning +
    presetRows +
    (active ? row(button('⏸ Turn off', 'remind:off', 'danger')) : '') +
    `<footer>Want something else? Type /remind 45m, /remind 4h or /remind 2d.</footer>` +
    row(button('➕ Add word', 'add'), button('🏠 Menu', 'start'))
  )
}

/**
 * Render the message the bot sends on a reminder schedule: a random word with
 * its definition, plus quick actions.
 *
 * @param {{word: string, definition: string|null}} word  The word to send.
 * @returns {RichContent}
 */
export function renderReminder(word) {
  return rich(
    `<h2>⏰ Your word</h2>` +
    `<h1>${escapeHtml(word.word)}</h1>` +
    `<blockquote>${definitionHtml(word.definition)}</blockquote>` +
    row(
      button('🔄 Another', 'random', 'primary'),
      button('⏰ Reminders', 'remind'),
      button('🏠 Menu', 'start')
    )
  )
}
