#!/usr/bin/env python3
"""Put the packaged AppImage where this Linux desktop can find it, for this user only.

No root, nothing outside $HOME.

The point is the icon. GNOME does not ask a window what icon it has if it
can match the window's WM_CLASS to an installed .desktop; it then resolves
`Icon=cocoa` through the icon theme and takes whichever size fits the
surface it is drawing. Without that match it falls back to _NET_WM_ICON,
which carries one size whatever it is handed, and every dock scales it
itself. That fallback is the blurry one.

So: the AppImage onto PATH, every size into the theme, and the .desktop
whose StartupWMClass matches what the window reports (see the executableName
and productName notes in electron-builder.yml).

To undo it:
    rm ~/.local/bin/cocoa ~/.local/share/applications/cocoa.desktop
    rm ~/.local/share/icons/hicolor/*/apps/cocoa.png
"""

import argparse
from pathlib import Path
import shutil
import subprocess
import sys

APP_DIR = Path(__file__).resolve().parent.parent
RELEASE_DIR = APP_DIR / "release.noindex"
ICONS_DIR = APP_DIR / "build" / "icons"

BIN = Path.home() / ".local" / "bin" / "cocoa"
APPLICATIONS = Path.home() / ".local" / "share" / "applications"
HICOLOR = Path.home() / ".local" / "share" / "icons" / "hicolor"

DESKTOP_ENTRY = """\
[Desktop Entry]
Type=Application
Name=cocoa
Comment=A desktop workbench for experiments that live on your own machine
Exec={bin} %F
Icon=cocoa
Terminal=false
Categories=Development;
StartupWMClass=cocoa
"""


def install_binary():
    appimages = sorted(RELEASE_DIR.glob("*.AppImage"))
    if not appimages:
        sys.exit(f"no AppImage in {RELEASE_DIR}/")
    BIN.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy(appimages[0], BIN)
    BIN.chmod(BIN.stat().st_mode | 0o111)


def install_icons():
    for png in sorted(ICONS_DIR.glob("*x*.png")):
        apps = HICOLOR / png.stem / "apps"
        apps.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(png, apps / "cocoa.png")


def install_desktop_entry():
    APPLICATIONS.mkdir(parents=True, exist_ok=True)
    (APPLICATIONS / "cocoa.desktop").write_text(DESKTOP_ENTRY.format(bin=BIN))


def refresh_caches():
    # Best effort: not every desktop ships these tools, and a failed refresh
    # leaves the files installed.
    for command in (
        ["update-desktop-database", str(APPLICATIONS)],
        ["gtk-update-icon-cache", "-f", "-t", str(HICOLOR)],
    ):
        try:
            subprocess.run(command, stderr=subprocess.DEVNULL)
        except FileNotFoundError:
            pass


def main():
    argparse.ArgumentParser(description=__doc__.splitlines()[0]).parse_args()
    install_binary()
    install_icons()
    install_desktop_entry()
    refresh_caches()
    print(f"installed {BIN} — run it as 'cocoa', or find it in Activities")


if __name__ == "__main__":
    main()
