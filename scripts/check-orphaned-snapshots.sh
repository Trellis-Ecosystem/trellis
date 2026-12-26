#!/usr/bin/env bash
set -euo pipefail

# Check for orphaned contract test snapshots.
# For every snapshot file in contracts/trellis_core/test_snapshots/, verify that a
# test function with the same name still exists in contracts/trellis_core/src/.
# Orphaned snapshots are printed and deleted; the script exits 1 if any are found.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

SNAPSHOT_DIR="contracts/trellis_core/test_snapshots"
SRC_DIR="contracts/trellis_core/src"

if [[ ! -d "${SNAPSHOT_DIR}" ]]; then
  echo "Snapshot directory not found: ${SNAPSHOT_DIR}" >&2
  exit 0
fi

orphans=()

for snapshot in "${SNAPSHOT_DIR}"/*.json; do
  # Handle the case where the glob matches nothing.
  [[ -e "${snapshot}" ]] || continue

  filename="$(basename "${snapshot}")"
  # Strip trailing .json, then trailing .1 (e.g. foo.1.json -> foo)
  test_name="${filename%.json}"
  test_name="${test_name%.1}"

  if ! grep -rqE "fn[[:space:]]+${test_name}[[:space:]]*\(" "${SRC_DIR}" --include='*.rs'; then
    orphans+=("${snapshot}")
  fi
done

if [[ ${#orphans[@]} -gt 0 ]]; then
  echo "Orphaned contract test snapshots found:"
  for orphan in "${orphans[@]}"; do
    echo "  ${orphan}"
    rm -f "${orphan}"
  done
  exit 1
fi

echo "No orphaned contract test snapshots found."
exit 0