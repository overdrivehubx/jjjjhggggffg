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
- **Likes only 1–2 videos** across the whole session, at randomized times
  (never at the very start or very end, and with a minimum gap between the two).
  It watches a few seconds *before* liking, and never likes the same clip twice
  or a clip that's already liked.
- **Verifies the feed is English (US).** It reads each caption and classifies it
  as English / non-English / unknown. Likes only ever happen on
  confirmed-English clips.
- **Marks non-English clips "Not interested."** When a clip is clearly
  non-English, the bot opens the video's options (long-press) and taps
  **Not interested** so TikTok stops recommending similar videos — actively
  steering the feed toward US / English content instead of just skipping. If the
  feed is *still* mostly non-English after a while, it shows a warning to fix
  your region/VPN.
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
4. Click the extension icon → **Start warmup (1.5h)**.
5. Watch the popup: time left, likes done, videos watched, the % of the feed
   detected as English, and how many clips were marked **Not interested**. If
   you see the orange warning, your feed is still non-English — fix your
   region/VPN and restart.

You can press **Stop** at any time.

## Tuning

Timings and counts are constants at the top of the source files, so you can
adjust behavior without hunting through the logic:

- `background.js` → `DEFAULTS`: `sessionMinutes` (90), `minLikes`/`maxLikes`
  (1–2), the like placement window, and the minimum gap between likes.
- `content.js` → `CFG`: post-end delay (1–3s), random watch range, the
  probability of "watch to end" vs "random watch", max watch time, and the
  pre-like watch time.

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
