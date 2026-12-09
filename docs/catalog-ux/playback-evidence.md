# Playback reproduction evidence

Date: 2026-12-09. Environment: staging at https://freeflow-staging.up.railway.app/, catalog of 3
routines across 2 channels. Runner versions: Chromium 131.0.6778.33, Firefox 132.0, WebKit 18.2
(Playwright 1.49.1).

The reported start-stop-then-error sequence is an observation, not a root cause. This record
separates what was observed in real staging pages from the app-side defects that are visible in
the source. Direct-source playback on `youtube.com` is recorded only for the Chromium run.

## Reproduction matrix

| Routine | Channel | Source | Browser | Before click | After "Play video" | Symptom reproduced |
| --- | --- | --- | --- | --- | --- | --- |
| 10 min Morning Power Yoga Flow - Intermediate Morning Yoga | Yoga With Kassandra | https://www.youtube.com/watch?v=qUsVn9LRNOU | Chromium 131.0.6778.33 (staging, visible navigation) | No iframe, no video element, no embedded player | Media visibly starts at 0:00 / 11:03; iframe disappears after 5218 ms; `The video player could not start.` with `Retry playback` | Yes |
| 10 min Morning Power Yoga Flow - Intermediate Morning Yoga | Yoga With Kassandra | https://www.youtube.com/watch?v=qUsVn9LRNOU | Firefox 132.0 (Playwright against real staging pages, no stubs, no interception) | iframe before click false; no embedded player | Media started; iframe disappears after 5179 ms; same alert and `Retry playback`; iframe gone after error true | Yes |
| 10 min Morning Power Yoga Flow - Intermediate Morning Yoga | Yoga With Kassandra | https://www.youtube.com/watch?v=qUsVn9LRNOU | WebKit 18.2: existing CI Playwright WebKit run with a stubbed player (not real-source evidence) | n/a: stubbed never-ready player | Existing `tests/e2e/routine-playback.spec.ts` playback cases passed against the same build | Not measured for the real source |
| Yoga For the Winter Blues - Yoga for Depression | Yoga With Adriene | https://www.youtube.com/watch?v=7z6nRakUcWs | Chromium 131.0.6778.33 (staging, visible navigation) | No iframe, no video element, no embedded player | Media visibly starts at 0:00 / 30:20; iframe disappears after 5181 ms; same error and `Retry playback` | Yes |
| Yoga For the Winter Blues - Yoga for Depression | Yoga With Adriene | https://www.youtube.com/watch?v=7z6nRakUcWs | Firefox 132.0 (Playwright against real staging pages, no stubs, no interception) | iframe before click false; no embedded player | Media started; iframe disappears after 5238 ms; same alert and `Retry playback`; iframe gone after error true | Yes |
| Yoga For the Winter Blues - Yoga for Depression | Yoga With Adriene | https://www.youtube.com/watch?v=7z6nRakUcWs | WebKit 18.2: existing CI Playwright WebKit run with a stubbed player (not real-source evidence) | n/a: stubbed never-ready player | Existing `tests/e2e/routine-playback.spec.ts` playback cases passed against the same build | Not measured for the real source |

The WebKit column is the existing CI run 48374565791
(https://github.com/jjjame/freeflow/actions/runs/48374565791), e2e job 148555684683 on feature
head 85baf84. It ran with a stubbed never-ready player, so it is not real-source evidence. The host
cannot launch WebKit locally because libraries are missing, so no real-source WebKit staging
attempt exists.

## Observations

Before the facade click, no iframe, no video element and no embedded player exists on either
detail page.

In Chromium, the iframe src after the click was
`https://www.youtube-nocookie.com/embed/qUsVn9LRNOU?enablejsapi=1&autoplay=1` for routine A and
`https://www.youtube-nocookie.com/embed/7z6nRakUcWs?enablejsapi=1&autoplay=1` for routine B. In
both cases media visibly started, then the iframe disappeared and the app showed
`The video player could not start.` with a `Retry playback` control.

In Firefox against the real staging pages, both routines showed the same iframe src pattern,
media started, the iframe disappeared after about five seconds, and the same alert and
`Retry playback` appeared. The reported symptom reproduced in both Chromium and Firefox for both
routines.

Direct `youtube.com` playback was observed in the Chromium run only: both sources load and play
pre-roll media on `youtube.com` with no unavailable, private or player-error message. No separate
real-source Firefox direct-YouTube run was performed.

The error appears about 5.2 seconds after the click with no player error message. This matches
the app's five-second `setTimeout` in `play()`; it is recorded as the observed fixed-timeout
behaviour, not as a proven root cause. The embed URL always carries `autoplay=1`; the observer
saw it in the iframe src.

After the attempts, the catalog home still loads with 3 routines and 2 channels, routine detail
still renders, and `/daily` shows "No daily routine is available right now." with no error page.

## Definite app-side defects

These defects are visible in the source and are independent of the unproven root cause.

- `buildEmbedUrl` always appends `autoplay=1` and sends no `origin`
  (`src/lib/player.ts:41-43`).
- `play()` starts a five-second timer that unconditionally sets the error state and removes the
  iframe (`src/routes/routines/[id]/+page.svelte:36-44`).
- Only one `{ event: 'listening' }` handshake is sent on iframe load, and player messages are
  accepted only from `https://www.youtube-nocookie.com`
  (`src/routes/routines/[id]/+page.svelte:55-60`, `src/lib/player.ts:12,19-33`).

## Pre-fix browser tests that asserted the wrong timeout behaviour

The pre-fix suite contained these tests in `tests/e2e/routine-playback.spec.ts`, which asserted
the timeout error that ticket 03 replaced:

- `shows a bounded playback error when the player does not load`
- `shows a bounded error when the player reports ready but never starts playing`

## Fix

Ticket 03 (`#80`, https://github.com/jjjame/freeflow/issues/80) owns the playback fix and the
corresponding behaviour documentation update.

## After fix

App-side after result. The locked Playwright suite defines and asserts the following app-side
behaviour with a stubbed player, and the Chromium, Firefox and WebKit projects run in CI on the
merge commit. This record claims no real-source after result, no staging run and no local browser
run for the fix.

- Before the facade click the routine page still renders no iframe and makes no YouTube request.
- After the click the embed URL carries `enablejsapi=1`, `origin` equal to the canonical app origin
  (`http://127.0.0.1:4173` in the e2e run) and `playsinline=1`, and it carries no `autoplay`
  parameter. The stubbed suite does not observe media start; media-start behaviour is exercised
  only by the real-source staging record.
- The fixed five-second timeout is removed. A never-ready player and a ready-but-idle player stay
  in the player area with no timeout error; the never-ready player shows a visible loading status
  and keeps the source link.
- Player error 101 and 150 show an embedding-blocked explanation that directs the visitor to
  YouTube, with the routine metadata, the "View original on YouTube" source link and a Retry
  action remaining visible.
- Player errors 2, 5, 100 and unknown codes show the mapped "The video player could not start."
  error with Retry, the routine metadata and the source link.
- Retry returns to loading, reinitialises the player without an autoplay parameter and does not
  reload the page.
- The source-unavailable lifecycle is unchanged and a client-only playback failure changes neither
  publication nor source status.
