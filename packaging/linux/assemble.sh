#!/bin/sh
set -eu

version=$(.venv/bin/python -c 'import tomllib; print(tomllib.load(open("pyproject.toml", "rb"))["project"]["version"])')
tools=/package/opt/blind-up/media-tools
doc=/package/usr/share/doc/blind-up

install -d /package/DEBIAN /package/usr/bin /package/usr/share/applications \
    /package/usr/share/pixmaps "$tools/bin" "$tools/lib" "$doc/licenses" /out
ln -s /opt/blind-up/blind-up /package/usr/bin/blind-up
install -m 644 packaging/linux/blind-up.desktop /package/usr/share/applications/
install -m 644 app/static/brand/blindup-dark.png /package/usr/share/pixmaps/blind-up.png
install -m 755 packaging/linux/media-tool.sh "$tools/bin/ffmpeg"
ln -s ffmpeg "$tools/bin/ffprobe"
cp -a /ffmpeg-libs/*.so.* "$tools/lib/"

install -m 644 LICENSE "$doc/copyright"
install -m 644 packaging/linux/NOTICE "$doc/NOTICE"
install -m 644 /ffmpeg-source/COPYING.LGPLv2.1 "$doc/licenses/FFmpeg-LGPL-2.1"
for component in python3.11 libpython3.11 libpython3.11-stdlib libtcl8.6 libtk8.6; do
    if [ -f "/usr/share/doc/$component/copyright" ]; then
        install -m 644 "/usr/share/doc/$component/copyright" "$doc/licenses/$component"
    fi
done
.venv/bin/python packaging/linux/copy-notices.py "$doc/licenses"

install -m 644 packaging/linux/build-ffmpeg.sh /ffmpeg-source/
tar -cJf /out/blind-up-ffmpeg-source.tar.xz -C /ffmpeg-source \
    ffmpeg-7.1.6.tar.xz build-ffmpeg.sh COPYING.LGPLv2.1

cat > /package/DEBIAN/control <<EOF
Package: blind-up
Version: $version
Architecture: amd64
Maintainer: BLIND UP <ChristianPRO1982@users.noreply.github.com>
Section: games
Priority: optional
Depends: libc6 (>= 2.36), libx11-6, libxext6, libxft2, libxrender1, libxss1, xdg-utils, zlib1g
Homepage: https://github.com/ChristianPRO1982/blind-up
Description: Local music quiz for one host
 Prepare and play a blind test from an audio library on your own computer.
EOF

cd /out
dpkg-deb --root-owner-group --threads-max=4 --build /package blind-up-linux-amd64.deb
sha256sum blind-up-linux-amd64.deb > blind-up-linux-amd64.deb.sha256
