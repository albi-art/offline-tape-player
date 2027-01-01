import importlib.util
from pathlib import Path
import shutil
import tempfile
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location("build_single", ROOT / "tools" / "build_single.py")
assert SPEC and SPEC.loader
builder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(builder)


class MiniAppBuildTests(unittest.TestCase):
    def test_beta_build_links_to_copied_apps_beside_custom_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "nested" / "player.html"
            self.assertEqual(builder.main(["beta", "--root", str(ROOT), "-o", str(output)]), 0)
            html = output.read_text(encoding="utf-8")
            self.assertEqual(html.count('href="mini-apps/plusminus.html"'), 2)
            self.assertEqual(html.count('href="mini-apps/ether.html"'), 2)
            self.assertEqual(
                (output.parent / "mini-apps" / "plusminus.html").read_bytes(),
                (ROOT / "mini-apps" / "plusminus.html").read_bytes(),
            )
            self.assertEqual(
                (output.parent / "beta" / "js" / "utils" / "common.js").read_bytes(),
                (ROOT / "beta" / "js" / "utils" / "common.js").read_bytes(),
            )

    def test_rebuild_updates_copy_and_minified_build_uses_same_links(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "source"
            (root / "beta").mkdir(parents=True)
            (root / "mini-apps").mkdir()
            (root / "beta" / "index.html").write_text(
                '<a href="../mini-apps/plusminus.html">plusminus</a>', encoding="utf-8"
            )
            source = root / "mini-apps" / "plusminus.html"
            source.write_text("first", encoding="utf-8")
            output = Path(tmp) / "dist" / "player.html"
            args = ["beta", "--root", str(root), "-o", str(output)]
            self.assertEqual(builder.main(args), 0)
            source.write_text("updated", encoding="utf-8")
            with patch.object(builder, "minify_html", side_effect=shutil.copyfile):
                self.assertEqual(builder.main([*args, "--minify"]), 0)
            self.assertEqual((output.parent / "mini-apps" / "plusminus.html").read_text(), "updated")
            self.assertIn('href="mini-apps/plusminus.html"', output.read_text())

    def test_copy_into_source_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "mini-apps").mkdir()
            builder.copy_mini_apps(root, root)
            with self.assertRaises(ValueError):
                builder.copy_mini_apps(root, root / "mini-apps")


if __name__ == "__main__":
    unittest.main()
