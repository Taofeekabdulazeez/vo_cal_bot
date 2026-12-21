import { api, BotApiError, tasks } from 'sdk'
import { MAX_REMINDER_MINUTES, MIN_REMINDER_MINUTES, MAX_TASK_DELAY_SECONDS } from './config.js'
import {
  claimReminder,
  disableReminder,
  getRandomWordForUser,
  getReminder,
  getReminderWithChat,
  releaseReminder,
  upsertReminder,
} from './queries.js'
import { buildShareUrls, getBotUsername } from './shares.js'
import { renderReminder } from './ui.js'
import { computeNextDue, nowSeconds, parseInterval } from './utils.js'

/**
 * Name of the task that owns one user's reminder chain.
 * @type {string}
 */
const REMINDER_TASK = 'sendUserReminder'

/**
 * Queue the next link in a user's reminder chain. Long waits are split into
 * at-most-24-hour wake-ups because that is the platform's enqueue limit.
 *
 * @param {number} userId     Internal user id (`users.id`).
 * @param {number} version    Chain version from the reminder row.
 * @param {number} dueAt      Unix seconds when this link should actually send.
 * @param {Object} [options]
 * @param {number} [options.now]     Current time in unix seconds (defaults to real time).
 * @param {number} [options.delay]   Override the computed delay, e.g. for a 429 retry.
 * @returns {Promise<void>}
 */
export async function enqueueReminderChain(userId, version, dueAt, options = {}) {
  const now = options.now ?? nowSeconds()
  const delay = options.delay ?? Math.max(0, Math.min(dueAt - now, MAX_TASK_DELAY_SECONDS))

  await tasks.enqueue(REMINDER_TASK, { userId, version, dueAt }, { delay })
}

/**
 * What happened when a /remind command or button was applied.
 * @typedef {'none'|'saved'|'off'|'invalid'|'out_of_range'} ReminderStatus
 *   'none': nothing to change (just viewing the settings);
 *   'saved': a new interval was saved and reminders are on;
 *   'off': reminders were switched off;
 *   'invalid': the text wasn't an understandable interval;
 *   'out_of_range': the interval is shorter or longer than allowed.
 */

/**
 * Apply what the user asked for on the reminder screen: nothing (just show it),
 * "off", or a new interval such as "2h". Saving a new interval bumps the
 * reminder's version and starts a fresh task chain; the first word is due one
 * full interval from now. Switching off bumps the version too, so the old
 * chain stops the next time it wakes up.
 *
 * @param {number} userId        Internal user id (`users.id`).
 * @param {string} arg           The text after /remind, or the button data after "remind:".
 * @param {number} [now]         Current time in unix seconds (defaults to the real time).
 * @returns {Promise<ReminderStatus>} What happened.
 */
export async function applyReminderCommand(userId, arg, now = nowSeconds()) {
  const text = arg.trim().toLowerCase()
  if (!text) return 'none'

  if (['off', 'stop', 'pause', 'disable'].includes(text)) {
    await disableReminder(userId)
    return 'off'
  }

  const minutes = parseInterval(text)
  if (minutes === null) return 'invalid'
  if (minutes < MIN_REMINDER_MINUTES || minutes > MAX_REMINDER_MINUTES) return 'out_of_range'

  const nextDueAt = now + minutes * 60
  const reminder = await upsertReminder(userId, minutes, nextDueAt)
  await enqueueReminderChain(userId, reminder.version, nextDueAt, { now })
  return 'saved'
}

/**
 * Run one link of a user's reminder chain. The task is the scheduler: it
 * re-enqueues itself for the next due time. The database row remains the
 * source of truth, and `version` makes old chains stop after a config change.
 *
 * Behavior:
 *  - stale chain (wrong version/due time or reminder disabled): stop quietly;
 *  - not due yet (a long-interval wake-up): enqueue the remaining wait;
 *  - due: claim it atomically, send one random word, then enqueue the next link;
 *  - no words: skip the send but keep the chain going;
 *  - 403: switch reminders off and stop the chain;
 *  - 429: restore the due time and enqueue a retry after Telegram's delay;
 *  - other send errors: log and keep the chain going.
 *
 * @param {Object} input                    Task input.
 * @param {number} input.userId             Internal user id (`users.id`).
 * @param {number} input.version            Chain version this task belongs to.
 * @param {number} input.dueAt              Unix seconds this link is responsible for.
 * @param {Object} [ctx]                    Task context.
 * @param {{run_at: number}} [ctx.task]     When the task started (unix seconds).
 * @returns {Promise<void>}
 */
export async function sendUserReminder(input, ctx) {
  const userId = input?.userId
  const version = input?.version
  const dueAt = input?.dueAt
  if (![userId, version, dueAt].every(Number.isInteger)) return

  const now = ctx?.task?.run_at ?? nowSeconds()
  const reminder = await getReminderWithChat(userId)

  if (!reminder?.enabled || reminder.version !== version || reminder.nextDueAt !== dueAt) return

  // A long interval is split into wake-ups. This is only a checkpoint, not a send.
  if (now < dueAt) {
    await enqueueReminderChain(userId, version, dueAt, { now })
    return
  }

  const nextDueAt = computeNextDue(dueAt, now, reminder.intervalMinutes * 60)
  if (!(await claimReminder(reminder.id, version, dueAt, nextDueAt, now))) {
    console.log(`reminder ${reminder.id}: stale or already claimed by another chain, skipped`)
    return
  }

  let retryAfter = null

  try {
    const word = await getRandomWordForUser(userId)
    if (!word) {
      console.log(`reminder ${reminder.id}: user ${userId} has no words, nothing to send`)
    } else {
      const urls = buildShareUrls(word, await getBotUsername(), null)
      await api.sendRichMessage({ chat_id: reminder.tgId, ...renderReminder(word, urls?.shareUrl ?? null) })
      console.log(`reminder ${reminder.id}: sent "${word.word}" to chat ${reminder.tgId}, next due ${nextDueAt}`)
    }
  } catch (err) {
    if (err instanceof BotApiError && err.code === 403) {
      await disableReminder(userId) // bumps version, so this chain stops
      console.log(`reminder ${reminder.id}: user ${userId} blocked the bot, reminders disabled`)
      return
    }

    if (err instanceof BotApiError && err.code === 429) {
      await releaseReminder(reminder.id, dueAt)
      retryAfter = err.parameters?.retry_after ?? 5
    } else {
      console.error('reminder send failed', { reminderId: reminder.id, err })
    }
  }

  // There are no retries for a task that throws, so keep the chain alive even
  // when one send failed. A lost enqueue is the one unrecoverable case.
  try {
    if (retryAfter !== null) {
      await enqueueReminderChain(userId, version, dueAt, {
        delay: Math.min(retryAfter, MAX_TASK_DELAY_SECONDS),
      })
    } else await enqueueReminderChain(userId, version, nextDueAt, { now: nowSeconds() })
  } catch (err) {
    console.error('could not continue reminder chain', { reminderId: reminder.id, err })
  }
}
