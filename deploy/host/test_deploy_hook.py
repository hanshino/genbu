"""python -m unittest deploy/host/test_deploy_hook.py  (stdlib only, no server started)"""

import hashlib
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import deploy_hook as dh

SECRET = b"s" * 64


class VerifierTest(unittest.TestCase):
    def setUp(self):
        self.now = 1_800_000_000
        self.v = dh.Verifier(SECRET, now=lambda: self.now)

    def signed(self, body=b'{"repo":"genbu"}', ts=None):
        ts = str(self.now if ts is None else ts)
        return ts, dh.sign(SECRET, ts, body), body

    def test_good_signature_is_accepted_once(self):
        ts, sig, body = self.signed()
        self.assertIsNone(self.v.check(ts, sig, body))
        self.assertEqual(self.v.check(ts, sig, body), "replayed")

    def test_signature_matches_openssl_form(self):
        # what CI computes: printf '%s.%s' "$ts" "$body" | openssl dgst -sha256 -hmac "$secret"
        import hmac

        expect = hmac.new(SECRET, b"123.abc", hashlib.sha256).hexdigest()
        self.assertEqual(dh.sign(SECRET, "123", b"abc"), expect)

    def test_uppercase_hex_is_fine(self):
        ts, sig, body = self.signed()
        self.assertIsNone(self.v.check(ts, sig.upper(), body))

    def test_refusals(self):
        ts, sig, body = self.signed()
        self.assertEqual(self.v.check(None, sig, body), "missing signature headers")
        self.assertEqual(self.v.check("x", sig, body), "bad timestamp")
        self.assertEqual(self.v.check(ts, sig, body + b" "), "bad signature")
        self.assertEqual(self.v.check(ts, dh.sign(b"other" * 10, ts, body), body), "bad signature")
        old_ts, old_sig, _ = self.signed(ts=self.now - dh.WINDOW - 1)
        self.assertEqual(self.v.check(old_ts, old_sig, body), "timestamp outside the window")
        new_ts, new_sig, _ = self.signed(ts=self.now + dh.WINDOW + 1)
        self.assertEqual(self.v.check(new_ts, new_sig, body), "timestamp outside the window")

    def test_seen_signatures_expire(self):
        ts, sig, body = self.signed()
        self.assertIsNone(self.v.check(ts, sig, body))
        self.now += 3 * dh.WINDOW
        ts2, sig2, _ = self.signed()
        self.assertIsNone(self.v.check(ts2, sig2, body))
        self.assertNotIn(sig, self.v.seen)


class DbShaTest(unittest.TestCase):
    def test_hash_and_cache_follow_the_file(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "tthol.sqlite"
            p.write_bytes(b"one")
            self.assertEqual(dh.db_sha256(p), hashlib.sha256(b"one").hexdigest())
            p.write_bytes(b"two!")
            self.assertEqual(dh.db_sha256(p), hashlib.sha256(b"two!").hexdigest())
            self.assertIsNone(dh.db_sha256(Path(d) / "missing"))


if __name__ == "__main__":
    unittest.main()
