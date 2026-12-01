"""Tests for the private browser-side Google Calendar integration."""
import pathlib
import re
import shutil
import subprocess
import unittest

ROOT=pathlib.Path(__file__).resolve().parents[1]
PAGE=ROOT/"site"/"index.html"
CALENDAR=ROOT/"site"/"calendar.js"

class CalendarSiteTests(unittest.TestCase):
    def test_calendar_scripts_are_valid_javascript(self):
        if shutil.which("node") is None:
            self.skipTest("Node.js unavailable")
        r=subprocess.run(["node","--check",str(CALENDAR)],text=True,capture_output=True,timeout=20)
        self.assertEqual(r.returncode,0,r.stderr)
        page=PAGE.read_text(encoding="utf-8")
        scripts=re.findall(r"<script>([\\s\\S]*?)</script>",page)
        self.assertEqual(len(scripts),1)
        r=subprocess.run(["node","--check","-"],input=scripts[0],text=True,capture_output=True,timeout=20)
        self.assertEqual(r.returncode,0,r.stderr)

    def test_protected_calendar_stays_in_browser(self):
        js=CALENDAR.read_text(encoding="utf-8")
        page=PAGE.read_text(encoding="utf-8")
        self.assertIn("https://www.googleapis.com/auth/calendar.readonly",js)
        self.assertIn("https://www.googleapis.com/calendar/v3/calendars/primary/events",js)
        self.assertIn("https://accounts.google.com/gsi/client",page)
        self.assertIn("RadioCalendar.speak",page)
        self.assertIn("private_calendar",page)
        self.assertIn("window.RadioCalendar.getNarration()",page)
        self.assertNotIn("localStorage.setItem(CONFIG_KEY,token)",js)
        self.assertNotIn("github.com/api",js)
        self.assertNotIn("script.google.com",js)

    def test_browser_calendar_logic(self):
        if shutil.which("node") is None:
            self.skipTest("Node.js unavailable")
        r=subprocess.run(["node",str(ROOT/"tests"/"calendar_browser_test.js")],
                         text=True,capture_output=True,timeout=20)
        self.assertEqual(r.returncode,0,r.stdout+"\\n"+r.stderr)

if __name__=="__main__":
    unittest.main()
