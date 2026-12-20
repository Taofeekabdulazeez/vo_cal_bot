import { db } from 'sdk'
import { sql } from 'sdk/db'
import { enqueueReminderChain } from '../lib/reminders.js'
import { getReminder, getUserByTgId, releaseReminder } from '../lib/queries.js'
import { nowSeconds } from '../lib/utils.js'

/**
 * Temporary diagnostic task for reminders. It prints every reminder with its
 * schedule and how many words its user has, and can force one to be due now.
 * Delete it when reminders are confirmed working.
 *
 *   npx tgcloud run tasks/debugReminders "{}"
 *   npx tgcloud run tasks/debugReminders "{ tgId: 123456789, makeDue: true }"
 *
 * @param {Object} [input]
 * @param {number} [input.tgId]       Telegram user id to act on.
 * @param {boolean} [input.makeDue]   With `tgId`: set that user's reminder due right now
 *   and queue its chain immediately.
 * @returns {Promise<void>}
 */
export default async function (input) {
  const now = nowSeconds()

  if (input?.makeDue && input?.tgId) {
    const user = await getUserByTgId(input.tgId)
    const reminder = user ? await getReminder(user.id) : null
    if (!reminder) console.warn(`No reminder found for Telegram id ${input.tgId}. Set one with /remind first.`)
    else {
      await releaseReminder(reminder.id, now - 1)
      await enqueueReminderChain(user.id, reminder.version, now - 1, { now })
      console.log(`Reminder ${reminder.id} is now due and its chain was queued.`)
    }
  }

  const rows = await db.all(sql`
    SELECT r.id, u.tg_id AS tgId, r.interval_minutes AS intervalMinutes, r.enabled,
           r.next_due_at AS nextDueAt, r.last_sent_at AS lastSentAt,
           (SELECT count(*) FROM user_vocabulary uv WHERE uv.user_id = r.user_id) AS words
    FROM reminders r
    JOIN users u ON u.id = r.user_id
  `)

  console.log(`Now: ${now} (${new Date(now * 1000).toISOString()}). ${rows.length} reminder(s).`)
  for (const r of rows) {
    const inSeconds = r.nextDueAt - now
    console.log(
      `reminder ${r.id} | tg ${r.tgId} | every ${r.intervalMinutes} min | ${r.enabled ? 'ON' : 'OFF'} | ` +
      `${r.words} word(s) | next due ${new Date(r.nextDueAt * 1000).toISOString()} ` +
      `(${inSeconds <= 0 ? `${-inSeconds}s overdue` : `in ${inSeconds}s`}) | last sent ${r.lastSentAt ?? 'never'}`
    )
  }
}
