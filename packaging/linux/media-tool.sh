#!/bin/sh
set -eu

tools=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
export LD_LIBRARY_PATH="$tools/lib"
exec "$tools/libexec/${0##*/}" "$@"
