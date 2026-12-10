"""KLA6 version. Scheme: docs/VERSIONING.md (SemVer). Bump this on every release, and add a CHANGELOG entry."""
__version__ = "2.0.0-beta.5"
RELEASE_DATE = "2026-11-28"


def same_release(a, b):
    """True when two KLA6 versions are identical (controller and agents should run the same release)."""
    return (a or "").strip() == (b or "").strip()
