/**
 * Commands registered in Telegram's command menu. This is separate from the
 * rich-message help screen: Telegram shows these in the app's "/" menu before
 * any message is sent, so they must be pushed with `setMyCommands`.
 *
 * @type {Array<{command: string, description: string}>}
 */
export const BOT_COMMANDS = [
  { command: 'start', description: 'Open the Vocabot menu' },
  { command: 'add', description: 'Save a new word' },
  { command: 'list', description: 'Browse your saved words' },
  { command: 'random', description: 'Get a surprise word' },
  { command: 'remind', description: 'Set or change word reminders' },
  { command: 'delete', description: 'Delete a word from your list' },
  { command: 'help', description: 'Show all commands and tips' },
]
