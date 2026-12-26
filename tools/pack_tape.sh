#!/usr/bin/env bash
set -euo pipefail

# Pack multiple audio/video files into a single streamable 128k Opus file + _about.md
# Usage: ./tools/pack.sh [input_dir] [mix_name] [output_dir]
# Env:   BITRATE=128k (default), FADE=1.5 (seconds per track edge, 0 to disable)

export LC_ALL=C

BITRATE="${BITRATE:-128k}"
FADE="${FADE:-1.5}"
INPUT_DIR="${1:-.}"

if [[ ! -d "$INPUT_DIR" ]]; then
  echo "Error: directory not found: $INPUT_DIR" >&2
  exit 1
fi

for cmd in ffmpeg ffprobe awk; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: required command not found: $cmd" >&2
    exit 1
  fi
done

INPUT_ABS="$(cd "$INPUT_DIR" && pwd)"
MIX_NAME="${2:-$(basename "$INPUT_ABS")}"
OUTPUT_DIR="${3:-.}"
mkdir -p "$OUTPUT_DIR"
OUTPUT_ABS="$(cd "$OUTPUT_DIR" && pwd)"

OUT_OPUS="$OUTPUT_ABS/${MIX_NAME}.opus"
ABOUT_MD="$OUTPUT_ABS/_about.md"

# Collect supported audio/video files (non-recursive, sorted)
FILES=()
while IFS= read -r -d '' f; do
  [[ "$f" == "$OUT_OPUS" ]] && continue
  if [[ -z "$(ffprobe -v error -select_streams a:0 -show_entries stream=index -of default=nw=1:nk=1 "$f" 2>/dev/null || true)" ]]; then
    echo "  Skipping (no audio): $(basename "$f")" >&2
    continue
  fi
  FILES+=("$f")
done < <(
  find "$INPUT_ABS" -maxdepth 1 -type f \( \
    -iname '*.mp3' -o -iname '*.m4a' -o -iname '*.opus' -o \
    -iname '*.ogg' -o -iname '*.wav' -o -iname '*.flac' -o -iname '*.aac' -o \
    -iname '*.mp4' -o -iname '*.m4v' -o -iname '*.mov' -o -iname '*.webm' \
  \) -print0 | sort -z
)

if (( ${#FILES[@]} == 0 )); then
  echo "Error: no playable audio streams found in $INPUT_ABS" >&2
  exit 1
fi

format_ts() {
  awk -v s="$1" 'BEGIN {
    gsub(",", ".", s);
    t = int(s + 0.5);
    h = int(t / 3600);
    m = int((t % 3600) / 60);
    sec = t % 60;
    if (h > 0) printf "%d:%02d:%02d", h, m, sec;
    else printf "%d:%02d", m, sec;
  }'
}

echo "Packing ${#FILES[@]} tracks -> ${MIX_NAME}.opus (${BITRATE}, fade=${FADE}s)..."

# Build _about.md section from exact durations
SECTION="# ${MIX_NAME}"$'\n'
DURS=()
OFFSET="0"
IDX=0

for f in "${FILES[@]}"; do
  IDX=$((IDX + 1))
  DUR="$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$f")"
  DUR="${DUR/,/.}"
  if [[ -z "$DUR" || "$DUR" == "N/A" ]]; then
    echo "Error: could not read duration for $f" >&2
    exit 1
  fi
  DURS+=("$DUR")
  TS="$(format_ts "$OFFSET")"
  NAME="$(basename "$f")"
  NAME="${NAME%.*}"
  SECTION+="${TS} ${NAME}"$'\n'
  printf "  [%d/%d] %s  %s\n" "$IDX" "${#FILES[@]}" "$TS" "$NAME"
  OFFSET="$(awk -v a="$OFFSET" -v b="$DUR" 'BEGIN { printf "%.6f", a + b }')"
done

# Decode all inputs to a continuous 48kHz stereo PCM stream (with optional fade-in/out) and encode as single-chain Ogg Opus
(
  for i in "${!FILES[@]}"; do
    f="${FILES[$i]}"
    dur="${DURS[$i]}"
    af="$(awk -v fade="$FADE" -v dur="$dur" 'BEGIN {
      gsub(",", ".", fade);
      gsub(",", ".", dur);
      if (fade + 0 <= 0 || dur + 0 <= 0) exit;
      d = (fade + 0 > dur / 2) ? dur / 2 : fade + 0;
      st = dur - d;
      if (st < 0) st = 0;
      printf "afade=t=in:st=0:d=%.4f:curve=qsin,afade=t=out:st=%.4f:d=%.4f:curve=qsin", d, st, d;
    }')"
    if [[ -n "$af" ]]; then
      ffmpeg -v error -nostdin -i "$f" -vn -af "$af" -ar 48000 -ac 2 -f f32le pipe:1
    else
      ffmpeg -v error -nostdin -i "$f" -vn -ar 48000 -ac 2 -f f32le pipe:1
    fi
  done
) | ffmpeg -y -v error -stats \
  -f f32le -ar 48000 -ac 2 -i pipe:0 \
  -c:a libopus -b:a "$BITRATE" -vbr on -compression_level 10 -application audio \
  -page_duration 1000000 -f opus "$OUT_OPUS"

# Upsert section into _about.md (replace existing "# <mix_name>" block or append)
TMP_MD="$(mktemp)"
trap 'rm -f "$TMP_MD"' EXIT

if [[ -f "$ABOUT_MD" ]]; then
  TITLE="# ${MIX_NAME}" BLOCK="$SECTION" awk '
    BEGIN { title = ENVIRON["TITLE"]; block = ENVIRON["BLOCK"]; skip = 0; replaced = 0; prev_blank = 0 }
    $0 == title {
      if (!replaced) { printf "%s", block; replaced = 1 }
      skip = 1
      next
    }
    skip && /^#{1,3}[[:space:]]/ {
      skip = 0
      print ""
    }
    !skip {
      print
      prev_blank = ($0 == "")
    }
    END {
      if (!replaced) {
        if (NR > 0 && !prev_blank) print ""
        printf "%s", block
      }
    }
  ' "$ABOUT_MD" > "$TMP_MD"
else
  printf "%s" "$SECTION" > "$TMP_MD"
fi

mv "$TMP_MD" "$ABOUT_MD"

TOTAL_TS="$(format_ts "$OFFSET")"
echo "Done: $OUT_OPUS ($TOTAL_TS) + $ABOUT_MD"