# Vocabot

A Telegram bot that helps you build your vocabulary. Save words (with their definitions looked up for you), browse your list, get a random word on demand, or have the bot send you one on a schedule.

Vocabot runs entirely on **Telegram Serverless** (`tgcloud`): the code, the SQLite database, the key-value store and the scheduler all live on Telegram's infrastructure, so there is no server to host.

All screens are **Telegram rich messages** (headings, collapsible entries, quote blocks, in-message buttons), not plain text.

## Features

| Feature           | How to use it                                                                                      |
| ----------------- | -------------------------------------------------------------------------------------------------- |
| Welcome and menu  | `/start`                                                                                           |
| Add a word        | `/add word`, or tap **Add word** and send words one after another                                  |
| Browse your words | `/list` (or `/list 2` for page 2), or tap **My words**; tap a word to reveal its definition        |
| Random word       | `/random`, or tap **Random word** / **Another**                                                    |
| Reminders         | `/remind`, then pick an interval; or type `/remind 45m`, `/remind 4h`, `/remind 2d`, `/remind off` |

Details worth knowing:

- **Definitions are automatic.** When a word is added, its definition is fetched from a dictionary API and stored. Words are shared between users, so a word someone has already added costs no extra lookup. A failed lookup never blocks saving.
- **No duplicate storage.** Each word is stored once; users are linked to words through a join table (see [Data model](#data-model)). Removing a word from one user's list never affects other users.
- **Add mode.** After tapping **Add word** (or sending `/add`), any plain text you send is saved as a word, for up to 10 minutes of inactivity. Any command, or the Done / Menu buttons, ends it.
- **Reminders** are interval based: a random word from your list every 30 minutes, 1 hour, 2 hours, 3 hours, 6 hours, 12 hours or daily, or a custom interval from 15 minutes to 7 days. The first word arrives one full interval after you set it up.

## Project structure

```
tgcloud/
├── tgcloud.jsonc              Project config, including the reminder schedule
├── schema.js                  Database tables
├── handlers/
│   ├── message.js             Incoming messages: commands and add mode
│   └── callback_query.js      Button taps (edits the message in place)
├── tasks/
│   ├── sendReminders.js       Background task, run every minute by the schedule
│   └── seedWords.js           One-time task that loads starter words (can be deleted afterwards)
└── lib/
    ├── config.js              Settings: page size, reminder limits and presets, timeouts
    ├── queries.js             Every database query
    ├── dictionary.js          Fetches a word's definition from the dictionary API
    ├── words.js               Saving a word: validate, look up definition, store, link
    ├── reminders.js           Reminder settings and sending due reminders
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
lib/queries.js, lib/words.js, lib/reminders.js          (data and logic)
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
reminders        id, userId (unique), intervalMinutes, enabled, nextDueAt, lastSentAt
```

- Words are normalized (trimmed, lowercased, whitespace collapsed) before every lookup or insert.
- The runtime does **not** support foreign keys, so `userId` and `vocabularyId` are logical links enforced in code. Deleting a word from a user removes only the link row.
- Reminder timestamps are plain unix **seconds**, so raw SQL comparisons work.

## How reminders work

Telegram Serverless has no per-user timers and no per-user schedules, so reminders use the pattern its docs recommend:

1. `tgcloud.jsonc` declares **one** schedule that runs the `sendReminders` task every minute.
2. The task asks the database which reminders are due (`enabled` and `nextDueAt <= now`), up to 25 per run.
3. For each one it first **claims** the reminder by atomically moving `nextDueAt` forward, then sends a random word. Claiming first means overlapping runs cannot double-send.
4. The next due time is the previous due time plus the interval (no drift), and missed intervals are skipped (no catch-up bursts).
5. If more than 25 are due, the task enqueues itself to continue. On a Telegram rate limit (429) the reminder is released and the task retries after the requested delay. If a user has blocked the bot (403), their reminders are switched off.

A failed send skips that one reminder rather than retrying it, because tasks run at most once.

## Setup and deployment

Requires Node.js and the `tgcloud` CLI (used through `npx`). Log in and link the project to your bot as described in the Telegram Serverless documentation.

1. **Add the reminder schedule** to `tgcloud.jsonc`. The `schedules` block is the full set, so include any schedules you already have:

   ```json
   {
     "schedules": {
       "send-reminders": { "task": "sendReminders", "cron": "* * * * *" }
     }
   }
   ```

2. **Deploy the code**: `npx tgcloud push`
3. **Apply database changes**: `npx tgcloud migrate`. Push only reports pending database changes, so run this whenever `schema.js` changes.
4. Check everything with `npx tgcloud status`, and see the queue and the schedule's next run with `npx tgcloud tasks`.

### Seeding starter words (optional, one time)

`tasks/seedWords.js` loads the words in `lib/seed-data.js` (with definitions) into the database. Send the bot `/start` first so your user exists, then run it with your Telegram user id:

```
npx tgcloud run tasks/seedWords "{ tgId: 123456789 }"
```

It is safe to run more than once. Without `tgId` it only fills the shared word table. Afterwards you can delete `tasks/seedWords.js`, `lib/seed.js` and `lib/seed-data.js`.

On Windows Command Prompt, wrap the JSON in **double** quotes as above. The single-quote form shown in the docs works in PowerShell and Unix shells.

### Trying things locally

`npx tgcloud run <path> '<input>'` runs your **local** code immediately against the **real** database and Bot API (nothing is simulated), for example `npx tgcloud run tasks/sendReminders "{}"` to trigger a reminder pass by hand.

## Platform constraints that shaped the design

- **No timers.** There is no `setTimeout`; anything "later" is a task.
- **Cron is UTC only**, with one-minute resolution and no per-user schedules.
- **Tasks run at most once**, cannot be cancelled or listed, and can be scheduled at most 24 hours ahead. A run may enqueue only a handful of tasks, so work is done in batches.
- **SQLite, no foreign keys.** The query builder has no joins, so list, search and random queries use raw SQL.
- **kv vs cache.** Anything that must survive (like add mode) lives in `kv`; `cache` can be dropped at any time.
- **Rich messages.** An edit must resend `reply_markup` only for reply keyboards; Vocabot's buttons are inside the message HTML.

## Not built yet

- Deleting a word from your list from inside the bot (the query exists: `removeWordForUser`).
- Time-of-day reminders ("every day at 8:00"), which need each user's time zone.
- Quiet hours (no reminders at night).
- Avoiding recent repeats in `/random` and in reminders.
- A configurable definition source: the dictionary lookup in `lib/dictionary.js` targets the Free Dictionary API, and only that file needs to change to use another.

## Status

Work in progress. The pure logic (command and interval parsing, pagination, validation, next-due calculation, rendering) has been checked locally. The database, dictionary, task and Telegram calls only run on the platform, so test them with `tgcloud run` and on the live bot.
