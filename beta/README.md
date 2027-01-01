# Offline Tape Player (Beta)

> English | [Русский](README.RU.md) · [Stable](../README.md) | **Beta**

Zero-build offline PWA audio player for long mixes, podcasts, and local folders. Open [`../index.html`](../index.html) *(routes to the last selected version)*, [`../stable/index.html`](../stable/index.html) *(Stable)*, or [`index.html`](index.html) *(Beta)*, pick a mode, and drop a folder (`.opus`, `.ogg`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.aac`; audio-only `.mp4`, `.m4v`, `.mov`, `.webm`). Switch versions on the folder screen or in **Player Info**.

The experimental [plusminus calculator](../mini-apps/plusminus.html) opens as a full-screen mini-app from the folder screen or **Player Info**. Closing it returns to the player without reloading; its state remains until the player page is reloaded. It can also be opened independently.
Entering digits plays a quiet mechanical tick when Web Audio is available.
Pull down or click the lever on the right to draw a random number from 100 to 999; it replaces the current entry or supplies the next operand.

The calculator displays magnitudes from 2 to below 10 as the nearest simple fraction (halves, thirds, quarters or fifths), marking rounded values with `≈`. Calculations retain the unrounded value; tap the display for the classic view.
Percentages in the compact view are rounded to whole percent; small values may appear as `≈0%`.
Large compact values round the lower unit to a whole number (for example, `22M223k`); the classic view retains the unrounded value.
Swipe up on `0` (or press `^`) for powers. On the empty display, enter `+10%` using a `+` swipe or key, then use `^ 3 =` to get approximately `+33%`; multiplying by the initial amount uses the full result. A leading `−` similarly enters a reduction.

[ether](../mini-apps/ether.html) records direct HTTPS MP3 streams from an M3U file, an M3U URL, or a stream URL into browser storage. The station must permit cross-origin access; HLS is not supported. Select one or more stations and set a shared size limit for the batch. Streams are saved without transcoding, at the bitrate provided by the station. Each stream can be stopped separately; saved recordings can be previewed, deleted, or exported as a ZIP. A new recording is appended to the most recently updated recording with the same URL; existing duplicates remain separate. Legacy recordings without a URL are matched by name only when both the station and recording are unambiguous; the URL is saved when recording resumes. Concatenation does not guarantee compatible MP3 data. The limit applies to new data in one batch; reaching it stops all streams. Browser background suspension, storage limits and eviction can interrupt or remove recordings; download important recordings. Stream recording continues when the mini-app is closed only while the browser keeps its page running.
**Clear Ether storage** permanently deletes all Ether recordings after confirmation, without touching other player data. It is unavailable while recording in the current window and can interrupt recording in other tabs.
Ether checks each stream before listing it and shows inaccessible or unsupported stations separately. The check opens a short-lived connection; access can still change before recording.
Paste an HTTPS source into Ether or anywhere in the player to open it in Ether; the player still handles session and preferences links as before. Ether identifies M3U versus MP3 from the server response, and accepts M3U files or source links dropped anywhere in its window. Other HTTPS links pasted in the player also open Ether and may be rejected as unsupported; servers must permit CORS.
Hold the ether icon in the launcher, or use the player button above the Ether recordings, to open recordings as a player library without selecting a folder. This replaces the current playlist and enables Radio mode; opening a folder switches back. A recording still in progress opens as a snapshot of the audio saved so far.
The button inside Ether opens all recordings but activates only the checked recordings for playback; the rest can be activated in the player. Select at least one recording first. Holding the launcher icon keeps the player's saved selection.
The play button beside a recording toggles its preview between play and pause. Playing a preview in embedded Ether pauses the main player. Pausing or ending the preview resumes it only if it was playing beforehand; starting the player manually stops the preview.
While a recording is in progress, its play button opens the live stream in a separate connection, even before audio has been saved. Pausing the preview does not stop recording; resuming reconnects to the live stream.
When the browser isolates storage between local files, open Ether inside the player to access its recordings; a standalone Ether page may not be able to transfer its selection or recordings to the player. Embedded ZIP export uses the player session and background.
When a station supports ICY metadata and permits the `Icy-MetaData` request header and exposes `icy-metaint` through CORS, Ether saves track titles alongside the recording. It generates `_about.md` when opening recordings in the player or exporting a ZIP; timestamps are approximate (based on byte position and measured file duration), especially for variable-bitrate streams. Stations without accessible metadata continue recording normally, without titles. Earlier recordings cannot recover missing titles.
The station and recording list uses one checkbox per row for recording and ZIP selection. A station is paired by URL with its most recently updated recording; older duplicates and recordings outside the current playlist remain separate rows. Repeated URLs in a playlist are shown once. Initially all recordings are selected; loading a playlist or stream selects only its stations and matching recordings, and other recordings can be selected manually. The ZIP button exports checked, finished recordings, a `_state.b64` for the selected tracks, and the custom background image from browser storage if present. Individual file download is not offered.
The record button also appends to checked recordings using their saved stream URLs, even without loading a source. Each checked recording is appended separately, including recordings with the same URL. An older recording without a saved URL needs its matching source loaded first; otherwise recording is not started.
Completed recordings show the duration read from audio metadata, as in the player; a dash indicates unavailable metadata. The shared session limit defaults to 20 MB and the chosen value is saved for future sessions. During recording, after at least 20 seconds of received data from each active station, the session shows an approximate time remaining and unlocks the limit slider; moving it immediately recalculates the estimate. Lowering the limit to the amount already written stops all streams. A chunk already being saved can exceed the lowered limit by up to 1 MiB. The estimate uses recent incoming data rates and can change with buffering, network conditions, or stations stopping; it is not an audio-duration measurement. A high-rate batch can reach its limit before the estimate is ready. The recording date and status are available on hover.
Ether keeps the last three M3U playlists (including their contents) and ten direct stream URLs in IndexedDB. Open or remove them from the recent-source lists; reopening a playlist uses its saved contents and checks the stations again. Clearing recordings does not delete source history; saved URLs may contain private tokens.
Source history now shares the recordings database in a separate store. Existing history is copied once from the previous database, which remains untouched as a backup. Close older Ether tabs and reload if they block the storage upgrade; changes made in old versions after migration are not imported.
Only sources with an accessible MP3 stream are added to history. Recent direct streams are rechecked when Ether opens; temporarily unavailable links are hidden until the next check, not deleted. Older unfiltered M3U copies are checked and cleaned once when Ether opens online. Saved M3U playlists contain only stations that passed the latest check; links unavailable at that time are removed from the saved copy.

Hold the player's **i** button to open Player Info, with shortcuts to rooms and tools.

<p align="center">
  <img src="https://github.com/user-attachments/assets/c9f6cbab-da97-421c-b43e-5d2aef243f2e" alt="Offline Tape Player demo" width="360"><br>
  <sub>Cassette deck UI</sub>
</p>

## Modes

- **Normal** — Remembers each track's position like a cassette.
- **Radio** — Loops & advances position by `(now - ts) % duration` with HTTP `Date` clock sync *(interactive `±50ms` offset stepper on drift toast — hover seek bar to open anytime, saved in `tape_prefs`)*. Auto-enables **Loop**; pausing keeps Radio active and resumes at the live drifted position *(exits on Radio toggle or manual seek)*.
- **Random+** — Jumps to a random position in each track (`1s`..`duration - 300s`). Auto-enables **Shuffle** (disables it when leaving Random+).

## Controls & Gestures

| Control | Click | Hold (`280ms`) |
| --- | --- | --- |
| **Play / Pause** | Play / Pause *(soft fade)* | Speed (`Slower / Normal / Faster`) |
| **Prev / Next** | Previous / Next track | Scrub `±5s` → `±15s` *(audio preview while paused)* |
| **Cassette Deck** | Click deck: toggle **Clean Mode** *(hides track title, time labels & hover tooltips except tape-arc track title; hover deck or switch track to peek)* · Left reel: toggle analog clock *(swipe up: toggle Meditation; click clock: reveals both crown & pusher *(or tap/drag the hidden 3-o'clock / 2-o'clock zones directly to reveal only that control)* · crown timer `1–60m` *(tap idle crown: one-hand clock)* + **2-o'clock chronograph pusher** for segmented elapsed interval hands — tap to start / peek exact elapsed time, drag up/up-left *(or scroll up)* when off to backdate `-10..60m` with live CCW preview, 2× tap to reset/turn off, hold to open Presence; 6×10m on the minute hand during the first hour of each 24h cycle while the hour hand stays solid & dim, then after 1h they swap to 3×1h on the hour hand (rounded to the nearest hour, 3h cycles) with a solid & dim minute hand; both active timer and elapsed interval are saved in `tape_watch`; pause while dragging crown to toggle presets ↔ `1m` steps, or `Shift+scroll` for `1m`; optional `+ note` toast adds up to 60-char TTS voice reminder with `10s` input timeout, editable via clock click while running, bookmarkable next to `edit` (max 5 saved, hold/swipe up on toast to pick or delete), trash button clears current reminder, spoken after chime & shown in notification, timer dot click takes priority over week calendar arc · hold clock: 4–6s Meditation, hides player · swipe clock/cat in any direction: 2D **EQ pad**: `X` Warm ↔ Bright, `Y` Bass −/+, center snaps to Flat)* · Right reel: open Obsidian note *(double-click: set/edit note; hold: open Jam Mode; swipe up: toggle compact Presence counter in clock slot *(swipe ↑/↓ on dial: columns ↔ stats, 2× ↓ on columns: reset; hold dial: fullscreen; background taps also count)*)* · Seek bar: hover shows timestamp · **Swipe up**: open full-height playlist · **Swipe down**: toggle Minimal view | Hold left reel: toggle current-week arc *(with clock on; shows today's day on enable or on arc tap)* · Hold right reel: open Jam Mode *(double-click: set Obsidian note & heading)* |
| **Track Title** | Toggle **Clean Mode** *(Cassette)* | Copy title |
| **Current Time** | Toggle `%` ↔ `MM:SS` | Session QR, `#s=` link, prepare then download `.zip` *(full folder or active-only toggle, fresh `_state.b64` + `_about.md`)* |
| **Duration** | Toggle `1h20m` ↔ `01:20:00` | Toggle track **Loop (`↻`)** |
| **Outer Tape Arc** | Switch track *(re-click in Random+: random seek)* · **Swipe up**: full-height playlist · **Swipe down**: toggle Minimal view | Open compact playlist |
| **Background** | Close open playlist / Show clock *(10 rhythmic taps → `♥ BPM` pulse meter, ~±1–2 BPM)* · **Right-click / 2-finger tap**: toggle all ambient sounds off/on *(restores last mix or white noise)* · **Swipe left/right** *(also on start screen)*: dynamic app color scheme for the session *(luminance-matched hue spectrum, interactive grayscale dimming scale, last color & OLED black mode saved in `tape_prefs`, plus custom/folder image swatches; overscroll past the right edge reveals hidden **Warm Lamp** ambient nightlight (dims smoothly with Sleep Timer down to dark and releases screen Wake Lock on Sleep Timer / Meditation / background); left edge resets; smoothly fades to black during Meditation)* | Toggle ambient sound *(soft fade; drag up/down: volume)*. Left third purr *(shows animated cat in clock slot; click cat → clock, double-click clock → cat)*, center white noise, right third fire *(synthesized locally, can play together)*. |
| **About (`i`)** | Toggle `_about.md` | Open **Player Info** *(center icon buttons: **Hotkeys/Gestures** 4-column guide, **App QR** with **Share session** button; bottom-left: **Jam Mode**, **Meditation** & **Presence**; bottom-right: `beta → stable` switcher & **GitHub**)* |
| **Folder** | Pick folder | Save `_state.b64` |
| **Bottom Bar** | Toggle **Cassette ↔ Minimal view** *(closes open sheet first)* · **Double-click**: hide player & buttons *(click to show)* | Hold center: toggle chime *(half-hour clock + 3/5-note fade chime + `Away` toast after 15m+)* · Hold edge: Stopwatch · Drag ↔: Sleep Timer `15m / 30m / End` · **Swipe ↑/↓**: show / hide clock & cat *(remembers cat on restore; ↑ again: toggle calendar)* |
| **Shuffle** | Toggle shuffle | — |
| **Mode** | Toggle **Radio** | Toggle **Random+** |
| **Volume Rail** | Drag / scroll (`±5%`) / arrows | Hold: cycle **Spatial Audio** (`Off → Speakers → Headphones → Vocal Cut`) *(when Spatial is Off or Vocal Cut, hold + drag left/right: L/R **Balance**; Vocal Cut filters center-panned vocals out of the Mid in `200 Hz–6 kHz` (LR4 Mid/Side), keeping Side, bass, kick and air — needs a stereo track)* |

**Playlist:** swipe up on player/arc for full height, hold arc for compact · header bar: click to expand, hold to hide, swipe up/down · active track count toggles all *(current track stays active)* · eye hides inactive *(shown only when needed)* · broom clears session *(2-step; hold `800ms`: hard reset — clears `localStorage`, SW & cache, reloads)* · click active row to seek.

**Minimal view:** hides the cassette deck; track title appears as a toast on track switch or player click (which also pins/unpins time labels). An **Update** button appears automatically when a new PWA version is ready.

**Toast recall:** important notices (`Away`, timer reminders, session/folder warnings, playback/image errors) keep a short recent history — press `T` *(again while open to step back)* or tap the subtle breathing recall dot on touch devices *(shown for `30s`, also surfaces on return after missed background reminders; suppressed in Meditation/Zen Mode)* to replay with an age prefix (e.g. `10m ago: Away · 25m`). Ephemeral toasts (volume, track title, `Timer: Off`) are ignored.

**Mobile Bluetooth ambient:** on mobile with ambient sound active, pausing from UI or headset/lockscreen keeps ambient running smoothly via a silent keepalive stream (2nd **Pause** pauses ambient too); **Next/Previous track** stops keepalive and resumes the current music track without skipping (if ambient was also paused, keeps ambient off). Enabling **Chime** also keeps this silent stream active on pause even with ambient off (so half-hour chimes don't sleep in background), and headset **Play/Pause** toggles your last ambient mix (or white noise by default) on/off.

## TTS Reader

On the launcher or in Player Info, tap **TTS** to read text from the clipboard. Hold **TTS** (or use `Shift+Enter` when it is focused) to paste or type text in a dialog. In the text field, `Shift+Enter` starts reading; `Enter` inserts a new line. Tap outside the dialog or press `Esc` to close it. Clipboard access depends on browser permissions and a secure context; the dialog works when direct access is unavailable.

On desktop, you can also paste plain/Markdown text with `Cmd/Ctrl+V`. Mobile browsers may suspend `speechSynthesis` in the background, so background reading is not guaranteed.

- **Text Cleanup:** Markdown formatting, bare URLs, and long code blocks are stripped; sentences are split safely for browser `speechSynthesis`.
- **Smooth Audio Crossfade:** TTS starts immediately inside the music; music ducks softly after a short lead-in and swells back immediately on pause/stop while speech finishes its current word boundary.
- **Controls & Clean Mode:** compact pill toast with sentence counter, rate cycle (`1× → 1.2× → 1.4× → 0.85×`), `‹`, inline SVG play/pause, `›`, and `×` (`Esc` stops). In Clean Mode the phrase text collapses smoothly in-place.
- **Interruptions & Priority:** half-hour chimes auto-suspend and resume TTS on the same sentence; clock timer alarms pause TTS and restore the paused toast when dismissed. Session links/hashes (`#s=...` or base64url) always keep priority and still open the session prompt.

## Jam Mode

Procedural Web Audio play-along mode built around an event-driven circular **X/Y** pad styled after the EQ dotted trackball sphere (`Canvas`, no `requestAnimationFrame` loop, no blur/shadow filters). Active layers (drums + bass + Hammond accompaniment + a single 2–4 bar solo motif loop) are baked into one seamless `AudioBuffer` via **`OfflineAudioContext`** and looped natively via `AudioBufferSourceNode` (`loop = true`) so playback stays smooth and throttle-free in the background.

- **Open / Exit:** hold the right cassette reel, tap the Jam icon on the start screen, click **Jam Mode** in **Player Info**, open `#jam` *(opening from the start screen updates the hash)*, or press `Shift+J` *(smoothly fades main audio out/in, restoring it on exit)*. Click the bottom-left exit door button or press `Esc` to exit.
- **Solo Motif & Timbres (Radio Logic):** right orbital ring mirrors the left side with a **Next Motif / Random** button at bottom-right (`▶|` = curated mode: click or `M` cycles **12** handpan/kalimba/marimba motifs with a brief orbiting lamp dot showing motif position around the button; hold `350ms` or press `R` to toggle `⇄` **random melody** mode on/off, hiding the dot; auto-advances every **5 minutes**) and three radio solo instruments: **Glucophone**, **Xylophone**, and **Random Timbre** *(dice — generates a pleasant procedural percussion timbre; hold `350ms` or press `Shift+R` to reroll with dice animation)*. Tap an active instrument to turn solo off (or press `Shift+I`). The X/Y pad flashes softly on every solo note while visible.
- **X/Y Pad (Motif Corrector):**
  - **Y (vertical):** register / pitch shift in the current key (warmer & lower at bottom, airier & higher at top).
  - **X (horizontal):** motif density (sparse skeleton at left → full motif at right).
  - Releasing keeps the last shaping coordinates and swaps smoothly to the newly baked buffer (80ms phase-aligned crossfade). The first tap on the pad also starts **Shaker** drums, and 3+ rhythmic taps on the same spot set BPM. **Two-finger tap** (touch), **right-click** on the pad (desktop), or `F` toggles **Pad Float** — the cursor drifts smoothly across the pad once per bar (visual glide pauses while hidden, while audio Pad Float continues gently every 3 bars / 12–24s in the background).
- **Rhythm Section, Chords & Output:** left orbital ring controls **Drums** (`Off → Shaker → Kick+Shaker → Beat`; hover/hold: groove `Straight / Syncopated / Triplet / Reggae`), **Bass** (`Drone / Groove / Octave`), and **Accompaniment** (Hammond organ — click cycles geometric chord presets `Off → ○ 1·6m·4·5 → □ 1·5·6m·4 → ◇ 4·3⁷·6m·2⁷ → ⬭ 4·5·6m·6m → Off`; hover/hold selects playing style `Pad / Pulse / Arp`; enabling Accompaniment or switching Key mid-loop waits cleanly for the start of the next loop cycle with a beat-synced pulsing indicator). A 4-segment arc along the outer bottom rim shows the chord loop (tap or hold any segment to replace from 8 chords: `1, 5, 6m, 4, 3⁷, 2⁷, 4m, 2m`), and a quiet `½ / 1` bar toggle appears beside the metronome tempo icon (`40–160` BPM) while chords are active. Bottom bar holds **Ambient** *(click: on/off; hover/hold: `Purr / White Noise / Fire`; hold any layer icon to drag its vertical volume slider)*, **Zen Mode** *(or `Z`; dims and blurs the backdrop, hides all controls leaving only the X/Y pad, enables meditative autopilot with slow 28s breathing low-pass filter, soft envelopes, longer reverb/delay, and organic rests; hold the pad for ~1.65s or press `Esc` to exit)*, and 3-mode **Spatial** button *(`Off → Speakers → Headphones`; hover on desktop or hold on mobile opens the interactive vertical master **Volume** slider, synced with player)*. Hold and pull down on the **Stop** button like a cord to set the **Sleep Timer** (`5m–45m`; pull back to top to cancel; circular progress ring winds clockwise from the bottom point like a spool and shrinks from where it stopped, with remaining minutes e.g. `30m` underneath; tap Stop to stop and clear the timer). Jam Mode opens in **Clean Mode** by default (hiding pad axis arrows and chord-arc labels); **two-finger tap** or **double-tap** background (plus **right-click** on desktop) or `N` toggles it. **Hold background** (`450ms`) or press `Shift+T` to toggle half-hour **Chime** on/off. Minimalist radial clock ticks (12 faint dial marks + hour & minute ticks) and the ghost session duration (`1m`, `45m`, `1h30m`, …) appear on the pad rim on **background tap** and **every 45 minutes** (clock ticks also appear on **half-hour Chime**), while 45 barely-noticeable sand grains fill clockwise around the pad from 12 o'clock (1 per minute, even in Clean Mode) and dissolve softly back to empty at each 45-minute mark. Clicking **Exit Jam** shows the session duration full-screen on a dark backdrop for ~1.8s before fading out smoothly (tap to skip). The player's **Sleep Timer** smoothly fades out Jam Mode on expiry.
- **Jam Hotkeys / Gestures Modal:** bottom-right button (or `.` / `/`) opens a centered modal (`Esc` closes modal first, then exits Jam Mode).

## Presence

Minimalist full-screen tap counter and live rhythm meter for pulling signal out of noise — whether it's footsteps, a pulse, or counting crows outside the window. Persists in `localStorage.tape_tapper` and auto-clears 24h after the first tap (or via manual double-tap reset).

- **Open / Exit:** swipe up on the right reel to show the compact dial-slot counter *(swipe ↑/↓ on the dial to switch columns ↔ stats, swipe ↓ twice on columns to reset; background taps also count while visible, pausing the 10-tap BPM meter; hold the dial to go fullscreen)*, hold the 2-o'clock chronograph pusher (`450ms`, even while hidden; leaves any running elapsed interval untouched), tap its icon on the start screen, click it in **Player Info**, open `#presence` *(aliases `#pres`, `#tapper`, `#counter`; opening from the start screen updates the hash, `#meditation` / `#med` opens Meditation)*, or press `Shift+P`. Click the bottom-left exit door button or press `Esc` to close.
- **Taps & Sound:** tap/click anywhere or `Space` increments the counter, plays an ascending note across a 2-octave pentatonic scale (`mod 10`, with a subtle haptic accent on each new ten), and advances vertical right-to-left decimal columns with no numeric digits (ones as 2×5 dots on the right; tens, hundreds, thousands, etc. appear progressively to the left as increasingly wide 2×5 rectangles). Calm stats — floored `/m`, `/h`, `/d` rates *(shown progressively by measurement span: `<1h: /m`, `1–2h: /h & /m`, `2–6h: /h`, `6h+: /d & /h`; exact up to `100`, then `>100..>900`, `>1k..>900k`, `>1m..>900m`)*, approximate average interval (`avg`: `<1s`, `~1m`, `1.5h`, …), and total measurement span — update strictly on tap (no idle decay or background timers) and start hidden; swipe up/down or press `S` to toggle. Press `Enter` or `↺` twice to reset.

## Shortcuts

> Letter shortcuts work in any keyboard layout. Press `.` or `/` to open the compact 4-column **Hotkeys** *(includes `Mouse & Gestures`)* / **Gestures** sheet. Use its header bar to expand (click or swipe up) or close it (hold or swipe down).

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Seek `±5s` |
| `↑` / `↓` | Previous / Next track |
| `Alt/Cmd` + `↑` / `↓` | Volume `±5%` |
| `M` | Mute / Unmute *(doesn't overwrite saved volume)* |
| `R` / `Shift+R` | Toggle **Radio** / **Random+** |
| `S` / `L` | Toggle **Shuffle** / **Loop** |
| `N` / `Shift+N` | Toggle ambient white noise / Toggle all ambient sounds |
| `A` / `Shift+A` | Cycle **Spatial Audio** (`Off → Speakers → Headphones → Vocal Cut`) / Toggle **Vocal Cut** |
| `E` | Toggle **EQ** *(Flat ↔ last non-zero)* |
| `C` / `Shift+C` | Toggle analog clock / current-week arc |
| `Shift+M` | Start / End **Meditation** *(also on start screen)* |
| `Shift+J` | Toggle **Jam Mode** |
| `Shift+P` | Toggle **Presence** *(also on start screen)* |
| `T` / `Shift+T` | Repeat important toast / Toggle chime |
| `W` / `Shift+W` | Clock elapsed interval / **Stopwatch** |
| `P` / `I` | Toggle **Playlist** / `_about.md` |
| `H` / `V` | Hide / Show player / Toggle **Cassette ↔ Minimal view** |
| `O` / `Shift+I` | Open **Obsidian** note / **Player Info** |
| `Enter` / `Shift+O` | Pick folder |
| `Shift+S` | Save `_state.b64` |
| `Shift+1` / `2` / `3` | Read clipboard with **TTS** / open **plusminus** / open **ether** |
| `Cmd/Ctrl+C` / `V` / `X` *(×2)* | Share QR & `#s=` link / Apply session *(or read pasted plain/Markdown text aloud via TTS)* / Clear session |
| `.` / `/` | Show 4-column Hotkeys / Gestures modal |
| `Esc` | Close popups & sheets / Show hidden player |

> **Inside Jam Mode:** `↑ / ↓` pitch center · `← / →` note density · `Alt+↑ / ↓` Jam volume · `Space` tap tempo / hold stop-resume · `Enter` / `P` stop/resume · `K` key · `I` / `Shift+I` instrument / solo on-off *(restores active set)* · `M` next motif · `R` / `Shift+R` random melody on/off / random timbre reroll · `D` / `Shift+D` drums · `G` groove · `S` bass · `Shift+N` ambient · `T` repeat important toast · `Shift+T` Chime · `Shift+S` Spatial · `A` / `Shift+A` accompaniment · `F` Pad Float · `N` Clean Mode · `Z` Zen Mode · `.` / `/` Jam hotkeys · `Esc` close modal / exit Jam.

## Folder Files (Optional)

- **`_state.b64` / `#s=<base64url>`** — Compact JSON `{ t, a?, ts, m? }` (`t` — track offsets keyed by 32-bit FNV-1a hashes, `a` — active track, `ts` — timestamp ms, `m` — base36 inactive bitmask). Stored as plain JSON in `localStorage.tape_init`; Base64URL is generated only for `#s=` links and `_state.b64`. Priority: `#s=` → `_state.b64` → `localStorage`. Direct folder write works in Chromium (`showDirectoryPicker`); other browsers download `_state.b64`.
- **`_about.md`** — Collapsible `#`–`###` notes; auto-opens the heading matching the active track filename (exact, case-insensitive) with clickable `MM:SS` / `HH:MM:SS` seek timestamps and `obsidian://` links:

```markdown
# acoustic_chill
0:00 Hollow Coves - Let's Go
2:00 James Vincent McMorrow - Stay Cool
1:02:56 Danielle Durack - Moon Song
```

- **`_bg.{jpg,jpeg,png,webp,gif,bmp}`** — Background image from the folder root *(supports **animated GIFs** and WebP alongside static images)*. Folder `_bg.*` appears as a preview swatch on the right edge of the theme swipe strip and turns on only when selected via swipe. Pasting (`Ctrl/⌘+V`) or drag-and-dropping an image or animated GIF saves it in `IndexedDB`, activates it immediately with priority over `_bg.*`, and keeps it available in the strip next to the last color even after reset. Limits: ≤ 10 MB and ≤ 40 MP; static images over 2560 px on the long side are downscaled, oversized GIFs are skipped. The image is detached while the tab is hidden, so animated GIF/WebP doesn't drain the battery.

*Vibe reference for the background GIF: calm, cozy looped animation without visual clutter — similar to [Lofi Girl — Cozy Winter](https://www.youtube.com/watch?v=_tV5LEBDs7w).*

## Pack Tool (`../tools/pack_tape.sh`)

Merges a folder of audio/video files into a single streamable `128k` Ogg Opus file with smooth `afade` transitions (`FADE=1.5`s by default, `FADE=0` to disable) and writes/updates its timestamp section in `_about.md` *(requires `ffmpeg` & `ffprobe`)*:

```bash
./tools/pack_tape.sh <input_dir> [mix_name] [output_dir]
BITRATE=96k FADE=2 ./tools/pack_tape.sh ./tracks acoustic_chill ./out
```

Quick run

```bash
curl -fsSL https://raw.githubusercontent.com/albi-art/offline-tape-player/refs/heads/main/tools/pack_tape.sh | sh
```

## Single-File HTML (`../tools/build_single.py`)

Bundles `stable` or `beta` into a standalone single-file HTML (`dist/single-player-<channel>.html`, or `.min.html` with `--minify` via `npx html-minifier-terser`):

```bash
python3 tools/build_single.py stable          # or beta
python3 tools/build_single.py stable --minify # minified via npx html-minifier-terser
```

## Tests

Zero-dependency Node unit tests (`node --test`).

## Release Stable

Stable and Beta are separate snapshots. The shared `assets/version.js` detects the
current channel from its path and manages the version switcher. At release, sync
Beta into Stable (excluding tests and Beta READMEs), update root `README.md` / `README.RU.md`,
update `APP_SHELL` and `STABLE_VER` in `sw.js`, and test both channels:

```bash
rsync -a --delete --exclude=tests/ --exclude=.DS_Store --exclude='README*.md' --exclude=jsconfig.json --exclude=js/types.d.ts beta/ stable/
```
