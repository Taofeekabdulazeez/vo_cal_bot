# Vocabot

A Telegram bot that helps you build your vocabulary. Save words (with their definitions looked up for you), browse your list, get a random word on demand, or have the bot send you one on a schedule.

Vocabot runs entirely on **Telegram Serverless** (`tgcloud`): the code, the SQLite database, the key-value store and the scheduler all live on Telegram's infrastructure, so there is no server to host.

All screens are **Telegram rich messages** (headings, collapsible entries, quote blocks, in-message buttons), not plain text.

## Features

| Feature           | How to use it                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Welcome and menu  | `/start`                                                                                           |
| Add a word        | `/add word`, or tap **Add word** and send words one after another                                  |
| Browse your words | `/list` (or `/list 2` for page 2), or tap **My words**; 5 words per page, sorted A-Z, tap one to reveal its definition and Share / Delete buttons |
| Random word       | `/random`, or tap **Random word** / **Another**                                                    |
| Reminders         | `/remind`, then pick an interval; or type `/remind 45m`, `/remind 4h`, `/remind 2d`, `/remind off` |
| Share a word      | Tap **Share** on a word in `/list`, `/random`, or a reminder; Telegram opens your contact list to pick a chat |
| Delete a word     | `/delete word`, or tap **Delete** next to a word in `/list`                                        |
| Help              | `/help`, or tap **Help** in the menu                                                               |

Details worth knowing:

