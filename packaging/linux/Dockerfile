FROM debian:bookworm-slim AS ffmpeg

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential ca-certificates nasm xz-utils zlib1g-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /sources
ADD --checksum=sha256:d1406dea139dba8b99409d78222272fe25fe30cc5dad7e11c70874f45e4ed17f https://ffmpeg.org/releases/ffmpeg-7.1.6.tar.xz ./
COPY packaging/linux/build-ffmpeg.sh ./
RUN tar -xf ffmpeg-7.1.6.tar.xz \
    && cd ffmpeg-7.1.6 \
    && sh ../build-ffmpeg.sh /stage

FROM debian:bookworm-slim AS package

RUN apt-get update && apt-get install -y --no-install-recommends \
    binutils ca-certificates libpython3.11 python3.11 python3-tk xz-utils \
    && rm -rf /var/lib/apt/lists/*

COPY --from=ghcr.io/astral-sh/uv:0.6.5 /uv /bin/uv

WORKDIR /build
COPY pyproject.toml uv.lock README.md LICENSE ./
RUN uv sync --frozen --no-dev --no-install-project --python /usr/bin/python3.11 \
    && uv pip install --python .venv/bin/python pyinstaller==6.22.3

COPY app ./app
COPY packaging/linux ./packaging/linux
RUN .venv/bin/pyinstaller --noconfirm --clean --onedir --name blind-up \
    --paths /build --collect-submodules uvicorn \
    --add-data app/static:app/static --add-data app/templates:app/templates \
    --distpath /package/opt packaging/linux/launcher.py

COPY --from=ffmpeg /stage/opt/blind-up/media-tools/bin/ /package/opt/blind-up/media-tools/libexec/
COPY --from=ffmpeg /stage/opt/blind-up/media-tools/lib/ /ffmpeg-libs/
COPY --from=ffmpeg /sources/ffmpeg-7.1.6.tar.xz /ffmpeg-source/
COPY --from=ffmpeg /sources/ffmpeg-7.1.6/COPYING.LGPLv2.1 /ffmpeg-source/
RUN sh packaging/linux/assemble.sh

FROM scratch AS artifacts
COPY --from=package /out/ /
