# Devlog

## Now
_Updated 2026-12-26_

- **Works:** the gallery with tap-to-filter counters, status tracking, freestyle sessions and cutting them into moves, battle rounds, backup and restore, and the Progress calendar, all in the new black and magenta look.
- **New, only tested on the computer:** a recording that fails to save, or takes over 15 seconds, is now kept in a panel with Try again and Save to phone. On the phone, just check that one practice clip and one short session save normally.
- **Still unchecked on the phone:** the new look and home-screen icon, and from earlier the practice stopwatch across an app switch, and whether muted playback leaves SoundCloud playing.
- **Open bugs:** "Loading…" stays forever if storage is stuck when the app opens. Bundled clips don't play offline. The app reloads itself a few seconds after opening when there's a new release, which stops a running stopwatch. Closing the recorder saves instead of cancelling, and a stray tap outside it ends a session.
- **Waiting on the user:** should Upload on a move be able to pick an existing video? It opens the camera now, so a rescued clip can only come back in through Freestyle Session.
- **Next:** the endless "Loading…", then the offline clips (save each clip when first opened is the suggested way).

## 2026-08-29 — project started

A local-first PWA to train for an upcoming dance event: browse a gallery of old dance-move
clips, watch them on loop, track each move's status (Not Started / In Progress / Ready,
Ready sinks to the bottom), and attach new practice-session clips to each move. Also create
brand-new move entries for new ideas.

Decisions:
- Fully offline, no backend — all state in IndexedDB (Dexie). Multi-device only via manual
  JSON export/import.
- The 28 existing clips are bundled: `scripts/prepare-clips.mjs` converts `Dance Moves/`
  (gitignored originals) to `public/clips/` and the app seeds one move per clip on first run.
- Stack: React + Vite + TypeScript + vite-plugin-pwa.
- `public/clips/` (~207 MB of committed video) is tracked so the deployed app is
  self-contained — revisit if the repo gets unwieldy (Git LFS or a CDN).

Verified in-browser: gallery, seeding, video playback, status change + reorder. Camera
recording and backup import not runtime-tested (need a real device / camera).

## 2026-09-16 — silent failures, and the quota theory that wasn't

Investigated a report that practice clips, then notes, then the whole app stopped
working. The leading hypothesis was storage quota exhaustion, and it was wrong:
loading six ~5 MB clips (matching the reported 15-second recordings) used 31.5 MB
against a 2.15 GB quota — 1.5%. Rejected the follow-on suggestion of moving clips to
a backend, since the confirmed bug is a controlled-input race that a network
round-trip makes strictly slower, at the cost of the offline-first design. Also ruled
out the Pages base path (the workflow does set `VITE_BASE`) and missing clips in the
deploy (all 57 files are committed).

The one confirmed root cause: notes and the move name wrote to IndexedDB on every
keystroke while their `value` came back from a `useLiveQuery`, so each re-render
clobbered anything typed since the last completed read. Measured 62 characters typed,
1 saved; after the debounce/local-state fix, 62/62.

Clip-saving via the camera and the original blank page are still unexplained. Neither
was reproducible here — there is no camera in this environment, and forcing the read
failure didn't work because Dexie holds the connection open against
`deleteDatabase`. Rather than keep generating hypotheses, the deliberate choice was
to make failures self-reporting (ErrorBoundary + a `guard()` wrapper on every write),
since the app previously discarded every error it produced. Next occurrence should
name itself.

## 2026-09-16 — Practice timer, and dropping the offline toggle

`setTimeout` was rejected for the 5-minute chime: mobile throttles background timers,
so the sound would land late or not at all. The chime is instead scheduled on the
audio clock (`osc.start(ctx.currentTime + 300)`), which the audio thread drives
independently of JS timers, with a wake lock to keep the page from being backgrounded
in the first place. Because iOS suspends a hidden `AudioContext` — and a suspended
context's scheduled events don't fire on time — there is also a tick/`visibilitychange`
fallback that replays the chime on return. Timer state is deliberately component-local,
not in Dexie: nothing asks for it to survive a reload.

Verified with a patched `OscillatorNode.prototype.start` in the browser: context
running after the tap, three beeps scheduled at the end timestamp, and the fallback
firing exactly once after a forced `ctx.suspend()`. Still unverified: whether the chime
is *audible* on the phone, and behaviour under a real screen lock (only `ctx.suspend()`
was simulated). That is the thing to check first if it misbehaves.

