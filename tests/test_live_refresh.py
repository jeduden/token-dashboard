"""The page must not blank or re-animate when a scan finds new messages (checked on the source)."""
import re
import unittest
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"


class LiveRefreshTests(unittest.TestCase):
    def setUp(self):
        self.app = (WEB / "app.js").read_text(encoding="utf-8")

    def test_render_does_not_clear_the_page_before_the_route_has_its_data(self):
        body = self.app[self.app.index("async function render("):self.app.index("async function firstRun")]
        self.assertNotRegex(body, r"innerHTML\s*=\s*''")

    def test_scan_events_go_through_the_gated_refresh(self):
        stream = self.app[self.app.index("new EventSource"):]
        self.assertNotRegex(stream, r"\brender\(")
        self.assertEqual(len(re.findall(r"refreshSoon\(\)", stream)), 2)

    def test_refresh_waits_for_quiet_and_charts_skip_the_entrance_animation(self):
        for needle in ("document.hidden", "state.hold", "IDLE_MS", "refreshing"):
            self.assertIn(needle, self.app)
        self.assertIn("animation: false", (WEB / "charts.js").read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
