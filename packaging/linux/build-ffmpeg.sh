#!/bin/sh
set -eu

./configure \
    --prefix=/opt/blind-up/media-tools \
    --enable-shared --disable-static --disable-network --disable-autodetect --enable-zlib \
    --disable-doc --disable-debug --disable-ffplay --disable-avdevice \
    --disable-everything \
    --enable-protocol=file,pipe \
    --enable-demuxer=aac,flac,mov,mp3 \
    --enable-parser=aac,flac,mpegaudio,mjpeg,png,h264,hevc,av1,opus \
    --enable-decoder=aac,alac,flac,mp3,mp3float,mjpeg,mjpegb,png,bmp,gif,webp,h264,hevc,av1,opus,vorbis,pcm_s16le,pcm_s24le \
    --enable-filter=scale,format \
    --enable-encoder=mjpeg --enable-muxer=image2

make -j"$(nproc)"
make install DESTDIR="${1:?Indiquer le répertoire de destination}"
