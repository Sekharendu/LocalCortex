#!/usr/bin/env bash
# Appends GitHub's repo traffic (views and clones, last 14 days, which is all GitHub keeps) to
# launch/traffic.csv, one row per day; days already in the file are skipped. Run it weekly.
# Needs gh signed in with push access to the repo.
set -euo pipefail
repo="${1:-Sekharendu/LocalCortex}"
out="$(dirname "$0")/../launch/traffic.csv"
mkdir -p "$(dirname "$out")"
[ -f "$out" ] || echo "day,views,unique_views,clones,unique_clones" > "$out"

views="$(gh api "repos/$repo/traffic/views" --jq '.views[] | "\(.timestamp[0:10]) \(.count) \(.uniques)"')"
clones="$(gh api "repos/$repo/traffic/clones" --jq '.clones[] | "\(.timestamp[0:10]) \(.count) \(.uniques)"')"

# Join on day; a day missing from one list counts 0 there. Today is skipped: it is still changing.
today="$(date -u +%F)"
join -a1 -a2 -e 0 -o 0,1.2,1.3,2.2,2.3 <(sort <<<"$views") <(sort <<<"$clones") \
  | while read -r day v uv c uc; do
      [ "$day" = "$today" ] && continue
      grep -q "^$day," "$out" || echo "$day,$v,$uv,$c,$uc" >> "$out"
    done
echo "Saved to $out"
tail -n 15 "$out"
