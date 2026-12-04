# VYBE

A short-video social app (TikTok-style) built with **Expo (React Native)** and **Supabase**.

## What works today (MVP)

| Area | Features |
|---|---|
| Feed | Full-screen vertical swipe, **For You** (ranked) + **Following**, autoplay/loop, tap to pause, **double-tap to like** with heart burst, progress bar, pull to refresh, infinite scroll, view counting |
| Engage | Like, save (bookmark), follow from the feed. Comments with **replies**, **comment likes** (most-liked first) and a creator badge. Long-press a comment to reply, report or delete |
| Messages | 1:1 **direct messages** with live delivery, unread counts, **share videos into chats** (send to several people at once with a note), and a Message button on profiles |
| Safety | **Report** videos, comments and accounts. **Block** removes follows both ways and hides that person's videos, comments and DMs. "Not interested" on any video. Blocked-accounts list in Settings |
| Create | In-app camera (flip, torch, 3s/10s timer, 15/60/180s length), upload from library, auto-generated cover image, caption with #hashtags/@mentions, **Everyone / Followers / Only me** visibility, comments on/off |
| Discover | Search videos, creators and sounds; trending hashtags; creators on the rise; hashtag pages |
| Profile | Stats, video grid, private **Saved** tab, follow/unfollow, edit name/username/bio/avatar, tap a tile to swipe through that set |
| Alerts | Likes, comments and new followers, grouped by day, with a **live unread badge** (Supabase Realtime) |
| Account | Email sign up / sign in, persisted sessions, settings, log out |

**Better than a plain clone:** the For You ranking weights saves and comments (deliberate engagement) above passive views, and new posts get a fair shot because of time decay. Visibility and comment controls are there from day one.

## Try it instantly (demo mode)

If no Supabase keys are set, the app runs on built-in sample data (creators, videos, comments, a chat), so you can click through every screen before any setup.

```bash
npx expo start --web
```

Open http://localhost:8081, then tap **Explore the demo**. Sample data resets on reload. Video autoplays muted in browsers.

## Setup (about 10 minutes)

1. **Create a Supabase project** at https://supabase.com (the free tier is fine).
2. **Create the database:** open *SQL Editor* and run [`0001_init.sql`](supabase/migrations/0001_init.sql), then [`0002_social.sql`](supabase/migrations/0002_social.sql), in that order.
3. **For quick testing:** go to *Authentication → Sign In / Providers → Email* and turn off **Confirm email**. (Leave it on for production.)
4. **Add your keys:** copy `.env.example` to `.env.local`, then fill in the values from *Project Settings → API Keys*.
5. **Optional demo content:**
   ```bash
   npm run seed
   ```
6. **Run it:**
   ```bash
   npx expo start
   ```
   Scan the QR code with **Expo Go** on your phone (iOS or Android).

## Project layout

```
src/app/            screens (Expo Router: each file is a route)
  (auth)/sign-in    sign in / sign up
  (tabs)/           Home feed, Discover, Alerts, Profile
  camera, post      record/upload → caption → publish
  comments/[id]     comments sheet (replies, likes)
  messages/, chat/  DM inbox, new chat, conversation
  share/[id]        send a video to friends
  blocked           blocked accounts
  watch             full-screen swiper for any video set
  user/[id], tag/[tag], edit-profile, settings
src/components/     Feed, VideoPost, VideoGrid, TabBar, ProfileView, ui
src/lib/            api (all data access), supabase client, theme, types
supabase/           database schema, security rules, triggers, storage
scripts/seed.mjs    demo creators + videos
```

## Gesture share (grab and release)

Share a video with a hand gesture — no tapping through menus:

1. While watching a video, close your open hand into a fist in front of the
   front camera. A light ring spreads around a small orb at the video's
   center as your fingers close (it starts moving before the fist is fully
   closed), the video shrinks into a glowing purple-and-lime orb at the
   bottom of the screen with a shockwave ripple and sparks flying in (you'll
   feel a heavy vibration) and stays "held" for 60 seconds — the orb carries
   a tiny crop of the video's thumbnail and floats gently while held.
2. Open a friend's chat and open your hand again. The video is sent
   **immediately** — the orb flies up from the banner into the message list
   drawing a light trail and bursts with a ripple as the video card springs
   in with a lime glow and a small "✓ Sent" pill. No waiting window, no Undo.

