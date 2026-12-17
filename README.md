# Offline Tape Player

> [Русский](README.RU.md)

Zero-build offline PWA audio player for long mixes, podcasts, and local folders. Open [`index.html`](index.html) *(auto-routes to last selected version)*, [`stable/index.html`](stable/index.html) *(Stable)*, or [`beta/index.html`](beta/index.html) *(Beta cassette deck UI)*, pick a mode, and drop a folder (`.opus`, `.ogg`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.aac`).

<p align="center">
  <img src="assets/demo.gif" alt="Offline Tape Player Beta demo" width="360"><br>
  <sub>Beta cassette deck UI</sub>
</p>

## Modes

- **Normal** — Remembers each track's position like a cassette.
- **Radio** — Loops & advances position by `(now - ts) % duration` with HTTP `Date` clock sync *(Beta: interactive `±50ms` offset stepper on drift toast — hover seek bar to open anytime, saved in `tape_prefs`)*. Auto-enables **Loop** *(Beta)*; pausing keeps Radio active and resumes at the live drifted position *(exits on Radio toggle or manual seek)*.
- **Random+** — Jumps to a random position in each track (`1s`..`duration - 300s`). Auto-enables **Shuffle** (disables it when leaving Random+).

## Controls & Gestures

| Control | Click | Hold (`280ms`) |
| --- | --- | --- |
| **Play / Pause** | Play / Pause *(Beta: soft fade)* | Speed (`Slower / Normal / Faster`) |
| **Prev / Next** | Previous / Next track | Scrub `±5s` → `±15s` *(Beta: audio preview while paused)* |
| **Cassette Deck *(Beta)*** | Click deck: toggle **Clean Mode** *(hides track title, time labels & all hover tooltips; hover deck or switch track to peek)* · Left reel: toggle analog clock *(click clock: crown timer `1–60m` · hold clock: 4–6s Meditation, temporarily switches to Minimal view)* · Right reel: open Obsidian note · Seek bar: hover shows timestamp · **Swipe up**: open full-height playlist | Hold left reel: toggle current-week arc *(with clock on; tap arc to show today's day on dial)* · Hold right reel: set Obsidian note & heading |
| **Track Title** | Toggle **Clean Mode** *(Cassette)* | Copy title |
| **Current Time** | Toggle `%` ↔ `MM:SS` | Session QR, `#s=` link, prepare then download `.zip` *(Beta: full folder or active-only toggle, fresh `_state.b64` + `_about.md`)* |
| **Duration** | Toggle `1h20m` ↔ `01:20:00` | Toggle track **Loop (`↻`)** *(Beta)* |
| **Outer Tape Arc** | Switch track *(re-click in Random+: random seek)* · **Swipe up**: full-height playlist *(Beta)* | Open compact playlist *(Beta)* / Toggle chime *(Stable)* |
| **Background** | Close open playlist / Show clock *(Beta: 10 rhythmic taps → `♥ BPM` pulse meter, ~±1–2 BPM)* | Toggle ambient white noise *(soft fade; drag up/down: noise volume)* |
| **About (`i`)** | Toggle `_about.md` | Open GitHub repo |
| **Folder** | Pick folder | Save `_state.b64` |
| **Bottom Bar** | Toggle **Cassette ↔ Minimal view** *(Beta; closes open sheet first)* / Toggle playlist *(Stable)* | Hold center: toggle chime *(half-hour clock + 3/5-note fade chime + `Away` toast after 15m+)* · Hold edge: Stopwatch · Drag: Sleep Timer `15m / 30m / End` *(Beta)* |
| **Shuffle** | Toggle shuffle | — |
| **Mode** | Toggle **Radio** | Toggle **Random+** |
| **Volume Rail** | Drag / scroll (`±5%`) / arrows | Hold: cycle **Spatial Audio** (`Off → Speakers → Headphones`) *(Beta; when Spatial is Off, hold + drag left/right: L/R **Balance**)* |

**Playlist:** swipe up on player/arc for full height, hold arc for compact · header bar: click to expand, hold to hide, swipe up/down · active track count toggles all *(current track stays active)* · eye hides inactive *(shown only when needed)* · broom clears session *(2-step; hold `800ms`: hard reset — clears `localStorage`, SW & cache, reloads)* · click active row to seek.

**Minimal view *(Beta)*:** hides the cassette deck; track title appears as a toast on track switch or player click (which also pins/unpins time labels). An **Update** button appears automatically when a new PWA version is ready.

## Shortcuts

> Letter shortcuts work in any keyboard layout *(Beta)*.

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `←` / `→` | Seek `±5s` |
| `↑` / `↓` | Previous / Next track |
| `Alt/Cmd` + `↑` / `↓` | Volume `±5%` |
| `M` | Mute / Unmute *(Beta, doesn't overwrite saved volume)* |
| `R` / `Shift+R` | Toggle **Radio** / **Random+** *(Beta)* |
| `S` / `L` | Toggle **Shuffle** / **Loop** *(Beta)* |
| `N` | Toggle ambient white noise *(Beta)* |
| `A` | Cycle **Spatial Audio** (`Off → Speakers → Headphones`) *(Beta)* |
| `C` / `Shift+C` | Toggle analog clock / current-week arc *(Beta)* |
| `Shift+M` | Start / End **Meditation** *(Beta)* |
| `Shift+T` / `Shift+W` | Toggle chime / **Stopwatch** *(Beta)* |
| `P` / `I` | Toggle **Playlist** / `_about.md` *(Beta)* |
| `O` / `Shift+I` | Open **Obsidian** note / GitHub repo *(Beta)* |
| `Enter` / `Shift+O` | Pick folder *(Shift+O in Beta)* |
| `Shift+S` | Save `_state.b64` *(Beta)* |
| `Cmd/Ctrl+C` / `V` / `X` *(×2)* | Share QR & `#s=` link / Apply session / Clear session |
| `.` / `/` | Show keyboard shortcuts help *(Beta)* |
| `Esc` | Close popups & sheets |

## Folder Files (Optional)

- **`_state.b64` / `#s=<base64url>`** — Compact JSON `{ t, a?, ts, m? }` (`t` — track offsets keyed by 32-bit FNV-1a hashes, `a` — active track, `ts` — timestamp ms, `m` — base36 inactive bitmask). Stored as plain JSON in `localStorage.tape_init`; Base64URL is generated only for `#s=` links and `_state.b64`. Priority: `#s=` → `_state.b64` → `localStorage`. Direct folder write works in Chromium (`showDirectoryPicker`); other browsers download `_state.b64`.
- **`_about.md`** — Collapsible `#`–`###` notes; auto-opens the heading matching the active track filename (exact, case-insensitive) with clickable `MM:SS` / `HH:MM:SS` seek timestamps and `obsidian://` links *(Beta)*:

```markdown
# acoustic_chill
0:00 Hollow Coves - Let's Go
2:00 James Vincent McMorrow - Stay Cool
1:02:56 Danielle Durack - Moon Song
```

- **`_bg.{jpg,jpeg,png,webp,gif,bmp}`** — Background image from the folder root *(Beta, behind a feature flag: `localStorage.setItem('tape_ff_folder_bg', '1')`, applied on next folder open)*. Adds a translucent dark backdrop behind the clock. Limits: ≤ 10 MB and ≤ 40 MP; static images over 2560 px on the long side are downscaled, oversized GIFs are skipped. The image is detached while the tab is hidden, so animated GIF/WebP doesn't drain the battery. Pasting (`Ctrl/⌘+V`) or drag-and-dropping an image or image file sets it as background until page reload, overriding folder `_bg.*` *(separate flag: `localStorage.setItem('tape_ff_clipboard_bg', '1')`)*.

## Pack Tool (`tools/pack.sh`)

Merges a folder of audio files into a single streamable `128k` Ogg Opus file with smooth `afade` transitions (`FADE=1.5`s by default, `FADE=0` to disable) and writes/updates its timestamp section in `_about.md` *(requires `ffmpeg` & `ffprobe`)*:

```bash
./tools/pack.sh <input_dir> [mix_name] [output_dir]
BITRATE=96k FADE=2 ./tools/pack.sh ./tracks acoustic_chill ./out
```

## Tests

Zero-dependency Node unit tests (`node --test`).
