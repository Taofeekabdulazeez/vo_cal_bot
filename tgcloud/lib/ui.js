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
 * Escape a value placed inside an HTML attribute (URLs, copied text).
 *
 * @param {string|null|undefined} text  Raw value.
 * @returns {string} The escaped value.
 */
function escapeAttr(text) {
  return escapeHtml(text).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

/**
 * Build a button that opens a URL. Used for Telegram deep links to a shared
 * word; tapping it opens the bot chat with that word's card.
 *
 * @param {string} label        Text on the button.
 * @param {string} url          URL to open.
 * @param {'primary'|'success'|'danger'|'link'} [style]  Optional colour.
 * @returns {string} The `<tg-button>` HTML.
 */
function urlButton(label, url, style) {
  const styleAttr = style ? ` style="${style}"` : ''
  return `<tg-button type="url"${styleAttr} url="${escapeAttr(url)}">${label}</tg-button>`
}

/**
 * Build a button that copies text to the clipboard. Gives users a reliable
 * way to share a link even where a forwarded message loses its buttons.
 *
 * @param {string} label  Text on the button.
 * @param {string} text   Text to copy.
 * @param {'primary'|'success'|'danger'|'link'} [style]  Optional colour.
 * @returns {string} The `<tg-button>` HTML.
 */
function copyButton(label, text, style) {
  const styleAttr = style ? ` style="${style}"` : ''
  return `<tg-button type="copy_text"${styleAttr} text="${escapeAttr(text)}">${label}</tg-button>`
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
    `<p>Welcome${name}! Save words, review them, and get random words on your own schedule.</p>` +
    `<hr/>` +
    `<h3>Commands</h3>` +
    `<ul>` +
    `<li><b>/add</b> - save a word with its definition</li>` +
    `<li><b>/list</b> - browse the words you've saved</li>` +
    `<li><b>/random</b> - get a surprise word from your list</li>` +
    `<li><b>/remind</b> - set or change word reminders</li>` +
    `<li><b>/delete</b> - remove a word from your list</li>` +
    `<li><b>/help</b> - see all commands and tips</li>` +
    `</ul>` +
    `<footer>Tap a button below, or type any command.</footer>` +
    row(button('➕ Add word', 'add', 'primary'), button('📚 My words', 'list:1')) +
    row(button('🎲 Random word', 'random'), button('⏰ Reminders', 'remind')) +
    row(button('🗑 Delete word', 'delete'), button('❓ Help', 'help'))
  )
}

/**
 * Render the help screen: every command, what each one does, and a few notes
 * about how word storage and reminders behave. Buttons perform the same
 * actions as the commands, so the bot stays usable without typing.
 *
 * @returns {RichContent}
 */
