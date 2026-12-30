#!/usr/bin/env python3
"""Synthetic edge cases for the stellar hydro validation and remnant reports."""
import csv
import importlib.util
import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
spec = importlib.util.spec_from_file_location("hydro_checks", ROOT / "tests" / "hydro_checks.py")
hydro = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hydro)


class TestSodCoverage(unittest.TestCase):
    def check(self, indices):
        sample, _, _ = hydro.riemann(1, 0, 1, 0.125, 0, 0.1, 1.4)
        with tempfile.TemporaryDirectory() as work:
            def fake_run(_args, _cwd):
                with open(os.path.join(work, "sod.csv"), "w", newline="") as output:
                    writer = csv.writer(output)
                    writer.writerow(["x", "rho", "vx", "P"])
                    for k in indices:
                        x = -0.25 + (k + 0.5) * 0.7 / 35
                        writer.writerow([x, *sample(x / 0.2)])
            with patch.object(hydro, "run", fake_run):
                return hydro.sod("unused", work, True)

    def test_header_only_fails(self):
        self.assertFalse(self.check([])["pass"])

    def test_incomplete_window_fails_even_with_exact_values(self):
        self.assertFalse(self.check(range(22))["pass"])
        self.assertFalse(self.check(range(0, 35, 4))["pass"])

    def test_complete_exact_samples_pass(self):
        self.assertTrue(self.check(range(35))["pass"])


class TestRemnant(unittest.TestCase):
    def run_checkpoint(self, velocities):
        with tempfile.TemporaryDirectory() as work:
            path = Path(work) / "synthetic.bin"
            rows = []
            for x, vx, origin in zip((-1.0, 1.0), velocities, (0.0, 1.0)):
                rows.append((x, 0, 0, vx, 0, 0, 0, 1, 1, -1, 0.5, origin))
            path.write_bytes(struct.pack("<i", len(rows)) + b"".join(struct.pack("<12d", *r) for r in rows))
            result = subprocess.run([sys.executable, "-I", str(ROOT / "tools" / "remnant.py"), str(path)],
                                    capture_output=True, text=True, check=True)
            return json.loads(result.stdout)

    def test_fully_unbound_is_valid_report(self):
        report = self.run_checkpoint((-2.0, 2.0))
        self.assertEqual(report["bound_mass"], 0)
        self.assertEqual(report["unbound_fraction"], 1)
        self.assertEqual(report["unbound_mass"], 1)
        self.assertIsNone(report["remnant_r90"])
        self.assertIsNone(report["central_density"])
        self.assertIsNone(report["inner10pc_from_B"])
        self.assertIsNone(report["spin_J"])

    def test_bound_state_is_still_reported(self):
        report = self.run_checkpoint((0, 0))
        self.assertEqual(report["bound_mass"], 1)
        self.assertEqual(report["unbound_fraction"], 0)
        self.assertIsNotNone(report["remnant_r90"])


if __name__ == "__main__":
    unittest.main()
