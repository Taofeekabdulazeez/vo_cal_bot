import { sendUserReminder } from '../lib/reminders.js'

/**
 * One link in a user's reminder chain. It sends a due word, then enqueues the
 * next link; changing or disabling the reminder in the database stops the old
 * chain via its version. There is no global schedule for this task.
 *
 * @param {Object} input                    `{ userId, version, dueAt }`.
 * @param {number} input.userId             Internal user id (`users.id`).
 * @param {number} input.version            Chain version this task belongs to.
 * @param {number} input.dueAt              Unix seconds this link is responsible for.
 * @param {Object} ctx                      Task context.
 * @param {{run_at: number}} [ctx.task]     When the task started (unix seconds).
 * @returns {Promise<void>}
 */
export default async function (input, ctx) {
  await sendUserReminder(input, ctx)
}
