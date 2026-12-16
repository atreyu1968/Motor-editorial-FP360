import hashlib
import importlib.util
import unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location("expected",Path(__file__).with_name("expected-bundle-hashes.py"))
m=importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

class ExpectedHashes(unittest.TestCase):
    def test_exact_package_bytes(self):
        raw=b"MZheader"+m.TOKEN+b"payload"+m.TOKEN
        hashes=m.expected_hashes(raw)
        self.assertEqual(hashes["marker_offset"],8)
        self.assertEqual(hashes["raw"],hashlib.sha256(raw).hexdigest())
        for kind,marker in m.REPLACEMENTS.items():
            expected=b"MZheader"+marker+b"payload"+m.TOKEN
            self.assertEqual(hashes[kind],hashlib.sha256(expected).hexdigest())
            self.assertNotEqual(hashes[kind],hashlib.sha256(expected+b"unexpected").hexdigest())
        self.assertNotEqual(hashes["nsis"],hashes["msi"])
    def test_reject_invalid_reference(self):
        for data in [b"not PE"+m.TOKEN,b"MZwithout marker",b"MZ"+m.REPLACEMENTS["nsis"]]:
            with self.assertRaises(ValueError):
                m.expected_hashes(data)
if __name__=="__main__":
    unittest.main()
