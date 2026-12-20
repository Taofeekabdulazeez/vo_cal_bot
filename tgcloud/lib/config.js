/**
 * How many words /list shows per page.
 * @type {number}
 */
export const PAGE_SIZE = 20

/**
 * Longest word or phrase (in characters) a user may add.
 * @type {number}
 */
export const MAX_WORD_LENGTH = 40

/**
 * How long "add mode" lasts without activity, in seconds. While a user is in
 * add mode, any plain text they send is treated as a word to add.
 * @type {number}
 */
export const ADD_MODE_TTL = 600

/**
 * Shortest reminder interval a user may choose, in minutes. Prevents spamming
 * users and hitting Telegram's rate limits.
 * @type {number}
 */
export const MIN_REMINDER_MINUTES = 15

/**
 * Longest reminder interval a user may choose, in minutes (7 days).
 * @type {number}
 */
export const MAX_REMINDER_MINUTES = 7 * 24 * 60

/**
 * Longest time a task may be scheduled ahead, in seconds. Longer reminder
 * intervals are split into several wake-up tasks.
 * @type {number}
 */
export const MAX_TASK_DELAY_SECONDS = 24 * 60 * 60

/**
 * One-tap reminder intervals shown as buttons. `arg` is what the button sends
 * (and what `/remind <arg>` accepts); `minutes` is the same interval in minutes.
 * @type {Array<{label: string, arg: string, minutes: number}>}
 */
export const REMINDER_PRESETS = [
  { label: '15 min',   arg: '15m', minutes: 15 },
  { label: '30 min',   arg: '30m', minutes: 30 },
  { label: '1 hour',   arg: '1h',  minutes: 60 },
  { label: '2 hours',  arg: '2h',  minutes: 120 },
  { label: '3 hours',  arg: '3h',  minutes: 180 },
  { label: '6 hours',  arg: '6h',  minutes: 360 },
  { label: '12 hours', arg: '12h', minutes: 720 },
  { label: 'Daily',    arg: '1d',  minutes: 1440 },
]