**Without a camera:** long-press the Share button on a video to hold it,
then tap **Send** on the banner above the chat composer. Turning
**Gesture share** off in Settings (or tapping the small hand icon at the
top-right of a video) stops the camera from ever starting.

**Speed:** the tracker runs the front camera at up to 30 fps (640×480) and
processes frames at full speed only while a hand is in view (10 fps when
there is none, to save battery). A fist is confirmed after 2–3 stable
frames (~100–150 ms on Balanced), with a dead band between "curled" and
"straight" so a half-closed hand can neither grab nor release by accident.
The confirmation ring starts filling as soon as fingers start closing
(early prediction), and after a grab or release the next 800 ms ignore
other triggers (cooldown). **Gesture sensitivity** in Settings (Fast /
Balanced / Careful) changes how many stable frames a gesture needs — Fast
answers quickest but may trigger by mistake. The **Developer menu** in
Settings (tap "About VYBE" 7 times) shows the measured **Avg FPS** and
**Grab time** (first fist frame → confirmed grab, in ms), so the speed can
be checked on the phone. The first time a video plays, a one-time tip says
"হাত খুলুন, তারপর মুঠো করুন".

**Network:** all Supabase calls go through one wrapper (12 s read / 15 s
write timeout, 2 backoff retries on safe reads only, duplicate requests
shared). The feed's first page is cached on the phone and shows instantly
on open, then refreshes behind; the next page is prefetched as you swipe,
and the next video's bytes are cached by expo-video. When a request fails,
a small "No connection · Retrying…" pill appears above the tab bar and the
cached feed stays on screen.

**Developer menu:** tap "About VYBE" in Settings 7 times. It shows the
hand tracker status (plugin, camera, frames seen / processed, Avg FPS,
Grab time, errors), the Test camera / Preview only buttons, and the
"cam: … · N seen · N proc" line on the active video. Normal users never
see any of it.

**Technical notes:** hand tracking uses the front camera with
`react-native-vision-camera` (v4) and the MediaPipe Hand Landmarker frame
processor (`expo-vision-camera-v4-mediapipe`, Android only — on iOS and web
the detector is a no-op and only the long-press fallback works). In
`app.json` the plugin is referenced as
`expo-vision-camera-v4-mediapipe/plugin` (with `numHands: 1`) because the
package ships no `app.plugin.js`, so the bare package name fails prebuild.
The plugin's detection/presence/tracking confidences are 0.4 (the plugin's
own documented defaults — 0.5 was stricter and missed hands more often).
The camera runs a small 640×480 format at up to 30 fps. It needs a
**development build**, not Expo Go: `npx eas-cli@latest build --profile development`.
The hand model `assets/hand_landmarker.task` (~7.8 MB, from Google MediaPipe)
must be present in the repo at `assets/hand_landmarker.task` — the plugin
copies it into Android assets at prebuild time. On-device only; no video
frames leave the phone. The Android system navigation bar is forced black
with light buttons by the local `plugins/withNavigationBar` config plugin
(styles.xml), and the Home tab bar is pure #000 — no new package was added
for either; `expo-navigation-bar` / `expo-system-ui` would give runtime
control instead, if approved later. Worklet safety: a worklet Hermes
cannot parse kills the whole app with a native crash the moment it is
scheduled (no try/catch can save it) — on 2026-12-04 exactly that happened
with the FPS probe worklet. Run `npm run check-worklets` (scripts/
check-worklets.cjs) before a build: it Hermes-parses every worklet in the
app and fails if any is broken.

- ~~**Phase 2a:** direct messages, comment replies and likes, report and block.~~ Done.
- **Phase 2b (needs a development build, not Expo Go):** push notifications and a video editor (trim, music, text, filters). Also a moderation dashboard for reports.
- **Phase 3:** a personalised recommendation service using watch-time signals, HLS streaming and transcoding (for example Mux or Cloudflare Stream), moderation tools, creator analytics.
- **Store release:** `npx eas-cli@latest build` and then `eas submit`.

## Notes

- Uploads read the whole file into memory. That's fine for clips up to about 3 minutes; larger files will need resumable (TUS) uploads.
- Deleting a video removes its database row, but the file stays in Storage. A cleanup job is planned.
