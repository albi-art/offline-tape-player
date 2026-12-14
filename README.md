# Offline Tape Player

> [Русский](README.RU.md)

Zero-build offline PWA audio player for long mixes, podcasts, and local folders. Open [`index.html`](index.html) *(auto-routes to last selected version)*, [`stable/index.html`](stable/index.html) *(Stable)*, or [`beta/index.html`](beta/index.html) *(Beta cassette deck UI)*, pick a mode, and drop a folder (`.opus`, `.ogg`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.aac`).

<p align="center">
  <img src="assets/demo.gif" alt="Offline Tape Player Beta demo" width="360"><br>
  <sub>Beta cassette deck UI</sub>
</p>

## Modes

- **Normal** — Remembers each track's position like a cassette.
- **Radio** — Loops & advances position by `(now - ts) % duration` with HTTP `Date` clock sync. Auto-enables **Loop** *(Beta)*; pausing keeps Radio active and resumes at the live drifted position *(exits on Radio toggle or manual seek)*.
- **Random+** — Jumps to a random position in each track (`1s`..`duration - 300s`). Auto-enables **Shuffle** (disables it when leaving Random+).

## Controls & Gestures

| Control | Click | Hold (`280ms`) |
| --- | --- | --- |
| **Play / Pause** | Play / Pause *(Beta: soft fade)* | Speed (`Slower / Normal / Faster`) |
| **Prev / Next** | Previous / Next track | Scrub `±5s` → `±15s` *(Beta: audio preview while paused)* |
| **Cassette Deck *(Beta)*** | Left reel: toggle analog clock *(click clock: crown timer `1–60m` with dial marker & 10s chime · 12h rain ring — clear when dry, arcs only for real rain `≥50%` & `≥0.3mm/h` with hour-hand break · 6 o'clock drop with orbiting wind-source dot — hollow `3–4 m/s`, solid `≥4 m/s` · drop stays subtle when rain ≤30m away, click to toggle & toast `sunrise° · city · peak°` (+ TZ delta), hold `400ms` for city & `°C/°F` · hold clock: 4–6s Meditation)* · Right reel: open Obsidian note · Seek bar: dwell hover shows timestamp | Hold left reel: toggle current-week arc *(with clock on; click clock face to show today's date above it)* · Hold right reel: set Obsidian note & heading · Hold deck: cassette ↔ minimal view |
| **Track Title** | — | Copy title |
| **Current Time** | Toggle `%` ↔ `MM:SS` | Session QR & `#s=` link |
| **Duration** | Toggle `1h20m` ↔ `01:20:00` | Toggle track **Loop (`↻`)** *(Beta)* |
| **Outer Tape Arc** | Switch track *(re-click in Random+: random seek)* | Open compact playlist *(Beta)* / Toggle chime *(Stable)* |
| **Background** | Show clock *(Beta: 10 rhythmic taps → `♥ BPM` pulse meter, ~±1–2 BPM)* | Toggle ambient white noise *(soft fade; drag up/down: noise volume)* |
| **About (`i`)** | Toggle `_about.md` | Open GitHub repo |
| **Folder** | Pick folder | Save `_state.b64` |
| **Playlist Bar** | Toggle full-height playlist *(Beta)* / playlist *(Stable)* | Hold center: toggle chime *(half-hour clock + 3/5-note fade chime + 30m rain voice alert when weather is on + `Away` toast after 15m+)* · Hold edge: Stopwatch · Drag: Sleep Timer `15m / 30m / End` *(Beta)* |
| **Shuffle** | Toggle shuffle | — |
| **Mode** | Toggle **Radio** | Toggle **Random+** |
| **Volume Rail** | Drag / scroll (`±5%`) / arrows | — |

**Playlist:** active track count toggles all *(current track stays active)* · eye hides inactive *(shown only when needed)* · trash clears session *(2-step)* · click active row to seek.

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
| `C` / `Shift+C` | Toggle analog clock / current-week arc *(Beta)* |
| `Shift+M` | Start / End **Meditation** *(Beta)* |
| `Shift+T` / `Shift+W` | Toggle chime / **Stopwatch** *(Beta)* |
| `P` / `I` | Toggle **Playlist** / `_about.md` *(Beta)* |
| `O` / `Shift+I` | Open **Obsidian** note / GitHub repo *(Beta)* |
| `Enter` / `Shift+O` | Pick folder *(Shift+O in Beta)* |
| `Shift+S` | Save `_state.b64` *(Beta)* |
| `Cmd/Ctrl+C` / `V` / `X` *(×2)* | Share QR & `#s=` link / Apply session / Clear session |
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

## Pack Tool (`tools/pack.sh`)

Merges a folder of audio files into a single streamable `128k` Ogg Opus file with smooth `afade` transitions (`FADE=1.5`s by default, `FADE=0` to disable) and writes/updates its timestamp section in `_about.md` *(requires `ffmpeg` & `ffprobe`)*:

```bash
./tools/pack.sh <input_dir> [mix_name] [output_dir]
BITRATE=96k FADE=2 ./tools/pack.sh ./tracks acoustic_chill ./out
```

## Tests

Zero-dependency Node unit tests (`node --test`).
