#!/usr/bin/env python3
"""Install the packaged cocoa desktop app on macOS or Linux.

On macOS, replace /Applications/cocoa.app. To uninstall, move it to the Trash.

On Linux, install the AppImage for this user only, entirely under $HOME.

The point is the icon. GNOME does not ask a window what icon it has if it
can match the window's WM_CLASS to an installed .desktop; it then resolves
`Icon=cocoa` through the icon theme and takes whichever size fits the
surface it is drawing. Without that match it falls back to _NET_WM_ICON,
which carries one size whatever it is handed, and every dock scales it
itself. That fallback is the blurry one.

So: the AppImage onto PATH, every size into the theme, and the .desktop
whose StartupWMClass matches what the window reports (see the executableName
and productName notes in electron-builder.yml).

To undo the Linux installation:
    rm ~/.local/bin/cocoa ~/.local/share/applications/cocoa.desktop
    rm ~/.local/share/icons/hicolor/*/apps/cocoa.png
"""

import argparse
import ctypes
import os
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tempfile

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


def install_mac(package):
    # Query the hardware even when Python or Node is running under Rosetta.
    arm64 = subprocess.check_output(["sysctl", "-in", "hw.optional.arm64"]).strip() == b"1"
    if package:
        arch = "--arm64" if arm64 else "--x64"
        subprocess.run(["npm", "run", "package:dir", "--", arch], cwd=APP_DIR, check=True)
    source = RELEASE_DIR / ("mac-arm64" if arm64 else "mac") / "cocoa.app"
    target = Path("/Applications/cocoa.app")
    replace_mac_app(source, target)
    print(f"installed {target}")


def check_mac_app(bundle):
    with (bundle / "Contents/Info.plist").open("rb") as info:
        if plistlib.load(info).get("CFBundleIdentifier") != "dev.cocoa.electron":
            sys.exit(f"unexpected application at {bundle}")


def replace_mac_app(source, target):
    # Copy on the destination volume so a failed copy leaves the app intact.
    # Swap whole bundles atomically, then discard the old one with the temp dir.
    with tempfile.TemporaryDirectory(dir=target.parent, prefix=".cocoa-") as temp:
        staged = Path(temp) / target.name
        subprocess.run(["ditto", source, staged], check=True)
        check_mac_app(staged)
        contents = staged / "Contents"
        if not os.access(contents / "MacOS/cocoa", os.X_OK) or not (
            contents / "Resources/app.asar"
        ).is_file():
            sys.exit(f"incomplete application at {source}")
        if target.is_symlink():
            sys.exit(f"refusing to replace symlink {target}")
        if not target.exists():
            staged.rename(target)
            return
        check_mac_app(target)
        rename = ctypes.CDLL(None, use_errno=True).renamex_np
        rename.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_uint]
        RENAME_SWAP = 0x00000002  # macOS <sys/stdio.h>
        if rename(os.fsencode(staged), os.fsencode(target), RENAME_SWAP) != 0:
            error = ctypes.get_errno()
            raise OSError(error, os.strerror(error), target)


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


def install_linux(package):
    if package:
        subprocess.run(["npm", "run", "package"], cwd=APP_DIR, check=True)
    install_binary()
    install_icons()
    install_desktop_entry()
    refresh_caches()
    print(f"installed {BIN} — run it as 'cocoa', or find it in Activities")


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--package", action="store_true", help="build before installing")
    args = parser.parse_args()
    if sys.platform == "darwin":
        install_mac(args.package)
    elif sys.platform == "linux":
        install_linux(args.package)
    else:
        sys.exit(f"installation is not supported on {sys.platform}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, plistlib.InvalidFileException, subprocess.CalledProcessError) as error:
        sys.exit(f"installation failed: {error}")