- **Definitions are automatic.** When a word is added, its definition is fetched from a dictionary API and stored. Words are shared between users, so a word someone has already added costs no extra lookup. A failed lookup never blocks saving.
- **No duplicate storage.** Each word is stored once; users are linked to words through a join table (see [Data model](#data-model)). Deleting a word removes only that user's link, never the shared word; other users keep it.
- **Add mode.** After tapping **Add word** (or sending `/add`), any plain text you send is saved as a word, for up to 10 minutes of inactivity. Any command, or the Done / Menu buttons, ends it.
- **Telegram's command menu is separate.** Commands work once deployed, but the "/" list shown in the Telegram app appears only after `tasks/setBotCommands` calls `setMyCommands`.
- **Sharing uses Telegram's native share sheet.** The Share button opens `https://t.me/share/url?...`, which pops Telegram's chat picker and pre-fills a message containing a `https://t.me/<bot>?start=w<id>` link. Opening that link delivers `/start w<id>` to the bot, so a recipient who has never used Vocabot sees the word and an **Add to my list** button. Nothing is copied or forwarded between users: the word stays in the shared `vocabulary` table and the recipient simply links to it. The incoming card also offers **Share on** and **Copy link**.
- **Reminders** are interval based: a random word from your list every 15 minutes, 30 minutes, 1 hour, 2 hours, 3 hours, 6 hours, 12 hours or daily, or a custom interval from 15 minutes to 7 days. The first word arrives one full interval after you set it up. Each user owns a self-re-enqueueing task chain, so no global schedule is needed.

## Project structure

```
tgcloud/
├── tgcloud.jsonc              Project config (no reminder schedule is used)
├── schema.js                  Database tables
├── handlers/
│   ├── message.js             Incoming messages: commands and add mode
│   └── callback_query.js      Button taps (edits the message in place)
├── tasks/
│   ├── setBotCommands.js      Registers Telegram's "/" command menu (run after deploy)
│   ├── sendUserReminder.js    One link in a user's reminder chain: send, then enqueue next
│   ├── bootstrapReminderChains.js  One-time task that starts chains for existing reminders
│   ├── debugReminders.js      Diagnostic task (can be deleted when no longer needed)
│   └── seedWords.js           One-time task that loads starter words (can be deleted afterwards)
└── lib/
    ├── commands.js            Command definitions for Telegram's command menu
    ├── config.js              Settings: page size, reminder limits, presets, timeouts, enqueue limit
    ├── queries.js             Every database query
    ├── dictionary.js          Fetches a word's definition from the dictionary API
    ├── words.js               Saving and deleting words: validate, look up definition, link/unlink
    ├── shares.js              Native share links: bot deep links and word lookup
    ├── reminders.js           Reminder settings and the per-user task chain
    ├── state.js               Add-mode state, stored in kv with an expiry
    ├── screens.js             Connects a screen name to its data and its UI
    ├── ui.js                  ALL rendering: every rich message the user sees
    ├── utils.js               Pure helpers: parsing, pagination, intervals
    ├── seed.js                Seeding logic
    └── seed-data.js           Starter words and definitions
```

### How a request flows

```
message / button tap
      │
handlers/message.js  or  handlers/callback_query.js     (thin: parse, upsert user, reply)
      │
lib/screens.js  buildScreen(name, user, arg)            (fetch data for the screen)
      │
lib/queries.js, lib/words.js, lib/shares.js,
lib/reminders.js                                       (data and logic)
      │
lib/ui.js  renderX(...)                                  (returns a rich message)
```

Typed commands (`/list 2`) and button taps (`list:2`) both go through `buildScreen`, so they can never drift apart. Button `callback_data` has the form `<screen>` or `<screen>:<arg>`.

### Conventions

- **Separation of concerns.** Everything the user sees lives in `lib/ui.js` as `renderX` functions that return `{ rich_message: { html } }`. Handlers contain only their default export, no helper functions or constants, and read top to bottom. Helpers go in `lib/`.
- **JSDoc on every function.** The code is plain JavaScript, so every function documents its parameters, return value and behavior, and shared shapes use `@typedef`.
- **Escape user text.** Words, names and definitions are escaped in `ui.js` before going into rich message HTML.

## Data model

```
users            id, tgId (unique), username, firstName, lastName, created
vocabulary       id, word (unique, normalized), definition, created        shared by everyone
user_vocabulary  userId, vocabularyId, created      PK (userId, vocabularyId)   the many-to-many link
reminders        id, userId (unique), intervalMinutes, enabled, version, nextDueAt, lastSentAt
```

- Words are normalized (trimmed, lowercased, whitespace collapsed) before every lookup or insert.
- The runtime does **not** support foreign keys, so `userId` and `vocabularyId` are logical links enforced in code. Deleting a word from a user removes only the link row.
- Reminder timestamps are plain unix **seconds**, so raw SQL comparisons work.

## How reminders work

Telegram Serverless has no per-user timers and no per-user schedules. Instead of polling every minute, each enabled reminder owns a **self-re-enqueueing task chain**:

1. `/remind 45m` saves `intervalMinutes`, `nextDueAt = now + 45 min`, and bumps `version`. It then enqueues `sendUserReminder` for that user.
2. When the task runs, it loads the reminder row. If it is disabled, or its `version` or `dueAt` no longer matches, the chain stops. This is how changing the interval or switching reminders off cancels the old chain without task cancellation.
3. If it is still too early (a wake-up for a long interval), the task enqueues itself again for the remaining wait.
4. When it is due, it first **claims** the reminder by atomically moving `nextDueAt` forward, then sends one random word. Claiming first means a stale or duplicate chain cannot double-send.
5. After sending, the task enqueues the next link. The next due time is the previous due time plus the interval (no drift), and missed intervals are skipped (no catch-up bursts).
6. A task can be scheduled at most **24 hours** ahead, so intervals up to 7 days are split into wake-up tasks. Each run still enqueues only one next link.

Failure behavior:

- No words in the list: skip the send, keep the chain going.
- Telegram 403 (blocked bot): switch reminders off and stop the chain.
- Telegram 429 (rate limit): restore the due time and enqueue a retry after the requested delay.
- Other send errors: log and keep the chain going. A failed send is not retried, because tasks run at most once.
- A failed `tasks.enqueue()` is the one case that silently ends a chain; the user would need to set the reminder again.

## Setup and deployment

Requires Node.js and the `tgcloud` CLI (used through `npx`). Log in and link the project to your bot as described in the Telegram Serverless documentation.

1. **Deploy the code**: `npx tgcloud push`. The `schedules` block in `tgcloud.jsonc` is empty because reminders no longer use a global cron.
2. **Apply database changes**: `npx tgcloud migrate`. Push only reports pending database changes, so run this whenever `schema.js` changes. The `version` column must exist before chains are started.
3. **Start chains for existing reminders (one time)**: `npx tgcloud run tasks/bootstrapReminderChains "{}"`. Reminders created after this are chained automatically by `/remind`.
4. **Register Telegram's command menu**: `npx tgcloud run tasks/setBotCommands "{}"`. Deploying handlers does not update the "/" menu shown in the Telegram app; rerun this task whenever `lib/commands.js` changes.
5. Check everything with `npx tgcloud status`, and see queued chain links with `npx tgcloud tasks`.

### Seeding starter words (optional, one time)

`tasks/seedWords.js` loads the words in `lib/seed-data.js` (with definitions) into the database. Send the bot `/start` first so your user exists, then run it with your Telegram user id:

```
npx tgcloud run tasks/seedWords "{ tgId: 123456789 }"
```

It is safe to run more than once. Without `tgId` it only fills the shared word table. Afterwards you can delete `tasks/seedWords.js`, `lib/seed.js` and `lib/seed-data.js`.

On Windows Command Prompt, wrap the JSON in **double** quotes as above. The single-quote form shown in the docs works in PowerShell and Unix shells.

### Trying things locally

`npx tgcloud run <path> '<input>'` runs your **local** code immediately against the **real** database and Bot API (nothing is simulated). For reminders, `npx tgcloud run tasks/debugReminders "{}"` prints every reminder and its due time, and `npx tgcloud run tasks/debugReminders "{ tgId: 123456789, makeDue: true }"` queues that user's chain right away.

## Platform constraints that shaped the design

- **No timers.** There is no `setTimeout`; anything "later" is a task.
- **Tasks run at most once**, cannot be cancelled or listed. Reminders work around this by re-enqueueing themselves; a `version` column makes old chains stop after a config change.
- **A task can be scheduled at most 24 hours ahead**, so longer reminder intervals are split into wake-up tasks.
- **A run may enqueue only a handful of tasks.** Each reminder chain enqueues exactly one next link.
- **SQLite, no foreign keys.** The query builder has no joins, so list, search and random queries use raw SQL.
- **kv vs cache.** Anything that must survive (like add mode) lives in `kv`; `cache` can be dropped at any time.
- **Rich messages.** An edit must resend `reply_markup` only for reply keyboards; Vocabot's buttons are inside the message HTML.

## Not built yet

- Time-of-day reminders ("every day at 8:00"), which need each user's time zone.
- Quiet hours (no reminders at night).
- Avoiding recent repeats in `/random` and in reminders.
- A configurable definition source: the dictionary lookup in `lib/dictionary.js` targets the Free Dictionary API, and only that file needs to change to use another.

## Status

Work in progress. The pure logic (command and interval parsing, pagination, validation, next-due calculation, rendering) has been checked locally. The database, dictionary, task and Telegram calls only run on the platform, so test them with `tgcloud run` and on the live bot. Reminder chains in particular need a live end-to-end check after `bootstrapReminderChains`.
