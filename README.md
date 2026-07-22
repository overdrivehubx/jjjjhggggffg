# TikTok Account Warmup

A small Chrome/Edge (Manifest V3) browser extension that gently **warms up** a
TikTok account. Over a single **~1.5 hour** session it scrolls the *For You*
feed the way a human would and drops just **1–2 likes**, spaced out across the
session. It also checks that the feed is **US / English** and pauses liking if
it isn't.

The design goal is to look boring and human so the account isn't flagged as a
bot / shadow-banned.

> **Note / disclaimer:** Automating engagement is against TikTok's Terms of
> Service and always carries risk to the account. Use it on accounts you own
> and are willing to risk. This tool is intentionally conservative for exactly
> that reason.

---

## What it does

- **Runs for ~90 minutes**, then stops itself automatically (a background alarm
  enforces the hard stop even if the tab is idle).
- **Scrolls the For You feed** with human-ish timing. For each video it randomly
  picks one of two strategies:
  1. **Watch to the end**, then wait **1–3 seconds**, then scroll on; or
  2. **Watch a random amount of time** (~7–42s) and scroll on.
- **Likes a number of videos you choose** across the whole session (set it in
  the popup — default 2; 0 disables liking), at randomized times spread over the
  session (never at the very start or very end, spaced apart). It watches a few
  seconds *before* liking, and never likes the same clip twice or one that's
  already liked.
- **Verifies the feed is English (US).** It reads each caption and classifies it
  as English / non-English / unknown (now also catching Latin-script languages
  like Spanish, Portuguese, French, German, Indonesian, etc.). The popup shows
  the **% of watched videos detected as English**.
