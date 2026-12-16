#!/bin/sh
set -eu

profile=/etc/apparmor.d/blind-up-desktop
source=/usr/lib/blind-up-desktop/resources/blind-up-desktop.apparmor
profiles=/sys/kernel/security/apparmor/profiles

case "${1:-}" in
    configure|abort-remove)
        if [ -d /etc/apparmor.d ]; then
            install -m 0644 "$source" "$profile"
            if [ -r "$profiles" ]; then
                apparmor_parser --replace --skip-read-cache "$profile"
            fi
        fi
        ;;
    remove)
        if [ -f "$profile" ]; then
            if [ -r "$profiles" ] && grep -q '^blind-up-desktop ' "$profiles"; then
                apparmor_parser --remove "$profile"
            fi
            rm -f "$profile"
        fi
        ;;
esac