The per-move "Available offline" toggle is gone, but the Workbox `clip-videos`
runtime cache stays — that rule is what makes clips play at all on repeat visits, and
removing it would have broken offline playback rather than simplifying it. `clipUrl`
moved from the deleted `src/offline.ts` to `App.tsx`; it was never offline-specific.

## 2026-09-22 — The clip-saving freeze names itself (partly)

The failure the last entry left open finally produced evidence: "Saving…" stuck
forever, then the gallery stuck on "Loading…". Both are one mechanism — a closed or
blocked IndexedDB connection leaves Dexie operations *pending forever*, neither
resolving nor rejecting. That defeats the `guard()` wrapper added last time, which
only catches rejections, and it defeats `useLiveQuery`, which signals "loading" and
"wedged" identically by staying `undefined`. The self-reporting built last session
was structurally unable to see this class of failure.

Auto-reopening on Dexie's `close` event was tried and then bounded to a single
attempt: Dexie fires `close` when it closes the connection itself, so an
unconditional reopen can cycle close → open → blocked → close on exactly the device
already in trouble. It is also near-useless — reopening does not revive live queries
that were pending when the connection died. The load-bearing fix is the 5s
`useStalled` timeout that turns an eternal "Loading…" into a Reload button; the
reopen is a courtesy.

Root cause is *still* unknown: connection death (another tab, storage reclaim) versus
a large blob write hitting quota trouble. Not distinguishable from source, and not
reproducible here — no camera, and it needs a real phone under real storage pressure.
So a failed save now appends `db open/closed, storage NMB used of NMB` to the toast.
That string on the next occurrence is what settles it.

Left unfixed deliberately: `ClipRecorder`'s camera effect stops all stream tracks on
cleanup, so if that runs while `MediaRecorder` is flushing its last chunk, `onstop`
can yield a *truncated* blob. The `size === 0` guard catches empty, not short. It is
a separate bug from the freeze and was not what was reported.

## 2026-09-23 — Battle round mode

The first design sketched for this was a cueing engine — timed callouts pushing one
Ready move at a time, with landed/skipped tracked per round into a new Dexie table.
Joe cut all of it: what he wants is the existing gallery, a timer, and tapping off the
thumbnails of moves he actually hit. So there is no `rounds` table, no schema version
bump, and no change to the backup format. Session state is plain React state.

That choice has a consequence worth naming: the session dies on navigating back to
the gallery, not just on reload. It falls out of "reset on reload" and was accepted
knowingly; if it turns out to be annoying in practice, the fix is a module-level Set
rather than `useState`.

The timer logic moved out of `PracticeTimer` into `useCountdown` instead of being
copied. That code is subtler than it looks — audio has to be unlocked inside the tap
gesture, a chime pre-scheduled on a context that got suspended never sounded and has
to be replayed on the next tick, and the readout recomputes from an end timestamp
because background throttling skips intervals. A second hand-maintained copy would
have drifted.

A "Done (n)" strip that taps to restore was added unprompted: tapping happens
mid-freestyle on a phone, and without it a fat-fingered tap costs the whole session.

Untested beyond `tsc --noEmit` and a clean build. The countdown, the chime, and
whether the 5-minute timer still behaves identically after the extraction all need a
real phone — this profile has no Ready moves, and `HashRouter` means a curl against
`/` never exercises `/battle` at all.

## 2026-09-26 — Main clip swap, in-app thumbnails, swipe between moves

The captured still lives in a new `still` field (a JPEG data URL, ~480px wide), not
`poster`: `seed.ts` rewrites `poster` for seed moves from the index on every launch, and
a `Blob` on the move row would have exported as `{}` because `backup.ts` stringifies
moves directly. `mainClipId` leaves `seedClip` intact so the original is always
restorable, and a deleted main clip just stops matching rather than being cleaned up.

`MoveDetail` is now keyed by id under a small route wrapper. Without that, a debounced
name/notes edit pending at swipe time would have been committed to the *next* move.
Swipes starting on a video are ignored only in the bottom 56px (the scrub bar) — the
first cut ignored the whole element, which on a phone is most of the visible screen.