- **Skips non-English clips after ~1-2s.** Language is judged from **all
  on-screen text** — caption, author handle, DOM overlay/subtitle/auto-caption
  text, and the video's aria-label — not just hashtags, so a non-English clip is
  caught even when its hashtags are English. Such a clip gets only a ~1-2 second
  glance and the bot taps **Not interested** by opening the clip's **3-dots
  (⋯) menu** in the top-right corner (with a long-press as fallback). If the
  feed stays mostly non-English, it warns you to fix region/VPN.
  *(Text burned into the raw video pixels still needs a vision model — the DOM
  text above is what's readable without one.)*
- **Hashtag filter (watch time).** You give the extension a list of **target
  hashtags**. Videos whose caption contains one are treated as content you care
  about: watched **to the end**, then a **1-10s** pause before scrolling (and
  they're eligible for a like). Every other (English/neutral) video gets a brief
  **2-5 second** glance (biased toward ~2s) before moving on. Leave the list
  empty for fully organic watching. Every delay uses fractional-millisecond
  randomness so nothing lands on a round, robotic number.
- **Topic / interest filter.** Describe what you're into ("NBA highlights, home
  cooking, PC hardware, standup comedy"). Two modes:
  - **Free & offline (default):** a keyword match — clips whose text mentions an
    interest term are watched fully; others get the brief 2-5s glance. No key,
    no limits, works offline.
  - **AI (optional):** paste a free **Groq** API key (get one at
    console.groq.com/keys). An LLM judges each clip against your interests *by
    meaning*, so relevant clips are watched fully and clearly off-topic ones are
    skipped after ~2s — even when the caption doesn't contain your exact words.
    If the key is missing or Groq rate-limits, it automatically falls back to
    the free offline keyword match. Your key is stored locally; when a key is
    set, captions are sent to Groq. Use **Test AI** to verify the key works.
- **Activity log.** The popup shows a live, scrollable log of the last ~60
  clips — each line has the time, the action (SKIP / FULL / BRIEF / WATCH), how
  long it was on screen, the reason (non-English, off-topic [AI], interest
  match, target #, organic…), whether it was liked, and a snippet of the
  caption. Press **clear** to reset it.
- **Human touches:** occasional cursor movement, a small random pause between
  videos, and a rare scroll back up — plus it **pauses when the tab is in the
  background** (a real person isn't watching a hidden tab).

This is a **Manifest V2** extension so it also works in **Kiwi Browser**
(Android), which loads extensions from a `.zip`.

## Install on Kiwi Browser (Android)

Kiwi needs a `.zip` whose `manifest.json` sits at the **root** of the archive
(not inside a sub-folder). A GitHub "Download ZIP" wraps everything in a folder,
so it won't load — use the ready-made zip instead.

1. Get `tiktok-warmup-extension.zip` from this repo (or the one shared with you).
   If you zip it yourself, select the files (`manifest.json`, `*.js`, `*.html`,
   `*.css`) and zip **those**, so `manifest.json` is at the top of the archive.
2. In Kiwi: **⋮ menu → Extensions**.
3. Turn on **Developer mode** (toggle at the top).
4. Tap **+ (from .zip/.crx/.user.js)** and pick the `.zip`.
5. Confirm. Open the extension from the Extensions list to see the popup.

## Install on desktop Chrome / Edge (unpacked)

1. Download / clone this folder (so `manifest.json` is at its root).
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode** (top-right).
4. Click **Load unpacked** and select this folder.
5. Pin the extension so you can see the popup.

> Newer Chrome/Edge are phasing out Manifest V2 and may warn or block it. Kiwi
> Browser is the primary target here; on desktop, an up-to-date Chromium that
> still allows MV2 (or Kiwi's desktop equivalent) is needed.

## Use

1. Make sure your IP / region is **United States** (VPN or proxy) so the *For
   You* feed is English.
2. Open <https://www.tiktok.com/> and let the **For You** feed load. Log in.
3. Keep that tab **in the foreground** (the warmup pauses if the tab is hidden).
4. (Optional) In the popup, type your **target hashtags** (comma/space
   separated, with or without `#`) and press **Save hashtags**. These are the
   videos that get watched fully; everything else gets a 3-7s glance.
5. Click the extension icon → **Start warmup (1.5h)**.
6. Watch the popup: time left, likes done, videos watched, **English %**,
   **skipped non-EN** count, and **target views**. If you see the orange
   warning, your feed is still non-English — fix your region/VPN and restart.

You can press **Stop** at any time.

Settings (hashtags, likes, interests, Groq key) are saved as you type and
mirrored to browser sync. Because reinstalling the extension wipes its storage,
use **Backup / restore**: press **Export**, copy the code, and after reinstalling
paste it back and press **Restore** to bring everything (including the key) back.

## Tuning

Timings and counts are constants at the top of the source files, so you can
adjust behavior without hunting through the logic:

- `background.js` → `DEFAULTS`: `sessionMinutes` (90), `minLikes`/`maxLikes`
  (1–2), the like placement window, and the minimum gap between likes.
- `content.js` → `CFG`: `briefWatchMs` (3-7s glance for non-target clips),
  `targetPostEndDelayMs` (1-10s pause after a target clip), `rejectWatchMs`
  (how long non-English clips are glanced at before skipping), plus post-end
  delay, random watch range, max watch time, and the pre-like watch time.
- Language markers live in `content.js` → `EN_STOPWORDS` / `OTHER_STOPWORDS`;
  add words there to tune English vs non-English classification.

## Files

| File            | Purpose                                                        |
| --------------- | -------------------------------------------------------------- |
| `manifest.json` | MV3 manifest, permissions, content-script registration.        |
| `background.js` | Service worker: session start/stop, hard 90-min stop, like schedule. |
| `content.js`    | Runs on tiktok.com: watches, classifies language, likes, scrolls. |
| `popup.html/css/js` | The control panel and live status.                         |

## Notes & limitations

- TikTok's DOM/class names change often. The extension relies on stable
  `data-e2e` hooks (`video-desc`, `like-icon`, etc.) with fallbacks, but if
  TikTok changes them the selectors in `content.js` may need updating.
- Language detection is a lightweight heuristic (script + English stop-word
  check), not a full language model — it's tuned to flag obviously non-English
  feeds, not to be perfect on short captions.
- No icons are bundled; the browser shows a default puzzle-piece icon. Add PNGs
  and an `"icons"` block to `manifest.json` if you want custom ones.
