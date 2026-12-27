# Offline Tape Player (Beta)

> English | [Русский](README.RU.md) · [Stable](../README.md) | **Beta**

Zero-build offline PWA audio player for long mixes, podcasts, and local folders. Open [`../index.html`](../index.html) *(routes to the last selected version)*, [`../stable/index.html`](../stable/index.html) *(Stable)*, or [`index.html`](index.html) *(Beta)*, pick a mode, and drop a folder (`.opus`, `.ogg`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.aac`; audio-only `.mp4`, `.m4v`, `.mov`, `.webm`). Switch versions on the folder screen.

<p align="center">
  <img src="../assets/demo.gif" alt="Offline Tape Player demo" width="360"><br>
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
| **Cassette Deck** | Click deck: toggle **Clean Mode** *(hides track title, time labels & hover tooltips except tape-arc track title; hover deck or switch track to peek)* · Left reel: toggle analog clock *(click clock: crown timer `1–60m`, pause while dragging to toggle presets ↔ `1m` steps, or `Shift+scroll` for `1m`; optional `+ note` toast adds up to 60-char TTS voice reminder with `10s` input timeout, editable via clock click while running, bookmarkable next to `edit` (max 5 saved, hold/swipe up on toast to pick or delete), trash button clears current reminder, spoken after chime & shown in notification, timer dot click takes priority over week calendar arc · hold clock: 4–6s Meditation, hides player · swipe clock/cat in any direction: 2D **EQ pad**: `X` Warm ↔ Bright, `Y` Bass −/+, center snaps to Flat)* · Right reel: open Obsidian note · Seek bar: hover shows timestamp · **Swipe up**: open full-height playlist · **Swipe down**: toggle Minimal view | Hold left reel: toggle current-week arc *(with clock on; shows today's day on enable or on arc tap)* · Hold right reel: set Obsidian note & heading |
| **Track Title** | Toggle **Clean Mode** *(Cassette)* | Copy title |
| **Current Time** | Toggle `%` ↔ `MM:SS` | Session QR, `#s=` link, prepare then download `.zip` *(full folder or active-only toggle, fresh `_state.b64` + `_about.md`)* |
| **Duration** | Toggle `1h20m` ↔ `01:20:00` | Toggle track **Loop (`↻`)** |
| **Outer Tape Arc** | Switch track *(re-click in Random+: random seek)* · **Swipe up**: full-height playlist · **Swipe down**: toggle Minimal view | Open compact playlist |
| **Background** | Close open playlist / Show clock *(10 rhythmic taps → `♥ BPM` pulse meter, ~±1–2 BPM)* · **Right-click / 2-finger tap**: toggle all ambient sounds off/on *(restores last mix or white noise)* · **Swipe left/right** *(also on start screen)*: dynamic app color scheme for the session *(luminance-matched hue spectrum, interactive grayscale dimming scale, last color & OLED black mode saved in `tape_prefs`, plus custom/folder image swatches; left edge resets; smoothly fades to black during Meditation)* | Toggle ambient sound *(soft fade; drag up/down: volume)*. Left third purr *(shows animated cat in clock slot; click cat → clock, double-click clock → cat)*, center white noise, right third fire *(synthesized locally, can play together)*. |
| **About (`i`)** | Toggle `_about.md` | Open **Player Info** *(center icon buttons: **Hotkeys/Gestures** 4-column guide, **App QR** with **Share session** button; bottom-left: **Jam Mode** & **Meditation**; bottom-right: **GitHub**)* |
| **Folder** | Pick folder | Save `_state.b64` |
| **Bottom Bar** | Toggle **Cassette ↔ Minimal view** *(closes open sheet first)* · **Double-click**: hide player & buttons *(click to show)* | Hold center: toggle chime *(half-hour clock + 3/5-note fade chime + `Away` toast after 15m+)* · Hold edge: Stopwatch · Drag ↔: Sleep Timer `15m / 30m / End` · **Swipe ↑/↓**: show / hide clock & cat *(remembers cat on restore; ↑ again: toggle calendar)* |
| **Shuffle** | Toggle shuffle | — |
| **Mode** | Toggle **Radio** | Toggle **Random+** |
| **Volume Rail** | Drag / scroll (`±5%`) / arrows | Hold: cycle **Spatial Audio** (`Off → Speakers → Headphones → Vocal Cut`) *(when Spatial is Off or Vocal Cut, hold + drag left/right: L/R **Balance**; Vocal Cut filters center-panned vocals out of the Mid in `200 Hz–6 kHz` (LR4 Mid/Side), keeping Side, bass, kick and air — needs a stereo track)* |

**Playlist:** swipe up on player/arc for full height, hold arc for compact · header bar: click to expand, hold to hide, swipe up/down · active track count toggles all *(current track stays active)* · eye hides inactive *(shown only when needed)* · broom clears session *(2-step; hold `800ms`: hard reset — clears `localStorage`, SW & cache, reloads)* · click active row to seek.

**Minimal view:** hides the cassette deck; track title appears as a toast on track switch or player click (which also pins/unpins time labels). An **Update** button appears automatically when a new PWA version is ready.

**Mobile Bluetooth ambient:** on mobile with ambient sound active, pausing from UI or headset/lockscreen keeps ambient running smoothly via a silent keepalive stream (2nd **Pause** pauses ambient too); **Next/Previous track** stops keepalive and resumes the current music track without skipping (if ambient was also paused, keeps ambient off). Enabling **Chime** also keeps this silent stream active on pause even with ambient off (so half-hour chimes don't sleep in background), and headset **Play/Pause** toggles your last ambient mix (or white noise by default) on/off.

## TTS Reader *(desktop only)*

> **Desktop only:** TTS Reader UI and paste-to-speech are disabled on mobile/touch devices (`pointer: coarse`), because Android Chrome suspends `speechSynthesis` in the background.

Paste plain/Markdown text (`Cmd/Ctrl+V`).

- **Text Cleanup:** Markdown formatting, bare URLs, and long code blocks are stripped; sentences are split safely for browser `speechSynthesis`.
- **Smooth Audio Crossfade:** TTS starts immediately inside the music; music ducks softly after a short lead-in and swells back immediately on pause/stop while speech finishes its current word boundary.
- **Controls & Clean Mode:** compact pill toast with sentence counter, rate cycle (`1× → 1.2× → 1.4× → 0.85×`), `‹`, inline SVG play/pause, `›`, and `×` (`Esc` stops). In Clean Mode the phrase text collapses smoothly in-place.
- **Interruptions & Priority:** half-hour chimes auto-suspend and resume TTS on the same sentence; clock timer alarms pause TTS and restore the paused toast when dismissed. Session links/hashes (`#s=...` or base64url) always keep priority and still open the session prompt.

## Jam Mode

Procedural Web Audio play-along mode built around an event-driven circular **X/Y Auto-Solo** pad styled after the EQ dotted trackball sphere (`Canvas`, no `requestAnimationFrame` loop, no blur/shadow filters) with a single shared `ConvolverNode` reverb bus, subtle default stereo stage, and a `35ms / 0.18s` lookahead scheduler.

- **Open / Exit:** click the circle during **Meditation**, tap the Jam icon on the start screen, click **Jam Mode** in **Player Info**, or press `Shift+J` *(smoothly fades main audio out/in)*. Click the bottom-left exit door button or press `Esc` to exit *(stops auto-solo and backing immediately)*.
- **X/Y Auto-Solo Pad:**
  - **Y (vertical):** melodic pitch center (lower at bottom, higher at top).
  - **X (horizontal):** note density (`~28%` sparse left → `~82%` dense right).
  - After lifting your finger/mouse, auto-solo keeps playing around the last coordinates (stepping `±1..±2` scale degrees, `velocity` `0.55–0.95`, strictly clamped on key changes). The first tap on the pad also starts **Shaker** drums automatically, and tapping the same spot on the pad (3+ times) sets the tempo (BPM).
- **Instrument & Key:** orbital ring places 3 minimal unlabeled key pills at the top (`A (F#m)` · `C (Am)` · `E (C#m)`), a metronome tempo icon at the bottom (`55–160` BPM, tap / drag ↑↓ / hold to stop/resume, flashes large translucent BPM in the pad center), 5 backing controls on the left, and 5 melody timbres on the right (**Glucophone**, **Xylophone**, **Flute**, **Trumpet**, **Saxophone**), each playing its own part — clicking the last active instrument deactivates Auto-Solo. Wind timbres (**Flute**, **Trumpet**, **Saxophone**) play smooth sustained legato phrases with occasional 2-voice polyphony. Jam master volume stays synced with the player volume.
- **Rhythm Section, Chords & Compositions:** left column controls **Drums** (`Off → Shaker → Kick+Shaker → Beat`; hover/hold: groove `Straight / Syncopated / Triplet / Reggae`), **Bass** (`Drone / Groove / Octave`), **Accompaniment** (`Off → Hammond → Choir`; hover/hold: `Pad / Pulse / Arp`, 4 presets `○ □ ◇ ⬭`), and **Compositions** *(music note icon — 6 full scenes: Doo-Wop, Vinyl Jazz, Sunny Drive, Sunset, Lo-Fi, Andalusian; each sets its own chords, groove, bass, accompaniment, BPM, key, curated solo instruments, and chord-following Auto-Solo motif)*. A 4-segment arc along the outer bottom rim of the pad shows the chord loop (hold any segment to replace from 8 chords: `1, 5, 6m, 4, 3⁷, 2⁷, 4m, 2m`), and a quiet `½ / 1` bar toggle appears beside the tempo icon while chords are active. Bottom bar mirrors the main player with an **Ambient** button *(click: toggle all; hover/hold: **Purr / White Noise / Fire**)*, a horizontal **Volume** rail *(drag/scroll)*, and a 3-mode **Spatial** button (`Off → Speakers → Headphones`). Double-tap or right-click background toggles Clean Mode.
- **Jam Hotkeys / Gestures Modal:** bottom-right button (or `.` / `/`) opens a centered 4-column modal (`Esc` closes modal first, then exits Jam Mode).

## Shortcuts

> Letter shortcuts work in any keyboard layout. Press `.` or `/` to open the compact 4-column **Hotkeys** *(includes `Mouse & Gestures`)* / **Gestures** modal.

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
| `Shift+T` / `Shift+W` | Toggle chime / **Stopwatch** |
| `P` / `I` | Toggle **Playlist** / `_about.md` |
| `H` / `V` | Hide / Show player / Toggle **Cassette ↔ Minimal view** |
| `O` / `Shift+I` | Open **Obsidian** note / **Player Info** |
| `Enter` / `Shift+O` | Pick folder |
| `Shift+S` | Save `_state.b64` |
| `Cmd/Ctrl+C` / `V` / `X` *(×2)* | Share QR & `#s=` link / Apply session *(or read pasted plain/Markdown text aloud via TTS)* / Clear session |
| `.` / `/` | Show 4-column Hotkeys / Gestures modal |
| `Esc` | Close popups & sheets / Show hidden player |

> **Inside Jam Mode:** `↑ / ↓` pitch center · `← / →` note density · `Alt+↑ / ↓` Jam volume · `Space` tap tempo / hold stop-resume · `Enter` / `P` stop/resume · `K` key · `I` / `Shift+I` instrument / solo on-off *(restores active set)* · `D` / `Shift+D` drums · `G` groove · `S` bass · `Shift+S` Spatial · `A` / `Shift+A` accompaniment · `N` Clean Mode · `.` / `/` Jam hotkeys · `Esc` close modal / exit Jam.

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

## Tests

Zero-dependency Node unit tests (`node --test`).

## Release Stable

Stable and Beta are separate snapshots. The shared `assets/version.js` detects the
current channel from its path and manages the version switcher. At release, sync
Beta into Stable (excluding tests and Beta READMEs), update root `README.md` / `README.RU.md`,
update `APP_SHELL` and `STABLE_VER` in `sw.js`, and test both channels:

```bash
rsync -a --delete --exclude=tests/ --exclude=.DS_Store --exclude='README*.md' beta/ stable/
```
