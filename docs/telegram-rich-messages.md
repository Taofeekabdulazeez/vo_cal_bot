# Telegram rich messages

Every bot screen is a **rich message**: HTML with headings, figures, expandable
quotes, tables and in-message buttons, far beyond ordinary message HTML. This is
the reference for the markup, plus what we confirmed against the live Bot API
while building the bot. The bot's helpers live in `tgcloud/lib/ui/rich.js` and
`tgcloud/lib/ui/screen.js`.

## Sending and editing

| Action | Call |
|---|---|
| Send | `api.sendRichMessage({ chat_id, rich_message: { html }, reply_markup? })` |
| Edit in place | `api.editMessageText({ chat_id, message_id, rich_message: { html }, reply_markup })` |

`sendRichMessage` also takes the usual options (`message_thread_id`,
`disable_notification`, `protect_content`, `message_effect_id`,
`reply_parameters`, `reply_markup`, …) and returns the sent `Message`, whose
content comes back as `rich_message.blocks`.

## What we confirmed (tested on the live API)

- **There's no dedicated edit method.** `editMessageRichMessage` and
  `editRichMessage` return 404; use `editMessageText` with `rich_message`.
- **An edit must resend `reply_markup`,** or the keyboard under the message disappears.
- **Plain ↔ rich edits work** both ways. A **photo** message can't become rich
  ("there is no text in the message to edit"): send a new message instead.
- **"message is not modified"** comes back when an edit changes nothing, as with plain messages.
- **Images only by URL.** `<img src>` rejects a Telegram `file_id`
  (`RICH_MESSAGE_PHOTO_URL_INVALID`), although the returned blocks include one.
- **Long content is fine:** about 8,800 characters of text sent without trouble (plain messages stop at 4,096).
- **`<tg-button type="callback_data">` taps arrive as ordinary `callback_query`
  updates** with the message attached; long button text wraps.
  `<tg-button-row>` puts several buttons in one row; `style` colours them.
- **`reply_markup` can be `{ remove_keyboard: true }`** on a send, to clear an old
  reply keyboard (edits only accept inline keyboards). **But a message sent with it
  can never be edited** ("message can't be edited"), so send it only on a screen
  you don't mind being replaced (the bot uses it on `/start`'s menu only).
- **Broken markup is accepted leniently,** not rejected.

## Markup reference

The sample below shows every element Telegram supports.