Unverified: frame capture itself. The automation Chrome tab stays `hidden` and never
loads any `<video>`, so only the error path ("no frame loaded yet") and everything
downstream of a stored still were exercised. Swipe feel and iOS canvas capture need
the phone. Known and accepted: marking a move Ready sinks it, so the next swipe from it
goes into the Ready group rather than to its old neighbour.

## 2026-09-28 — Play-once clips, discard while recording

Discard is only offered mid-recording; "Stop & save" still saves immediately. A review-then-save/discard step after stopping was considered and left out to keep the flow minimal — revisit if accidental saves become a nuisance.

## 2026-11-09 — Sessions mode, 14 new clips, frame-picker thumbnails

**New clips.** 14 Pixel exports (13 HEVC) added as Move 29–42. `prepare-clips.mjs` now
skips outputs that already exist (re-running it used to rewrite all 208MB) and caps
re-encodes at 1280px on the long side: +36MB total. `seed.ts` used to seed only an empty
database, so the phone would never have seen them; it now adds any index clip the device
hasn't been offered (`meta.seededClips`), with the first release's 28 clips hard-coded as
already offered so a deleted seed move doesn't come back. Verified against a simulated
v1 phone DB (27 seed moves, one deleted, one user move): exactly 14 added, deleted one
stays gone, sorted after the existing moves, no change on reload.

**Sessions.** Record (camera, 30-min cap, wake lock held) or upload a long freestyle,
mark start/end on the player, cut. No in-browser way to slice MP4/WebM short of shipping
ffmpeg.wasm (offline app, 4MB precache cap), so the cut is a real-time replay through
`captureStream()` + `MediaRecorder`: a 5–30s move costs that many seconds. Sessions purge
7 days after recording. Left out on purpose: markers while recording, notes, history.

**Thumbnails.** "Set as thumbnail" (play, pause, tap) replaced by "Choose thumbnail": a
slider + frame-step picker, shared with the cut flow.

**Bug found on the way:** `guard()` returns `undefined` both on failure and on success of a
void op, so "Delete move" never navigated back and "Thumbnail saved ✓" never showed. Call
sites now resolve to `true`.

Verified in desktop Chrome (this time the automation tab did decode video): picker sets a
still; cut of a 3.5s range → 3.54s MP4 → new move with main clip + still. Unverified on the
phone: long camera recording (memory, wake lock), cutting on Android Chrome, and whether
`ensureDuration` makes a long WebM session scrubbable.

## 2026-11-10 — Session recording is video-only

Recording a session paused SoundCloud on the phone: `getUserMedia` with `audio: true` puts
the phone in a call-style audio mode, and no web API keeps other apps' playback going while
a page holds the mic (the native camera app is exempt). Choice was silent in-app recording
vs. telling the user to record in the camera app and upload; they picked silent. Practice
clips on move pages still take the mic. Unverified on the phone: whether a video-only
stream alone also interrupts playback; if it does, the upload route is the fallback.

## 2026-11-21 — Storage readout and lower-quality sessions

The session list got slow on the phone after about a dozen 10–20 minute recordings and
recovered once old ones were deleted. The list query was already keys-only and can't
scale with session count, so the working theory is storage pressure: unset MediaRecorder
bitrate × a week of long sessions ≈ several GB. That theory is unconfirmed — hence a
readout on the Sessions page rather than a guessed fix. It shows the whole origin's
`storage.estimate()`, not a per-session sum, to avoid loading session rows or adding a
size field + schema bump. Warning thresholds (2 GB, or 80% of quota) are a judgement call;
quota alone would never fire on a phone. Session recordings now request 1.5 Mbps.

Unverified: whether the phone's encoder honours `videoBitsPerSecond` (check: storage
growth ÷ minutes recorded should be ~11 MB/min), and the warning rendering itself — the
Chrome extension disconnected while seeding 2.1 GB of dummy sessions, so only the
readout (at 0 MB) was seen. That seeding may have left dummy `fake-*` sessions in this
desktop Chrome's localhost:5173 IndexedDB.

## 2026-11-21 — Starred sessions, jump-to-end, video-only everywhere

