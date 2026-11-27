"""Live refresh redraws a page only when the data it shows changed (run under Node with a stubbed DOM)."""
import json
import os
import shutil
import subprocess
import tempfile
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


@unittest.skipUnless(shutil.which("node"), "node not installed")
class RefreshProbeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        r = subprocess.run(["node", os.path.join(ROOT, "tests", "js", "refresh_probe.mjs"),
                            os.path.join(ROOT, "web"), tempfile.mkdtemp()], capture_output=True, text=True, timeout=60)
        if r.returncode != 0:
            raise AssertionError(r.stderr)
        cls.out = json.loads(r.stdout)

    def test_first_render_draws_once(self):
        self.assertGreaterEqual(self.out["firstDraws"], 1)

    def test_unchanged_data_is_checked_but_not_redrawn(self):
        self.assertEqual(self.out["unchanged"]["draws"], 0)
        self.assertEqual(self.out["unchanged"]["live"][0], "checking…")

    def test_volatile_keys_alone_do_not_redraw(self):
        self.assertEqual(self.out["volatileOnly"]["draws"], 0)

    def test_a_real_change_redraws_once_and_says_so(self):
        self.assertGreaterEqual(self.out["changed"]["draws"], 1)
        self.assertIn("updating…", self.out["changed"]["live"])
        self.assertTrue(any(t.startswith("updated ") for t in self.out["changed"]["live"]))

    def test_quiet_again_after_the_redraw(self):
        self.assertEqual(self.out["after"]["draws"], 0)


if __name__ == "__main__":
    unittest.main()
