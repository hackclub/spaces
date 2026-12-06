#!/bin/bash
find /config -maxdepth 8 -type f -name '~*.lck' -delete 2>/dev/null || true