Session stars live in their own `sessionFavorites` table (schema v3), not as a field on
the session row: Dexie's `update` reads and rewrites the whole row, so a `favorite` flag
would re-copy a ~200 MB blob on every tap. The purge reads keys only and subtracts the
starred ids. "Jump to last 30s" stays disabled until `ensureDuration` finishes, because
that function ends by seeking to 0 and would undo an early jump. The camera no longer
takes the mic anywhere, and `cutSegment` records only the video track. Uploaded files
that already have sound are still stored with it. None of this has been tried on the
phone yet.

## 2026-11-22 — Smoke check on the built app

`npm run check` builds, then `scripts/smoke.mjs` confirms dist/ is complete.
That means the page's assets, the manifest and icons, the service worker, and
every clip and poster in `clips/index.json`. It was chosen over unit tests
because the bugs that have cost time here were phone-only (camera, storage,
audio), which no local test reaches. A missing file is the one phone failure
this machine can catch. Confirmed it fails when a clip is removed.

## 2026-11-28 — Progress calendar

Goal for the month is workshopping moves rather than only freestyling, so the page is
built for "was there any blue this week?". Colour blending (session + clip = purple)
was the first idea and was dropped for split dots, because a blend hides whether
training happened at all. Progress reads its own `activity` log rather than counting
clips and sessions directly: sessions are purged after 7 days, and a deleted clip
shouldn't erase a day. Cut-from-session clips are deliberately not training, since
counting them would let a week of pure freestyle look like workshopping. The 5-minute
practice timer was considered as a signal and left out (not asked for). Battle rounds
only count when the timer runs out. Uploads use upload time, not the file's date —
`File.lastModified` could fix that but is unreliable, so it's the user's call.

## 2026-12-05 — Clip-save freeze recurs; the diagnostic string arrives

The phone hit the freeze again while saving a practice clip from the move page:
"Saving…" stuck, then after 30s the timeout toast read `db open, storage 265MB used
of 2147MB`. This is the string the 2026-09-22 entry was waiting for, and it rules
out both of that entry's suspects. The connection was open, so it wasn't a closed or
blocked database, and the app was at 12% of its quota, so it wasn't quota
exhaustion.

The user's theory is that the phone itself was nearly out of free space. They have
since cleared a lot. That fits a write that is slow rather than dead, but the toast
can't confirm it. 2147MB is exactly 2 GiB, and the 2026-09-16 desktop test showed the
same 2.15 GB quota, so the quota figure does not reflect the phone's free space.
(An earlier reply in this session wrongly read it as a free-space measure.)

Not yet checked: whether the clip finished saving in the background after the
timeout. Follow-up: if it happens again with plenty of free space on the phone,
storage is ruled out. Next would be timing the write itself, or checking whether the
blob from `ClipRecorder` is unusually large. No code changed.

## 2026-12-05 — Progress counts minutes; gallery newest first

The calendar now shades by minutes. Training clips are counted by video length even
though that makes clip-only days look light. The user chose that, plus having the move
page's practice timer log 5 training minutes when it runs out (reversing the
2026-11-28 call to leave the timer out). Lengths are measured after the save returns,
never inside it, because saves run under a 30s timeout and scanning a long WebM can be
slow. Entries logged before this have no length. Ones whose clip or session is still on
the device get measured once on launch, before the session purge. The rest stay
"length unknown" and keep a light dot rather than vanishing; the user chose that.
Backup import keeps lengths already on the device, so an older backup can't wipe them.
The 10/30-minute cut-offs were picked without data.
Measurement on the phone, especially for multi-hundred-MB sessions, is unverified. Also
noticed: on a brand-new browser the dev server seeds every move twice. React StrictMode
runs the launch effect twice in development only, so the phone build is unaffected. Left
alone.

## 2026-12-09 — Session lengths in the session list

Lengths come from the `session:<id>` activity entries that `addSession`/`fillMissingLengths`
already measure, read inside the list's live query so a new session's length appears when
`recordLength` finishes. Rejected: a duration field on the session row (any row update
rewrites the blob) and measuring on demand in the list (pulls blobs into a view built to
avoid them). Shown as "19 min" (shared `formatMinutes`, moved from Progress to `media.ts`)
rather than "18:42", which reads as a clock time next to the recording's date. Sessions on
the phone whose one-time measurement failed just show no length; not checked on the device.
Also offered: lengths on a move page's practice clips — not built, since clips cut from a
session were never measured and the player already shows length.

## 2026-12-12 — Muted playback, clip → new move, status grouping

