"""Hide secret variable values in everything KLA6 stores or shows: console lines, functional results,
setup/teardown results and errors.

Values shorter than MIN_LEN are not masked (masking "1" or "ab" would garble unrelated output).
"""
import json

MASK = "••••••"
MIN_LEN = 4


class Masker:
    def __init__(self, values):
        forms = set()
        for v in values or []:
            v = "" if v is None else str(v)
            if len(v) < MIN_LEN:
                continue
            forms.add(v)
            forms.add(json.dumps(v, ensure_ascii=False)[1:-1])  # as it appears inside a JSON string
            forms.add(json.dumps(v)[1:-1])                      # ... with \\uXXXX escapes
        # longest first, so a secret that contains another secret is replaced as a whole
        self.forms = sorted((f for f in forms if f), key=len, reverse=True)

    def __bool__(self):
        return bool(self.forms)

    def text(self, s):
        if not self.forms or not isinstance(s, str):
            return s
        for f in self.forms:
            if f in s:
                s = s.replace(f, MASK)
        return s

    def obj(self, o):
        """Mask every string inside a JSON-like structure."""
        if not self.forms:
            return o
        if isinstance(o, str):
            return self.text(o)
        if isinstance(o, list):
            return [self.obj(x) for x in o]
        if isinstance(o, dict):
            return {self.text(k) if isinstance(k, str) else k: self.obj(v) for k, v in o.items()}
        return o


def is_masked(value):
    """True when a value contains the mask, i.e. it is (part of) a stored secret that the run only saw hidden."""
    return isinstance(value, str) and MASK in value


NONE = Masker([])
