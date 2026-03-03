#!/bin/zsh
# set-status.sh — Change task status by updating frontmatter
# Usage: set-status.sh <todo|doing|done> <file-or-uuid...> [--cascade]
set -euo pipefail

source "${0:a:h}/_common.sh"

if [[ $# -lt 2 ]]; then
    echo "Usage: set-status.sh <todo|doing|done> <file-or-uuid...> [--cascade]" >&2
    exit 1
fi

NEW_STATUS="$1"
shift

case "$NEW_STATUS" in
    todo|doing|done) ;;
    *)
        echo "Error: Invalid status '$NEW_STATUS'. Must be: todo, doing, done" >&2
        exit 1
        ;;
esac

CASCADE=0
FILES=()
for arg in "$@"; do
    if [[ "$arg" == "--cascade" ]]; then
        CASCADE=1
    else
        FILES+=("$arg")
    fi
done

if [[ ${#FILES[@]} -eq 0 ]]; then
    echo "Error: No files specified" >&2
    exit 1
fi

resolve_scope --all

update_count=0

update_task() {
    local file="$1"
    local cascaded="${2:-}"

    if ! parse_frontmatter "$file"; then
        echo "Warning: Skipped (no frontmatter): $(basename "$file")" >&2
        return
    fi

    if [[ "$FM_STATUS" == "$NEW_STATUS" ]]; then
        echo "Skipped (already $NEW_STATUS): $(basename "$file")"
        return
    fi

    local saved_children=("${FM_CHILDREN[@]}")

    update_frontmatter_status "$file" "$NEW_STATUS"

    update_count=$((update_count + 1))
    if [[ -n "$cascaded" ]]; then
        echo "Updated: $(basename "$file") -> $NEW_STATUS (cascaded)"
    else
        echo "Updated: $(basename "$file") -> $NEW_STATUS"
    fi

    if [[ $CASCADE -eq 1 && ${#saved_children[@]} -gt 0 ]]; then
        for child_uuid in "${saved_children[@]}"; do
            local child_file
            child_file=$(resolve_uuid "$child_uuid")
            if [[ -n "$child_file" ]]; then
                update_task "$child_file" "cascaded"
            else
                echo "Warning: Child UUID not found: $child_uuid" >&2
            fi
        done
    fi
}

for file_arg in "${FILES[@]}"; do
    local resolved=$(resolve_file "$file_arg") || exit 1
    update_task "$resolved"
done

echo ""
echo "$update_count task(s) updated."
