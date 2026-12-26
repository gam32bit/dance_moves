# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev             # Vite dev server on http://localhost:5173
npm run build           # tsc --noEmit, then vite build -> dist/
npm run preview         # serve the production build (test service worker / offline)
npm run prepare:clips   # regenerate public/clips/ from "Dance Moves/" (needs ffmpeg + ffprobe)
npm run check           # build (type check included), then scripts/smoke.mjs on dist/
```

**Run `npm run check` before saying a change is done.** It fails on type errors,
and `scripts/smoke.mjs` then confirms that dist/ is complete: the page's own
assets, the manifest and its icons, the service worker, and every clip and poster
in `clips/index.json`. It does not cover behaviour on the phone (camera, audio,
screen lock, storage), which still needs the user to check on the device. Say so
when a change touches those. There is no unit-test suite. For a subpath deploy (e.g. GitHub Pages): `VITE_BASE=/dance_moves/ npm run build`.

Note: in a sandboxed shell the dev server may fail to bind localhost — run it with the
sandbox disabled.

## Architecture

Local-first PWA (React 18 + Vite + TypeScript). No backend, no network calls at runtime.
All persistent state is per-device.

**Data layer** — `src/db.ts` defines a Dexie (IndexedDB) database `dance-moves` with six
tables: `moves`, `clips` (practice videos stored as `Blob`s), `sessions` (long freestyle
recordings, schema v2), `sessionFavorites` (starred session ids, schema v3), `activity`
(practice log for the Progress page, schema v4), and `meta` (key/value).
Components never touch Dexie directly for reads; they use the hooks in `src/hooks/`
(`useMoves`, `useMove`, `useClips`) which wrap `dexie-react-hooks` `useLiveQuery`, so the UI
re-renders automatically on any write. Mutations are exported functions from those same
hook modules (`updateMove`, `createMove`, `addPracticeClip`, …).

**Seeding** — `src/seed.ts` runs on every app mount. It fetches `public/clips/index.json`
and creates a `moves` row for each bundled clip this device hasn't been offered yet
(tracked in `meta.seededClips`; devices from the first release, `seededVersion` 1, are
treated as already offered the `FIRST_BATCH` list), so a deleted seed move never comes
back and clips added later reach existing phones. To add clips: drop the phone exports in
`Dance Moves/` and run `prepare:clips` — existing outputs are skipped, and new filenames
must sort after the old ones (numbering is by sorted position). `index.json`
plus the `.mp4`/`.jpg` files are build artifacts produced by `scripts/prepare-clips.mjs`,
which remuxes/transcodes the raw phone exports in `Dance Moves/` (gitignored) to
web-friendly H.264 + poster frames. A hand-picked still at `stills/Move_NN.png` (committed)
replaces the auto-extracted frame, written as `<clip>-still.jpg` — a new filename, because
posters are runtime-cached `CacheFirst`. Posters are stored on the move row, so `seed.ts`
re-syncs seed moves' `poster` from the index on every launch.

**Gallery ordering** — `useMoves()` is the single source of sort order: grouped by status
(`not_started`, then `in_progress`, then `ready`). Not Started runs oldest `createdAt` first
(a queue), the other groups newest first; `sortIndex` breaks ties within a seed batch, in
the same direction. Changing a move's status is what reorders the gallery. Battle round
uses the same order. The counters above
the gallery are also its filter. The choice is a module variable in `Gallery.tsx`, because
Gallery unmounts when a move opens; it resets on launch, and counts are always totals.
Swiping between moves ignores it.

**Two kinds of video**:
- *Seed clip* — a bundled file at `/clips/<name>.mp4`, referenced by `move.seedClip`. Served
  as a normal static asset.
- *Practice clip* — a `Blob` in the `clips` table, rendered via an object URL (`useBlobUrl`
  handles creation/revocation). Created by `ClipRecorder` (camera `MediaRecorder`, or file
  input). Camera capture needs a secure context (localhost or HTTPS). Purged 7 days after
  recording (`purgeOldClips` on launch, after the session purge), except the move's main
  clip and, for a move with no main clip and no seed clip, its newest clip — otherwise a
  move made with "New move" (which doesn't set a main clip) would lose its only video.

Every player in the app is `muted` (seed clips, practice clips and sessions all may carry
sound): an audible player takes audio focus and pauses music in other apps on the phone.
The files keep their audio; only playback is silent.

A practice clip can become a move of its own ("Make new move", `moveClipToNewMove`): the
clip row is re-pointed at a new move, keeping its id so its `clip:<id>` activity entry
still counts. The move page's other clip writes go through `boundedWrite` (timeout + storage
diagnostics in the toast), because writes there have frozen on the phone.

**Sessions** — `/sessions` records or uploads long freestyles; `/session/:id` marks a
start/end and cuts it into a new move (`media.ts` `cutSegment`: replays the range through
`video.captureStream()` + `MediaRecorder` in real time — Chrome only). The cut becomes the
move's `mainClipId` and the frame picked in `StillPicker` its `still`. Sessions are purged
7 days after recording (`purgeOldSessions` on launch) unless starred, and are not in the
backup. Stars live in their own table, not on the session row, because any update to a
session row rewrites its multi-hundred-MB blob. For the same reason the session list's
lengths come from each session's `activity` entry (`session:<id>`), not a field on the
row. All recording is video-only: the camera never takes the mic (that would pause
music in other apps), and `cutSegment` records only the video track.
`StillPicker` is also the move page's "Choose thumbnail".

**Saving a recording** — every new recording (move page, new-move dialog, sessions) goes through
`saveRecording` in `src/unsaved.ts`. Until the database has it, a recording exists only in
memory, so one that fails or takes over 15 s is held in that module, outside any component, and
`UnsavedRecordings` (mounted in `App`) shows it on every page with Try again / Save to phone /
Discard. A slow write is not a failure: it's still listened to, and never retried while pending.
Build the row (`newClip`, `newSession`) before calling `saveRecording`, not inside `save`, so a
retry writes the same ids. `beforeunload` asks first while recording or holding one, which also
stops the reload the app does itself after a release. A recording still dies if Android kills the
app. `describeError` goes by error name through Dexie's `inner`, because a full disk doesn't
arrive as a `DOMException`.

**Practice stopwatch** — `useStopwatch` reads elapsed time off the wall clock, so leaving
the app (changing a song) doesn't lose time; only leaving the move page ends the run. It
chimes from its 250 ms tick when elapsed passes a multiple of the interval (meta
`practiceChimeMinutes`, default 5), skipping chimes more than 2 s late (page was hidden)
instead of playing a burst on return. The browser drops the screen wake lock whenever the
page is hidden, so it is re-requested on every `visibilitychange` back to visible. Battle
round still uses `useCountdown`, whose chime `useStopwatch` shares.

**Progress** — `/progress` is a month calendar with one dot per day, split into equal
slices for training (blue), sessions (red) and battle rounds (yellow), each shaded by that
day's minutes relative to that colour's longest day in the month shown (a continuous blend
through the three `SHADES` in `Progress.tsx`; the key shows each colour's month maximum).
It reads only the `activity` table, never clips or sessions, so history outlives deleted
clips and purged sessions. Entries are written where the thing happens: `addPracticeClip`
(move page, new-move dialog), `addSession`, `BattleRound` and the move page's
`PracticeTimer` (a stopwatch, `useStopwatch`) when it is stopped or the move page unmounts
mid-run, if it ran a minute or more; it logs as `kind: 'clip'` (training) with id `timer:…`.
Each entry's `seconds` is the round length or the stopwatch's elapsed time, or for clips and
sessions the video's length, measured by `recordLength` *after* the save returns (never
make the save wait on it: saves run under a timeout). `fillMissingLengths` measures
older entries once per device (and after a backup import, which also keeps lengths
already on the device); entries whose video was already gone stay length-unknown and
show as a lightest-shade dot. Clips cut from a
session go through `addMoveFromCut` and are not logged — they are freestyle. A new way to add a
training clip or session must log too, or it won't show. `backfillActivity` seeds the
log once per device from existing clips and sessions, recognising cut clips by their
note `CUT_CLIP_NOTE`; changing that string breaks the exclusion for older clips.

**Look** — after 2000s electro-dance flyers (Vertifight, Tecktonik): true black, hot magenta,
poster lettering, and one shared slant, `--lean`. All artwork is original (the site is
public), so don't copy those brands' logos. Colours are tokens at the top of `styles.css`:
violet, cyan and pink are the three statuses wherever a status shows, `--danger` is orange-red so
it can't be read as the pink, and Progress keeps its own blue/red/yellow. A screen's main action
is `.btn-primary`, black on white with a raised magenta edge, and square: slanted buttons read as
headings, so the lean is for the filter, status picker and badges; the
gallery has two, for the two ways to practise, while Progress and New Move each look different
on purpose. Squada One
(bundled) is for headings, buttons, move names and clocks; notes and body text use the system
font. Its digits have uneven widths, so running clocks must go through `Readout.tsx`.

**PWA / offline** — configured in `vite.config.ts` via `vite-plugin-pwa` (`generateSW`). The
app shell is precached; `/clips/*.mp4` are deliberately excluded and instead runtime-cached
(`CacheFirst`, cache name `clip-videos`), meant to
make a clip available offline once played. It doesn't: `<video>` sends Range requests, the server
answers 206, and the rule only caches 200, so nothing is ever stored (found 2026-12-26, not fixed;
it needs the whole file fetched separately, plus `rangeRequests`).

**Routing** — `HashRouter`: `/` (`Gallery`), `/move/:id` (`MoveDetail`), `/battle`,
`/sessions`, `/session/:id`, `/progress`.
Hash routing is intentional so the app works when opened from `file://` or a static host
without server rewrites.

**Backup** — `src/backup.ts` export/import a single JSON file (clip blobs base64-encoded,
plus the `activity` log). Import is two steps on purpose: `readBackup` opens and checks the
file, `compareWithDevice` counts what would be lost, and only the user's yes calls
`restoreBackup`, which replaces moves and clips but merges the log; an older
backup without `activity` gets entries rebuilt from its clips. The last export's time and size
are in `meta.lastBackup` (after a restore, the restored file's own date). A file is read back as
one string, so one past `MAX_RESTORE_BYTES` can be written but not opened; Settings says so.
Clips over a week old are purged on the reload after a restore, like on any launch.
Bundled moves get a new id per install, so compare them by `seedClip`, never by id alone. A
backup carries `seededClips`, and a restore sets it back, so bundled clips added after the
backup was made are offered again instead of vanishing.

**Storage protection**: `App.tsx` asks for persistent storage on every launch and ignores the
answer; `useStorageProtection` (`hooks/useBackupStatus.ts`) reads it back for Settings. The
grant is per web address, so it is shared with the workout tracker on `gam32bit.github.io`.
This is the only way to move data between devices, since storage is local-only.

`import.meta.env.BASE_URL` (re-exported as `BASE_URL` from `src/App.tsx`) must be prefixed
onto every `/clips/...` URL so subpath deploys work.
