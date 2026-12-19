import { api, BotApiError } from 'sdk'
import { MAX_REMINDER_MINUTES, MIN_REMINDER_MINUTES, REMINDER_BATCH_SIZE } from './config.js'
import {
  claimReminder,
  disableReminder,
  getDueReminders,
  getRandomWordForUser,
  releaseReminder,
  upsertReminder,
} from './queries.js'
import { renderReminder } from './ui.js'
import { computeNextDue, nowSeconds, parseInterval } from './utils.js'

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
 * "off", or a new interval such as "2h". The first word of a new schedule is
 * due one full interval from now.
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

  await upsertReminder(userId, minutes, now + minutes * 60)
  return 'saved'
}

/**
 * Send a random word to every user whose reminder is due. Meant to run every
 * minute from the `sendReminders` task.
 *
 * For each due reminder it first CLAIMS it (moves its next due time forward),
 * then sends, so overlapping runs can't double-send. Consequently a failed
 * send skips that one reminder instead of retrying it, except for Telegram
 * rate limits, where the reminder is released and the caller is told how long
 * to wait. Users who blocked the bot get their reminders switched off. Users
 * with an empty word list are skipped quietly.
 *
 * @param {number} now  Current time in unix seconds.
 * @returns {Promise<{hasMore: boolean, retryAfter: number|null}>}
 *   `hasMore`: the batch was full, so more reminders may be due right now.
 *   `retryAfter`: seconds to wait before running again because Telegram asked
 *   us to slow down (null if not rate limited).
 */
export async function sendDueReminders(now) {
  const due = await getDueReminders(now, REMINDER_BATCH_SIZE)
  console.log(`sendReminders: ${due.length} reminder(s) due at ${now}`)

  for (const reminder of due) {
    const nextDueAt = computeNextDue(reminder.nextDueAt, now, reminder.intervalMinutes * 60)
    if (!(await claimReminder(reminder.id, reminder.nextDueAt, nextDueAt, now))) {
      console.log(`reminder ${reminder.id}: already claimed by another run, skipped`)
      continue
    }

    const word = await getRandomWordForUser(reminder.userId)
    if (!word) {
      console.log(`reminder ${reminder.id}: user ${reminder.userId} has no words, nothing to send`)
      continue
    }

    try {
      await api.sendRichMessage({ chat_id: reminder.tgId, ...renderReminder(word) })
      console.log(`reminder ${reminder.id}: sent "${word.word}" to chat ${reminder.tgId}, next due ${nextDueAt}`)
    } catch (err) {
      if (err instanceof BotApiError && err.code === 403) {
        await disableReminder(reminder.userId) // the user blocked the bot
      } else if (err instanceof BotApiError && err.code === 429) {
        await releaseReminder(reminder.id, reminder.nextDueAt)
        return { hasMore: false, retryAfter: err.parameters?.retry_after ?? 5 }
      } else {
        console.error('reminder send failed', { reminderId: reminder.id, err })
      }
    }
  }

  return { hasMore: due.length === REMINDER_BATCH_SIZE, retryAfter: null }
}