```html
<a name="chapter-0"></a>
<b>bold text</b>, <strong>bold text</strong>
<i>italic text</i>, <em>italic text</em>
<u>underlined text</u>, <ins>underlined text</ins>
<s>strikethrough text</s>, <strike>strikethrough text</strike>, <del>strikethrough text</del>
<code>inline fixed-width code</code>
<mark>marked text</mark>
<sub>subscript text</sub>
<sup>superscript text</sup>
<tg-spoiler>spoiler</tg-spoiler>

<a href="#note-1">Reference</a>
<a href="https://t.me/">inline URL</a>
<a href="mailto:user@example.com">inline e-mail</a>
<a href="tel:+123456789">inline phone number</a>
<a href="tg://user?id=123456789">inline mention of a user</a>
<a href="#chapter-1">in-document link</a>
<a name="chapter-1"></a>

<tg-reference name="note-1">Referenced text</tg-reference>
<tg-emoji emoji-id="5368324170671202286">👍</tg-emoji>
<img src="tg://emoji?id=5368324170671202286" alt="👍"/>
<tg-time unix="1647531900" format="wDT">22:45 tomorrow</tg-time>
<tg-math>x^2 + y^2</tg-math>

#hashtag $USD +12345678901, card: 4242 4242 4242 4242, https://t.me t.me a@t.me /command @username

all the text above was on the same line

<h1>Heading 1</h1>
<h2>Heading 2</h2>
<h3>Heading 3</h3>
<h4>Heading 4</h4>
<h5>Heading 5</h5>
<h6>Heading 6</h6>

<a name="chapter-2"></a>

<p>Paragraph text</p>
<pre>pre-formatted fixed-width code block</pre>
<pre><code class="language-python">  print('pre-formatted fixed-width code block written in the Python programming language')</code></pre>
<footer>Footer text</footer>
<hr/>
<ul><li>unordered list item</li></ul>
<ol><li>ordered list item</li></ol>
<ol start="3" type="a" reversed><li>ordered list item</li></ol>
<ol><li value="7" type="i">ordered list item with explicit number</li></ol>
<ul>
<li><input type="checkbox" checked>Checked checkbox</li>
<li><input type="checkbox">Unchecked checkbox</li>
</ul>

<blockquote>Block quotation started<br>Block quotation continued<br>The last line of the block quotation<cite>The Author</cite></blockquote>
<blockquote expandable>Expandable block quotation started<br>Expandable block quotation continued<br>Expandable block quotation continued<br>Expandable block quotation continued<br>The last line of the expandable block quotation<cite>The Author</cite></blockquote>
<aside>Pull quote<cite>The Author</cite></aside>

<img src="https://telegram.org/example/photo.jpg"/>
<video src="https://telegram.org/example/video.mp4"></video>
<audio src="https://telegram.org/example/audio.mp3"></audio>
<audio src="https://telegram.org/example/audio.ogg"></audio>
<video src="https://telegram.org/example/animation.gif"></video>
<tg-document src="https://telegram.org/example/document.zip"></tg-document>

<figure><img src="https://telegram.org/example/photo.jpg" tg-spoiler/><figcaption>Photo caption<cite>Photo credit</cite></figcaption></figure>
<figure><video src="https://telegram.org/example/video.mp4" tg-spoiler></video><figcaption>Video caption</figcaption></figure>
<figure><audio src="https://telegram.org/example/audio.mp3"></audio><figcaption>Audio caption</figcaption></figure>
<figure><audio src="https://telegram.org/example/audio.ogg"></audio><figcaption>Voice note caption</figcaption></figure>
<figure><video src="https://telegram.org/example/animation.gif" tg-spoiler></video><figcaption>Animation caption</figcaption></figure>
<figure><tg-document src="https://telegram.org/example/document.zip"></tg-document><figcaption>Document caption</figcaption></figure>

<tg-map lat="41.9" long="12.5" zoom="14"/>
<figure><tg-map lat="41.9" long="12.5" zoom="14"/><figcaption>Map caption</figcaption></figure>

<tg-collage><img src="https://telegram.org/example/photo.jpg"/><video src="https://telegram.org/example/video.mp4"/></tg-collage>
<tg-collage><video src="https://telegram.org/example/video.mp4"/><img src="https://telegram.org/example/photo.jpg"/><figcaption>Collage caption</figcaption></tg-collage>
<tg-slideshow><img src="https://telegram.org/example/photo.jpg"/><video src="https://telegram.org/example/video.mp4"/></tg-slideshow>
<tg-slideshow><video src="https://telegram.org/example/video.mp4"/><img src="https://telegram.org/example/photo.jpg"/><figcaption>Slideshow caption</figcaption></tg-slideshow>

<table><tr><th>Header 1</th><th>Header 2</th></tr><tr><td>Value 1</td><td>Value 2</td></tr></table>
<table bordered striped compact><caption>Table caption</caption>
<tr><td colspan="2" rowspan="2" align="left">Value</td><td align="center">Value2</td><td align="right">Value3</td></tr>
<tr><td valign="top">Value4</td><td valign="middle">Value5</td><td valign="bottom">Value6</td></tr>
<tr><td>Value7</td></tr></table>

<details><summary>Title</summary>Content</details>
<details open><summary>Title</summary>Content</details>
<tg-math-block>E = mc^2</tg-math-block>
<p>Inline buttons:
  <tg-button type="url" style="success" url="https://t.me">url</tg-button>
  <tg-button type="url" url="tg://user?id=777000">user</tg-button>
  <tg-button type="callback_data" style="link" data="callback">callback with the date <tg-time unix="1647531900" format="wDT">22:45 tomorrow</tg-time> and the custom emoji <tg-emoji emoji-id="5368324170671202286">👍</tg-emoji></tg-button>
  <tg-button type="web_app" style="danger" url="https://telegram.org">Mini App (private chats only)</tg-button>
  <tg-button type="login_url" url="https://t.me" forward-text="forward text" request-write-access>login (requires domain set up via @BotFather)</tg-button>
  <tg-button type="switch_inline_query" style="primary" query="inline">inline</tg-button>
  <tg-button type="switch_inline_query_current_chat" query="inline 2">inline 2</tg-button>
  <tg-button type="switch_inline_query_chosen_chat" query="inline 3" allow-user-chats allow-bot-chats allow-group-chats allow-channel-chats>inline 3</tg-button>
  <tg-button type="copy_text" text="...copy">Copy</tg-button>
  <tg-button type="disabled">Disabled</tg-button>
</p>
<tg-button-row align="left">
  <tg-button type="url" url="https://t.me">url</tg-button>
  <tg-button type="url" style="success" url="tg://user?id=777000">user</tg-button>
  <tg-button type="callback_data" style="link" data="callback">callback</tg-button>
</tg-button-row>
<tg-button-row align="center">
  <tg-button type="web_app" url="https://telegram.org">Mini App (private chats only)</tg-button>
</tg-button-row>
<tg-button-row align="center">
  <tg-button type="login_url" style="danger" url="https://t.me" forward-text="forward text" request-write-access>login (requires domain set up via @BotFather)</tg-button>
</tg-button-row>
<tg-button-row align="right">
  <tg-button type="switch_inline_query" query="inline">inline</tg-button>
  <tg-button type="switch_inline_query_current_chat" query="inline 2">inline 2</tg-button>
  <tg-button type="switch_inline_query_chosen_chat" query="inline 3" allow-user-chats allow-group-chats allow-channel-chats>inline 3</tg-button>
</tg-button-row>
<tg-button-row>
  <tg-button type="copy_text" text="...copy">Copy</tg-button>
  <tg-button type="disabled" style="primary">Disabled</tg-button>
</tg-button-row>
```

