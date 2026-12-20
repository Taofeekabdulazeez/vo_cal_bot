import { tasks } from 'sdk'
import { enqueueReminderChain } from '../lib/reminders.js'
import { getEnabledReminders, rotateReminderChain } from '../lib/queries.js'

/**
 * Maximum chains one run may start. The platform allows at most 10 enqueues
 * per run, so longer jobs continue via a cursor task.
 * @type {number}
 */
const BATCH_SIZE = 10

/**
 * One-time migration: start a task chain for every reminder that was created
 * by the old poll-based implementation. Each reminder's version is rotated so
 * any older chain becomes stale, then one fresh chain is enqueued.
 *
 * Safe to run more than once: a second run rotates versions again and replaces
 * the chains rather than duplicating sends. Run it after deploying the new
 * code and applying the schema change:
 *
 *   npx tgcloud run tasks/bootstrapReminderChains "{}"
 *
 * @param {Object} [input]
 * @param {number} [input.cursor]  Last reminder id already processed.
 * @param {Object} ctx             Task context (used to re-enqueue this task).
 * @returns {Promise<void>}
 */
export default async function (input, ctx) {
  const cursor = input?.cursor ?? 0
  const reminders = await getEnabledReminders({ afterId: cursor, limit: BATCH_SIZE })
  let started = 0
  let lastId = cursor

  for (const reminder of reminders) {
    const rotated = await rotateReminderChain(reminder.id)
    if (!rotated) continue

    await enqueueReminderChain(reminder.userId, rotated.version, rotated.nextDueAt)
    started += 1
    lastId = reminder.id
  }

  console.log(`bootstrapReminderChains: started ${started} chain(s) after id ${cursor}.`)

  if (reminders.length === BATCH_SIZE) {
    await tasks.enqueue(ctx?.task?.name ?? 'bootstrapReminderChains', { cursor: lastId })
  }
}