Asked to "remove the remaining audio", the user chose muting every player over stripping
tracks. Stripping the 42 bundled clips would have grown the repo by ~240 MB. It would also
have needed new filenames, since phones keep `CacheFirst` copies forever. Practice clips
already on the phone could only be re-recorded in real time. The files still carry sound;
whether a muted player stops Android from pausing SoundCloud is unverified.

"Use as main" worked fine on desktop. The likely "not working" was that the only visible
change was a small grey label, with the switched video off-screen at the top and the
gallery card unchanged. It now scrolls up. The reported freeze wasn't reproduced. Move-page
writes now go through `boundedWrite` (timeout + storage diagnostics), which catches a hung
write but not a playback stall. "Make new move" moves rather than copies the clip (user's
choice), keeping its id so its training entry still counts. It rewrites the clip row, blob
included, like any Dexie update.

Progress already summed the timer and clip lengths, so nothing changed there.

The user reported work erased after switching apps and asked whether installing the PWA
would help. Nothing in the app resets on return, so the suspect is Android restarting the
page. Installing likely helps only if the home-screen shortcut re-opens the start page;
waiting on their answer.

Local port 5173 was held by a process not started this session; testing used 5181.

## 2026-12-20 — Relative Progress shading, oldest-first queue, clip expiry, stopwatch

Progress shading is relative per colour: each colour's longest day in the month shown is
the darkest. A single shared scale was the alternative, offered but not chosen. It would
make battle rounds (3 min each) always pale next to long sessions. The scale is linear on
purpose (no floor, no log), so a month with one session shows it darkest however short it
was. That is what "relative" means here, not a bug.

Not Started is now oldest first because the user treats it as a queue. In Progress and
Ready stay newest first.

Practice clips expire after 7 days, like sessions. "New move" never set a main clip, so a
blanket "keep only the main clip" rule would have stripped user-made moves of their only
video. A move with no main clip and no seed clip therefore keeps its newest clip. Making
the first clip the main one was the alternative; it would have kept a stale "First idea"
forever. Clips have no star; to keep one, make it main or its own move.

The practice timer became a stopwatch because the user steps out to the music app
mid-practice. Elapsed time comes from the wall clock. Chimes come from the 250 ms tick,
not booked ahead on the audio clock: a hidden page's AudioContext stops counting, so a
pre-booked chime would sound late by however long they were away. Chimes missed while
away are skipped, not played in a burst. The browser drops the screen wake lock whenever
the page is hidden, so the stopwatch asks again on return. `useCountdown` (battle round)
still asks only once, so after an app switch a battle round may let the screen lock;
untouched, since nobody asked. A run is lost if Android kills the page in the background.
Saving the start time to survive that wasn't built: stale runs would need a cut-off, and
the user said it didn't matter much.

Testing could not hide the automation tab (a new tab leaves it "visible"), so leaving the
app was simulated by overriding `visibilityState`, the AudioContext state and the wake
lock's `released`. Real phone behaviour is unverified.

## 2026-12-26 — Review, electro restyle, and recordings that survive a failed save

**Review.** Going through the app in a scripted browser turned up things reading the code
hadn't. The offline rule for bundled clips has never worked: video players ask for part of a
file, the server answers 206, and the cache rule only keeps 200s. The service worker also
reloads the page by itself after a release. The 2026-12-12 entry says nothing in the app
resets on return, so that is a second suspect for "work erased after switching apps", not a
proven one. Moving to Supabase or Firebase was considered and turned down: one person, one
phone, must work offline, nearly all of it video (Supabase's free 1 GB is about four long
sessions; Firebase file storage needs the paid plan). It would become worth it for a second
device or automatic backup, and then only for names, notes, statuses and history.

**Lost recordings.** Retry alone wasn't enough, because a stuck database only recovers with a
reload and a reload wipes anything in memory. Hence Save to phone, and holding the recording
outside the page so Back or a swipe can't drop it. A slow save is deliberately not treated as
failed: the write often still finishes, and retrying it would only queue behind the stuck one.
Saving to disk in pieces while recording, which would also survive Android closing the app,
was not built. The cause of the original freeze is still unknown.

**Look.** Slanted main buttons were tried twice, white and then magenta, and read as headings
both times; the slant was the problem, not the colour. White on magenta and pink on black were
both hard to read at button size. Bright pink buttons were passed over because pink means Ready.