export function renderHelp() {
  return rich(
    `<h1>❓ Vocabot help</h1>` +
    `<p>Grow your vocabulary one word at a time. Here is everything you can do.</p>` +
    `<hr/>` +
    `<h3>Commands</h3>` +
    `<ul>` +
    `<li><b>/start</b> - open the main menu</li>` +
    `<li><b>/add</b> - save a word; send several words in a row after starting</li>` +
    `<li><b>/add word</b> - save one word immediately</li>` +
    `<li><b>/list</b> or <b>/list 2</b> - browse your words; tap one for its definition</li>` +
    `<li><b>/random</b> - get a surprise word from your list</li>` +
    `<li><b>/remind</b> - set or change reminders; e.g. <code>/remind 45m</code>, <code>/remind 2h</code>, <code>/remind off</code></li>` +
    `<li><b>/delete word</b> - remove a word from your list</li>` +
    `<li><b>/help</b> - show this message</li>` +
    `</ul>` +
    `<hr/>` +
    `<h3>Good to know</h3>` +
    `<ul>` +
    `<li>Definitions are looked up automatically when you save a word.</li>` +
    `<li>Words are shared between users, but deleting only affects your own list.</li>` +
    `<li>Tap <b>Share</b> on a word to send it to a friend; they can add it to their own list.</li>` +
    `<li>Reminders are per user: changing or turning one off stops the old schedule.</li>` +
    `</ul>` +
    `<footer>Buttons below do the same thing as the commands.</footer>` +
    row(button('➕ Add word', 'add', 'primary'), button('📚 My words', 'list:1')) +
    row(button('🎲 Random', 'random'), button('⏰ Reminders', 'remind')) +
    row(button('🗑 Delete word', 'delete'), button('🏠 Menu', 'start'))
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
 * Render the delete prompt, reached from the menu button or `/delete` with no
 * word. It explains both ways to delete and reassures users that the shared
 * word is not removed for anyone else.
 *
 * @returns {RichContent}
 */
export function renderDeletePrompt() {
  return rich(
    `<h2>🗑 Delete a word</h2>` +
    `<p>Type <code>/delete word</code>, or open <b>My words</b> and tap <b>Delete</b> next to any word.</p>` +
    `<blockquote>This removes the word only from your list. Other users keep it.</blockquote>` +
    row(button('📚 My words', 'list:1', 'primary'), button('🏠 Menu', 'start'))
  )
}

/**
 * Render a confirmation screen before deleting a word from a list button.
 *
 * @param {Object} data
 * @param {import('./queries.js').UserWord} data.word  The word to remove.
 * @param {number} [data.page=1]  List page to return to on cancel.
 * @returns {RichContent}
 */
export function renderDeleteConfirm({ word, page = 1 }) {
  return rich(
    `<h2>🗑 Delete this word?</h2>` +
    `<h1>${escapeHtml(word.word)}</h1>` +
    `<blockquote>${definitionHtml(word.definition)}</blockquote>` +
    `<p>This only removes it from <b>your</b> list.</p>` +
    row(
      button('✅ Yes, delete', `deleteYes:${word.id}:${page}`, 'danger'),
      button('✖ Cancel', `list:${page}`)
    )
  )
}

/**
 * Render the result of a deletion attempt: removed, not in the list, or bad
 * input. Every variant offers a way back to the list.
 *
 * @param {Object} result
 * @param {'deleted'|'not_found'|'invalid'} result.status  Outcome from `deleteWord`.
 * @param {{word: string, definition: string|null}} [result.vocabulary]  The removed word.
 * @param {string} [result.word]  The normalized word typed by the user.
 * @param {number} [result.page=1]  List page to return to.
 * @returns {RichContent}
 */
export function renderDeleteResult({ status, vocabulary, word, page = 1 }) {
  const listButton = button('📚 My words', `list:${page}`)
  const backRow = row(listButton, button('🏠 Menu', 'start'))

  if (status === 'invalid') {
    return rich(
      `<h3>🤔 Nothing to delete</h3>` +
      `<p>Type <code>/delete word</code>, or use the Delete button in <b>My words</b>.</p>` +
      backRow
    )
  }

  if (status === 'not_found') {
    const detail = word
      ? `I couldn't find <b>${escapeHtml(word)}</b> in your list.`
      : 'That word is no longer in your list.'
    return rich(
      `<h3>🤔 Not in your list</h3>` +
      `<p>${detail}</p>` +
      backRow +
      row(button('➕ Add a word', 'add'))
    )
  }

  return rich(
    `<h2>🗑 Deleted</h2>` +
    `<h1>${escapeHtml(vocabulary.word)}</h1>` +
    `<blockquote>${definitionHtml(vocabulary.definition)}</blockquote>` +
    `<p>It is no longer in your list. Other users still keep it.</p>` +
    backRow
  )
}

/**
 * Render one page of the user's vocabulary: each word is a collapsible entry
 * (tap to reveal its definition), with page navigation buttons underneath.
 * Shows an empty-state screen if the user has no words.
 *
 * @param {Object} data
 * @param {Array<{id: number, word: string, definition: string|null, shareUrl: string|null}>} data.words
 *   Words on this page, in display order, each with its native share link.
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
    `<details><summary>${offset + i + 1}. ${escapeHtml(w.word)}</summary>` +
    definitionHtml(w.definition) +
    row(
      w.shareUrl ? urlButton('🔗 Share', w.shareUrl) : disabledButton('🔗 Share'),
      button('🗑 Delete', `delete:${w.id}:${page}`, 'danger')
    ) +
    `</details>`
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
    `<p><mark>${total}</mark> ${total === 1 ? 'word' : 'words'} saved, sorted A-Z - tap a word for its definition and Share / Delete buttons</p>` +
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
 * @param {{word: string, definition: string|null}|null} word  The
 *   picked word, or null if the user's list is empty.
 * @param {string|null} [shareUrl=null]  Native Telegram share link for this word.
 * @returns {RichContent}
 */
export function renderRandom(word, shareUrl = null) {
  if (!word) return renderEmpty('Your list is empty, so there is nothing to pick from yet. Add a word first.')

  return rich(
    `<h2>🎲 Word of the moment</h2>` +
    `<h1>${escapeHtml(word.word)}</h1>` +
    `<blockquote>${definitionHtml(word.definition)}</blockquote>` +
    row(button('🔄 Another', 'random', 'primary'), button('📚 Words', 'list:1')) +
    row(shareUrl ? urlButton('🔗 Share', shareUrl) : disabledButton('🔗 Share'), button('🏠 Menu', 'start'))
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
 * @param {string|null} [shareUrl=null]  Native Telegram share link for this word.
 * @returns {RichContent}
 */
export function renderReminder(word, shareUrl = null) {
  return rich(
    `<h2>⏰ Your word</h2>` +
    `<h1>${escapeHtml(word.word)}</h1>` +
    `<blockquote>${definitionHtml(word.definition)}</blockquote>` +
    row(button('🔄 Another', 'random', 'primary'), button('⏰ Reminders', 'remind')) +
    row(shareUrl ? urlButton('🔗 Share', shareUrl) : disabledButton('🔗 Share'), button('🏠 Menu', 'start'))
  )
}

/**
 * Render the card a recipient sees after opening a shared-word deep link.
 * This is delivered as `/start w<id>`, so it also works for someone who has
 * never talked to the bot before. The copy button lets them pass it on.
 *
 * @param {Object} data
 * @param {import('./queries.js').Vocabulary} data.vocabulary  The shared word.
 * @param {{deepLink: string, shareUrl: string}|null} data.urls  Links for re-sharing.
 * @returns {RichContent}
 */
export function renderSharedWord({ vocabulary, urls }) {
  return rich(
    `<h2>🎁 A word for you</h2>` +
    `<p>A friend shared a word with you.</p>` +
    `<h1>${escapeHtml(vocabulary.word)}</h1>` +
    `<blockquote>${definitionHtml(vocabulary.definition)}</blockquote>` +
    `<p>Add it to your own list to keep learning it.</p>` +
    row(button('➕ Add to my list', `addShared:${vocabulary.id}`, 'primary')) +
    row(urls ? urlButton('📤 Share on', urls.shareUrl, 'primary') : disabledButton('📤 Share on')) +
    row(urls ? copyButton('🔗 Copy link', urls.deepLink) : disabledButton('🔗 Copy link'), button('📚 My words', 'list:1')) +
    row(button('🏠 Menu', 'start'))
  )
}

/**
 * Render the result of adding a shared word to the recipient's list.
 *
 * @param {Object} result
 * @param {'added'|'exists'} result.status  Whether it was new to their list.
 * @param {{word: string, definition: string|null}} result.vocabulary  The word.
 * @returns {RichContent}
 */
export function renderShareAdded({ status, vocabulary }) {
  const heading = status === 'added' ? '✅ Added to your list' : '👌 Already in your list'
  return rich(
    `<h2>${heading}</h2>` +
    `<h1>${escapeHtml(vocabulary.word)}</h1>` +
    `<blockquote>${definitionHtml(vocabulary.definition)}</blockquote>` +
    `<footer>Want more words like this? Set a reminder and get one on a schedule.</footer>` +
    row(button('📚 My words', 'list:1', 'primary'), button('⏰ Reminders', 'remind')) +
    row(button('🏠 Menu', 'start'))
  )
}

/**
 * Render the friendly fallback for a malformed or removed shared-word link.
 *
 * @returns {RichContent}
 */
export function renderShareExpired() {
  return rich(
    `<h3>🔗 This link no longer works</h3>` +
    `<p>Ask your friend to send you a fresh one, or explore your own words instead.</p>` +
    row(button('📚 My words', 'list:1'), button('🏠 Menu', 'start'))
  )
}
