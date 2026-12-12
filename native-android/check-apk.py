#!/usr/bin/env python3
"""Fails the build when the finished APK lacks a setting or class a feature depends on."""
import sys
import zipfile

MANIFEST = ["supportsPictureInPicture", "resizeableActivity", "showWhenLocked", "BixCallActivity", "BixCallService"]
CODE = ["BixPip", "BixCallService"]

z = zipfile.ZipFile(sys.argv[1])
manifest = z.read("AndroidManifest.xml")
code = b"".join(z.read(n) for n in z.namelist() if n.endswith(".dex"))
missing = [k for k in MANIFEST if k.encode() not in manifest and k.encode("utf-16le") not in manifest]
missing += [k for k in CODE if k.encode() not in code]
if missing:
    raise SystemExit("APK is missing: " + ", ".join(missing))
print("APK check passed: floating window and lock-screen call settings are present")
