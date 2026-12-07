"""Background companion logs carry a time and name the step that timed out."""
import io
import re
import subprocess
import unittest

from companion import Stamped
from sync import upload_status


class CompanionLogTests(unittest.TestCase):
    def test_each_line_gets_one_timestamp(self):
        out = io.StringIO()
        log = Stamped(out)
        log.write('first\nsec')
        log.write('ond\n')
        lines = out.getvalue().splitlines()
        self.assertEqual(len(lines), 2)
        self.assertTrue(all(re.match(r'\d{4}-\d\d-\d\d \d\d:\d\d:\d\d ', line) for line in lines))
        self.assertTrue(lines[1].endswith(' second'))

    def test_timeout_names_the_script(self):
        error = subprocess.TimeoutExpired(['luajit', '/addons/gear_export.lua', 'data'], 60)
        self.assertEqual(upload_status(error), 'TimeoutExpired: gear_export.lua after 60s')


if __name__ == '__main__':
    unittest.main()
