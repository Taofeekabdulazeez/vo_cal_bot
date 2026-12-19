/**
 * Parse a bot command out of a message text, e.g. "/list 2" or
 * "/list@Vocabot 2".
 *
 * @param {string} text  The message text.
 * @returns {{name: string, arg: string}|null} The lowercase command name
 *   (without "/" and without any "@botname") and the rest of the text
 *   (trimmed, '' if none), or null if the text is not a command.
 */
export function parseCommand(text) {
  const match = text.trim().match(/^\/([A-Za-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/)
  if (!match) return null
  return { name: match[1].toLowerCase(), arg: (match[2] ?? '').trim() }
}

/**
 * Parse the callback data of a button tap, which has the form "<screen>" or
 * "<screen>:<arg>" (e.g. "random", "list:2").
 *
 * @param {string|undefined} data  The `data` field of a Telegram CallbackQuery.
 * @returns {{name: string, arg: string}|null} The screen name and its
 *   argument ('' if none), or null if `data` is missing or empty.
 */
export function parseCallback(data) {
  if (typeof data !== 'string' || !data) return null
  const i = data.indexOf(':')
  return i === -1
    ? { name: data, arg: '' }
    : { name: data.slice(0, i), arg: data.slice(i + 1) }
}

/**
 * Work out which page of a list to show, clamped to a valid range.
 *
 * @param {string} arg       Text typed after the command; an optional 1-based
 *   page number. Anything invalid falls back to page 1.
 * @param {number} total     Total number of items in the list.
 * @param {number} pageSize  Items per page.
 * @returns {{page: number, totalPages: number, offset: number}} The page to
 *   show (1-based), the total number of pages (at least 1, even for an empty
 *   list) and how many items to skip to reach that page.
 */
export function resolvePage(arg, total, pageSize) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const requested = parseInt(arg, 10)
  const page = Math.min(Math.max(Number.isNaN(requested) ? 1 : requested, 1), totalPages)
  return { page, totalPages, offset: (page - 1) * pageSize }
}

/**
 * Convert the Telegram `from` object of a message into the profile shape
 * expected by `upsertUser`.
 *
 * @param {Object} from                 The Telegram User (`message.from`).
 * @param {number} from.id              Telegram user id.
 * @param {string} [from.username]
 * @param {string} [from.first_name]
 * @param {string} [from.last_name]
 * @returns {{tgId: number, username: string|null, firstName: string|null, lastName: string|null}}
 */
export function toUserProfile(from) {
  return {
    tgId: from.id,
    username: from.username ?? null,
    firstName: from.first_name ?? null,
    lastName: from.last_name ?? null,
  }
}

/**
 * Check that an (already normalized) word is acceptable to save: not empty,
 * not too long, starting with a letter and containing only letters (any
 * language), accents, spaces, hyphens and apostrophes.
 *
 * @param {string} word       The normalized word (see `normalizeWord`).
 * @param {number} maxLength  Longest allowed length in characters.
 * @returns {boolean} true if the word can be saved.
 */
export function isValidWord(word, maxLength) {
  return word.length > 0 && word.length <= maxLength && /^\p{L}[\p{L}\p{M}'’ -]*$/u.test(word)
}

/**
 * The current time as unix SECONDS (what the Bot API and the task system use;
 * `Date.now()` alone is milliseconds).
 *
 * @returns {number} Whole seconds since 1970-01-01 UTC.
 */
export function nowSeconds() {
  return Math.floor(Date.now() / 1000)
}

/**
 * Parse a human-friendly interval into minutes. Accepts forms like "30m",
 * "45 min", "2h", "3 hours", "1d", "2 days", "every 2 hours", "hourly" and
 * "daily".
 *
 * @param {string} text  What the user typed or the button sent.
 * @returns {number|null} The interval in minutes, or null if it can't be
 *   understood. No range check is done here.
 */
export function parseInterval(text) {
  const clean = String(text ?? '').trim().toLowerCase().replace(/^every\s+/, '')
  if (clean === 'hourly') return 60
  if (clean === 'daily') return 1440

  const match = clean.match(/^(\d+)\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/)
  if (!match) return null

  const unit = match[2][0]
  return parseInt(match[1], 10) * (unit === 'm' ? 1 : unit === 'h' ? 60 : 1440)
}

/**
 * Describe an interval in words, ready to follow "every": 30 -> "30 minutes",
 * 60 -> "hour", 90 -> "1 hour 30 minutes", 1440 -> "day", 180 -> "3 hours".
 *
 * @param {number} minutes  The interval in minutes.
 * @returns {string} The description.
 */
export function formatInterval(minutes) {
  const parts = [
    [Math.floor(minutes / 1440), 'day'],
    [Math.floor((minutes % 1440) / 60), 'hour'],
    [minutes % 60, 'minute'],
  ].filter(([n]) => n > 0)

  if (parts.length === 1 && parts[0][0] === 1) return parts[0][1]
  return parts.map(([n, unit]) => `${n} ${unit}${n === 1 ? '' : 's'}`).join(' ')
}

/**
 * Work out when a reminder is next due. The new time is one interval after the
 * previous due time (so reminders don't drift later and later), and if that is
 * already in the past, e.g. because some ticks were missed, whole intervals
 * are skipped so the user gets one word, not a burst of catch-up messages.
 *
 * @param {number} dueAt            When the reminder that was just handled was due (unix seconds).
 * @param {number} now              The current time (unix seconds).
 * @param {number} intervalSeconds  The reminder interval in seconds.
 * @returns {number} The next due time (unix seconds), always later than `now`.
 */
export function computeNextDue(dueAt, now, intervalSeconds) {
  let next = dueAt + intervalSeconds
  if (next <= now) next += Math.ceil((now - next + 1) / intervalSeconds) * intervalSeconds
  return next
}
