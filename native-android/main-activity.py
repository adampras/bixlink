#!/usr/bin/env python3
"""Sets the main screen's Android settings in AndroidManifest.xml.

The Capacitor template writes `<activity` and its settings on separate lines, so a
text replace that expects `<activity ` on one line changes nothing and the APK is
built without them. This finds the MainActivity tag whatever its layout, sets each
setting once, and fails the build when one is still missing.
"""
import re
import sys

WANT = {
    "android:launchMode": "singleTask",
    # A BIXTOK LIVE keeps playing in a floating window over other apps.
    "android:supportsPictureInPicture": "true",
    "android:resizeableActivity": "true",
    # An incoming BIX CALL may light up a locked phone.
    "android:showWhenLocked": "true",
    "android:turnScreenOn": "true",
}


def patch(xml: str) -> str:
    tags = [m for m in re.finditer(r"<activity\b[^>]*>", xml) if re.search(r'android:name="[^"]*\.MainActivity"', m.group(0))]
    if len(tags) != 1:
        raise SystemExit(f"Expected one MainActivity tag, found {len(tags)}")
    tag = tags[0].group(0)
    for name, value in WANT.items():
        attr = f'{name}="{value}"'
        if re.search(rf'{re.escape(name)}="[^"]*"', tag):
            tag = re.sub(rf'{re.escape(name)}="[^"]*"', attr, tag)
        else:
            tag = tag.replace("<activity", f"<activity {attr}", 1)
    out = xml[: tags[0].start()] + tag + xml[tags[0].end():]
    for name, value in WANT.items():
        if f'{name}="{value}"' not in tag:
            raise SystemExit(f"{name} is missing from MainActivity")
    return out


if __name__ == "__main__":
    path = sys.argv[1]
    with open(path, encoding="utf-8") as f:
        src = f.read()
    with open(path, "w", encoding="utf-8") as f:
        f.write(patch(src))