## Message widgets (Bot API 10.4)

A **widget** is a different thing from a rich message: a small HTML page that
runs *inside* the message bubble, in QuickJS — not a WebView and not a Mini App.
Sent with `api.sendWidget({ chat_id, html, allow_queries, caption, reply_markup })`.
The builder for the bot's cards is `tgcloud/lib/ui/widget.js`; taps arrive in
`tgcloud/handlers/widget_query.js`.

### What we confirmed (tested on the live bot, 12 Nov 2026)

- **The platform is at 10.4 and passes the new methods through.** `sendWidget`
  worked first try, the returned `Message` carries `widget`, and
  `answerWidgetQuery` exists (a fake query id fails with "query ID is invalid",
  not "unknown method").
- **`widget_query` is a handler the platform knows.** After pushing
  `handlers/widget_query.js`, the webhook's allowed updates became
  `message, inline_query, callback_query, chat_member, widget_query`.
- **The size limit that bites is the compressed one:** 1–32,768 bytes of HTML,
  but at most **4,096 after zlib level 9**. A four-option question card compresses
  to about 1,200 bytes, so roughly 70% is spare for a timer, a chart or a keypad.
  Check with `node scripts/widget-size.mjs` before sending anything new.
- **A tap answers instantly.** `TelegramWidget.request(data)` carries 1–64 bytes
  (we send `"<questionId>.<label>"`); the bot replies with at most 1,024 bytes,
  seen only by the card that asked, within 15 s or the card gets `TIMEOUT`.
  5 requests per 5 s per user. The request must start inside the tap handler.
- **The reply changes no state.** An answered card survives a reload and reaches
  the user's other devices only because the handler also writes the same payload
  as `chat_data` (`editMessageWidgetData`). `localStorage` in a widget is per
  message *per device*, so it can't do that job.
- **The answer key never ships to the client:** the card holds the question and
  options, the verdict comes back from the bot.

### Limits worth knowing before designing a card

- **Private chats only in production**, and widget messages are protected
  content: no forwarding, and `copyMessage`/`copyMessages` refuse them. Groups,
  inline mode and forwards are test-server only, so none of this helps the
  inline-sharing loop (`lib/inline.js`) — that's what ephemeral replies are for.
- **No network and no external files.** `fetch` throws; images must be `data:`
  URLs or inline SVG, so **image questions can't be cards** (`fitsWidget()`
  keeps them out).
- **`<button>` is the only form control** — inputs, selects and textareas are
  stripped. It renders as the client's native button until you style it.
- **Nothing scrolls.** The bubble is 200–600 px wide, 50–600 px tall, and content
  past that is clipped, so cards clip long text instead (`QUESTION_MAX`,
  `OPTION_MAX`). `vh` and `position: sticky` don't exist.
- **Theme for free:** `--tg-theme-*` variables, the same keys as the Mini App's
  `themeParams`, and they repaint live when the chat theme changes.
- **Not in profile 1:** `closest()`, `:has()`, focus selectors and keyboard
  events. Element ids aren't globals — use `getElementById`. `setTimeout` and
  `requestAnimationFrame` *do* work, which the tgcloud sandbox doesn't allow
  server-side: a client-side countdown is possible for the first time.
