#!/usr/bin/env python3
"""Bundle the stable or beta app into a standalone single-file HTML."""

import argparse
from pathlib import Path
import re
import sys


def strip_player_version_switcher(html: str) -> str:
    pattern = re.compile(
        r'<div\b[^>]*\baria-label=["\x27]Player Version["\x27][^>]*>.*?</div>',
        re.DOTALL | re.IGNORECASE,
    )
    return pattern.sub("", html)


def inline_html_assets(src_html_path: Path, out_html_path: Path) -> None:
    base_dir = src_html_path.parent
    html = src_html_path.read_text(encoding="utf-8")

    # 1. Inline <link rel="stylesheet" href="...">
    def replace_css(match: re.Match) -> str:
        href = match.group(1).strip()
        if re.match(r"^(https?:)?//", href):
            return match.group(0)
        css_path = (base_dir / href).resolve()
        if not css_path.exists():
            raise FileNotFoundError(f"Stylesheet not found: {css_path}")
        css_text = css_path.read_text(encoding="utf-8").strip()
        return f"<style>\n{css_text}\n</style>"

    html = re.sub(
        r'<link\b[^>]*\brel=["\x27]stylesheet["\x27][^>]*\bhref=["\x27]([^"\x27]+)["\x27][^>]*>',
        replace_css,
        html,
    )

    # 2. Inline <script ... src="..."></script>
    def replace_script(match: re.Match) -> str:
        src = match.group(1).strip()
        if re.match(r"^(https?:)?//", src):
            return match.group(0)
        js_path = (base_dir / src).resolve()
        if not js_path.exists():
            raise FileNotFoundError(f"Script not found: {js_path}")
        js_text = js_path.read_text(encoding="utf-8").strip()
        js_text = js_text.replace("</script>", "<\\/script>")
        return f"<script>\n{js_text}\n</script>"

    html = re.sub(
        r'<script\b[^>]*\bsrc=["\x27]([^"\x27]+)["\x27][^>]*>\s*</script>',
        replace_script,
        html,
    )

    # 3. Strip Player Version switcher in standalone single-file HTML
    html = strip_player_version_switcher(html)

    out_html_path.parent.mkdir(parents=True, exist_ok=True)
    out_html_path.write_text(html, encoding="utf-8")


def resolve_source_html(root: Path, channel: str) -> Path:
    if channel == "stable":
        return root / "stable" / "index.html"
    if channel == "beta":
        return root / "beta" / "index.html"
    raise ValueError(f"Unsupported channel: {channel}")


def parse_args(argv: list[str]) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Build standalone single-file HTML for stable or beta channel."
    )
    parser.add_argument(
        "channel_or_root",
        nargs="?",
        help="Optional 'stable', 'beta', or repository root path.",
    )
    parser.add_argument(
        "-c",
        "--channel",
        choices=["stable", "beta"],
        help="Target build channel: stable or beta.",
    )
    parser.add_argument(
        "--root",
        type=Path,
        help="Repository root directory.",
    )
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        help="Output HTML path (defaults to dist/single-player-<channel>.html).",
    )
    args = parser.parse_args(argv)

    root = args.root.resolve() if args.root else Path(__file__).resolve().parent.parent
    channel = args.channel

    if args.channel_or_root:
        if args.channel_or_root in ("stable", "beta") and channel is None:
            channel = args.channel_or_root
        elif not args.root:
            candidate = Path(args.channel_or_root).resolve()
            if candidate.exists():
                root = candidate

    if channel is None:
        if sys.stdin.isatty():
            print("Select channel to build:")
            print("  1) stable")
            print("  2) beta")
            choice = input("Enter 1/2 or stable/beta [stable]: ").strip().lower()
            if choice in ("2", "beta", "b"):
                channel = "beta"
            elif choice in ("", "1", "stable", "s"):
                channel = "stable"
            else:
                parser.error(f"Unknown channel choice: {choice}")
        else:
            channel = "stable"

    out_html = (
        args.output.resolve()
        if args.output
        else (root / "dist" / f"single-player-{channel}.html")
    )

    args.resolved_root = root
    args.resolved_channel = channel
    args.resolved_out = out_html
    return args


def main(argv: list[str] | None = None) -> int:
    args = parse_args(sys.argv[1:] if argv is None else argv)
    src_html = resolve_source_html(args.resolved_root, args.resolved_channel)

    if not src_html.exists():
        print(f"Error: {src_html} not found", file=sys.stderr)
        return 1

    inline_html_assets(src_html, args.resolved_out)
    print(
        f"Built [{args.resolved_channel}] single-file HTML: "
        f"{args.resolved_out} ({args.resolved_out.stat().st_size} bytes)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())