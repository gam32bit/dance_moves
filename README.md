# Dance Moves

A local-first PWA for practising and tracking dance moves. Browse your clips in a
gallery, watch them, track each move's status (Not Started → In Progress →
Ready), and attach new clips from each practice session. All in-app recording is video only,
and every video plays muted (tap its speaker icon to hear it), so music playing from another
app keeps going. The gallery groups moves Not Started, then In Progress, then Ready. Not Started
lists the oldest first, so it works as a queue; the other two show the newest first. The
counters at the top show how many moves have each status; tap one to see only those moves, and
tap it again (or **All**) to see everything. The filter stays on while you open moves and come
back, and clears when the app restarts. Each move
has a practice stopwatch that chimes every 5 minutes (− / + changes the interval, and the
phone remembers it); it keeps the screen on while it runs and keeps counting while you're
in another app. Swipe left/right on a move to step to the next/previous one in gallery
order.

Practice clips delete themselves 7 days after recording (each clip shows how long it has
left). A move's main clip is kept, and so is the newest clip of a move that has no main
clip and no bundled video, so a move never loses its only video. Deleting clips doesn't
change the Progress calendar.

Any practice clip can replace a move's main video (**Use as main**; **Restore
original** switches back), or become a move of its own (**Make new move**: the clip
leaves its old move and is the new move's video). **Choose thumbnail** opens a frame picker (slider plus
frame-step buttons) on the main video; the frame becomes that move's gallery image —
stored on the device, so it survives backup/import but doesn't touch the committed
`stills/`.

**Freestyle Session** is for turning long freestyle recordings into new moves. Record (up to 30
minutes, screen kept awake) or upload a long clip from the camera app, then on its page
**Mark start** / **Mark end** around a move idea (**Jump to last 30s** skips to where the
good bit usually is) and **Cut move**: name it, pick a thumbnail frame, and
it lands in the gallery with the cut as its clip. Cutting replays the range in real
time, so it needs Chrome. Sessions delete themselves 7 days after recording unless you
star them (☆) — a starred session is kept until you delete it. Sessions are
not part of the backup. In-app recordings use a reduced quality (about 11 MB a minute).
The Freestyle Sessions page lists each recording with its length, shows how much storage the
app is using, and warns past 2 GB, when it's time to delete sessions you've finished
cutting from.

**Battle Round** mode is a second screen for freestyle practice: a 3-minute round
timer plus a grid of the moves you've marked Ready. Tap a move's thumbnail once
you've worked it into the freestyle and it drops out of the grid, staying out across
subsequent rounds so the session pushes you toward the ones you keep avoiding. "New
session" brings them all back. Which moves you've hit isn't saved — a reload starts
fresh — but each round whose timer runs out counts toward Progress.

**Progress** is a month calendar for staying consistent, measured in minutes. Each day
gets a dot: blue for training (clips recorded or uploaded on a move page, counted by
video length, plus the time on the practice stopwatch when you stop it or leave the move; runs under a minute don't count), red for sessions
(by video length), yellow for battle rounds that ran to the end (3 minutes each). A day
with more than one kind is split into slices, and each colour darkens with that day's
minutes, relative to the month: the longest day of each colour that month is the darkest,
and the rest are lighter in proportion. Tap a day to see the time. Entries from before minutes
were tracked whose video is gone show as "length unknown".
Clips cut from a session count as freestyle, not training. The history is kept
separately, so deleting a clip or a session expiring doesn't erase its dot.

All data lives in the browser (IndexedDB) on the device — no server, works offline
once installed. Use **Settings → Export backup** regularly; import it to move to a new
device. Settings shows when you last exported and how big the file was, and whether the
browser has agreed not to clear the app's data by itself. Importing opens the file first and
compares it with what's on the phone, including anything you'd lose; nothing changes until you
tap **Replace with this backup**. The backup includes your moves, practice clips and Progress history. If a save ever fails (storage full, evicted data), the app says so on screen
rather than failing quietly. A recording that can't be saved isn't lost: a panel stays up on every
page with **Try again** and **Save to phone** (downloads it as a normal video) until you've dealt
with it. It is only held while the app is open, so don't close the app before then.

## Setup

```bash
npm install
npm run prepare:clips   # converts "Dance Moves/" -> public/clips/ (needs ffmpeg)
npm run dev             # http://localhost:5173
```

## Build & deploy

```bash
npm run build           # -> dist/  (static; deploy to any host)
npm run preview         # test the production build + service worker locally
npm run check           # build, then confirm every page asset, icon, clip and poster exists
```

For GitHub Pages under a subpath, build with `VITE_BASE=/dance_moves/ npm run build`.

## How it works

- **Seed clips**: `scripts/prepare-clips.mjs` remuxes the raw phone exports to
  faststart MP4 (HEVC re-encoded to H.264, ≤1280px) + poster JPGs and writes
  `public/clips/index.json`; outputs that already exist are skipped. On each launch
  the app creates a move for any entry the device hasn't been offered yet, so clips
  added later reach existing installs without bringing back deleted moves.
- **Practice clips**: recorded in-app (`MediaRecorder`, capped at 90 seconds) or
  picked from a file, stored as `Blob`s in IndexedDB (`src/db.ts`).
- **Offline**: the app itself, thumbnails already seen and your own clips and sessions work
  offline. The bundled videos currently need a connection.

Camera recording requires a secure context — `localhost` or an HTTPS deployment.
