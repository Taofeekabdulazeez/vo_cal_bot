import { tasks } from 'sdk'
import { sendDueReminders } from '../lib/reminders.js'
import { nowSeconds } from '../lib/utils.js'

/**
 * Background task that sends due word reminders. It is run every minute by the
 * "send-reminders" schedule in tgcloud.jsonc, and enqueues itself again when
 * there is more to do: immediately if the batch was full, or after a delay if
 * Telegram asked us to slow down.
 *
 * @param {Object} input                    Unused (the schedule passes nothing).
 * @param {Object} ctx                      Task context.
 * @param {{run_at: number}} [ctx.task]     Task info; `run_at` is when it started (unix seconds).
 *   Missing when run by hand with `tgcloud run`, in which case the real time is used.
 * @returns {Promise<void>}
 */
export default async function (input, ctx) {
  const { hasMore, retryAfter } = await sendDueReminders(ctx.task?.run_at ?? nowSeconds())

  if (retryAfter) await tasks.enqueue('sendReminders', {}, { delay: retryAfter })
  else if (hasMore) await tasks.enqueue('sendReminders', {})
}
