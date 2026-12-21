import { api } from 'sdk'
import { BOT_COMMANDS } from '../lib/commands.js'

/**
 * Register Vocabot's commands with Telegram so they appear in the app's "/"
 * menu. Deploying handlers does not update this menu; run this task once after
 * deploy, and again whenever `BOT_COMMANDS` changes:
 *
 *   npx tgcloud run tasks/setBotCommands "{}"
 *
 * @returns {Promise<void>}
 */
export default async function () {
  await api.setMyCommands({ commands: BOT_COMMANDS })

  const current = await api.getMyCommands({})
  console.log(
    `Registered ${current.length} command(s): ${current.map((c) => `/${c.command}`).join(', ')}`
  )
}
