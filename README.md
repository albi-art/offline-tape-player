# Offline Tape Player

> [Русский](README.RU.md)

Single-file offline PWA audio player for long mixes, podcasts, and local folders. Open [`index.html`](index.html), pick a mode, and drop a folder (`.opus`, `.ogg`, `.mp3`, `.m4a`, `.wav`, `.flac`, `.aac`).

## Modes

- **Normal** — Remembers each track's position like a cassette.
- **Radio** — Loops & advances position by `(now - ts) % duration` with HTTP `Date` clock sync. Auto-exits on pause or manual seek.
- **Random+** — Jumps to a random position in each track (`1s`..`duration - 300s`). Auto-enables **Shuffle** (disables it when leaving Random+).

## Controls & Gestures

| Control | Click | Hold (`280ms`) |
| --- | --- | --- |
| **Play / Pause** | Play / Pause | Speed (`0.85x`–`1.5x`) |
| **Prev / Next** | Previous / Next track | Scrub `±5s` → `±15s` |
| **Track Title** | — | Copy title |
| **Current Time** | Toggle `%` ↔ `MM:SS` | Session QR & `#s=` link |
| **Duration** | Toggle `1h20m` ↔ `01:20:00` | — |
| **Outer Tape Arc** | Switch track *(re-click in Random+: random seek)* | Toggle chime mode *(half-hour clock + 3/5-note fade chime + `Away` toast after 15m+)* |
| **Background** | Show clock | Toggle ambient white noise *(drag up/down: noise volume)* |
| **About (`i`)** | Toggle `_about.md` | Open GitHub repo |
| **Folder** | Pick folder | Save `_state.b64` |
| **Playlist Bar** | Toggle playlist | Open full height |
| **Shuffle** | Toggle shuffle | — |
| **Mode** | Toggle **Radio** | Toggle **Random+** |
| **Volume Rail** | Drag / scroll (`±2%`) / arrows | — |

**Playlist:** active track count toggles all *(current track stays active)* · eye hides inactive *(shown only when needed)* · trash clears session *(2-step)* · click active row to seek.

## Shortcuts

`Enter` pick folder · `Space` play/pause · `←/→` seek `±5s` · `↑/↓` prev/next · `Alt/Cmd+↑/↓` volume · `Cmd/Ctrl+C` QR/link · `Cmd/Ctrl+V` apply session · `Cmd/Ctrl+X` *(×2)* clear session · `Esc` close popups/sheets.

## Folder Files (Optional)

- **`_state.b64` / `#s=<base64url>`** — Compact JSON `{ t, a?, ts, m? }` (`t` — track offsets keyed by 32-bit FNV-1a hashes, `a` — active track, `ts` — timestamp ms, `m` — base36 inactive bitmask). Stored as plain JSON in `localStorage.tape_init`; Base64URL is generated only for `#s=` links and `_state.b64`. Priority: `#s=` → `_state.b64` → `localStorage`. Direct folder write works in Chromium (`showDirectoryPicker`); other browsers download `_state.b64`.
- **`_about.md`** — Collapsible `#`–`###` notes; auto-opens the heading matching the active track filename (exact, case-insensitive) with clickable `MM:SS` / `HH:MM:SS` seek timestamps:

```markdown
# acoustic_chill
0:00 Hollow Coves - Let's Go
2:00 James Vincent McMorrow - Stay Cool
1:02:56 Danielle Durack - Moon Song
```

## Pack Tool (`tools/pack.sh`)

Merges a folder of audio files into a single streamable `128k` Ogg Opus file and writes/updates its timestamp section in `_about.md` *(requires `ffmpeg` & `ffprobe`)*:

```bash
./tools/pack.sh <input_dir> [mix_name] [output_dir]
BITRATE=96k ./tools/pack.sh ./tracks acoustic_chill ./out
```
