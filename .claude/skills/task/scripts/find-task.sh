#!/bin/zsh
# find-task.sh — Find task files by partial name or UUID
# Usage: find-task.sh <partial-name> [--scope <name>|--all]
set -euo pipefail

source "${0:a:h}/_common.sh"

if [[ $# -lt 1 ]]; then
    echo "Usage: find-task.sh <partial-name> [--scope <name>|--all]" >&2
    exit 1
fi

PARTIAL="$1"
shift

# Parse scope flags — default to --all for find
SCOPE_ARGS=()
local expect_scope=0
for arg in "$@"; do
    if [[ $expect_scope -eq 1 ]]; then
        SCOPE_ARGS+=("--scope" "$arg")
        expect_scope=0
        continue
    fi
    case "$arg" in
        --scope) expect_scope=1 ;;
        --all|all) SCOPE_ARGS+=("$arg") ;;
    esac
done
[[ ${#SCOPE_ARGS[@]} -eq 0 ]] && SCOPE_ARGS=("--all")

resolve_scope "${SCOPE_ARGS[@]}"

# Search by filename or UUID
MATCHES=()
while IFS= read -r m; do
    [[ -n "$m" ]] && MATCHES+=("$m")
done < <(find_task_file "$PARTIAL")

# If no filename matches, search by title
if [[ ${#MATCHES[@]} -eq 0 ]]; then
    local partial_lower="${(L)PARTIAL}"
    while IFS= read -r file; do
        [[ -n "$file" ]] || continue
        if parse_frontmatter "$file"; then
            local title_lower="${(L)FM_TITLE}"
            if [[ "$title_lower" == *"$partial_lower"* ]]; then
                MATCHES+=("$file")
            fi
        fi
    done < <(list_task_files)
fi

if [[ ${#MATCHES[@]} -eq 0 ]]; then
    echo "No tasks found matching: $PARTIAL" >&2
    exit 1
fi

# Print header
printf "FILE\tTITLE\tSTATUS\tSCOPE\n"

for file in "${MATCHES[@]}"; do
    if parse_frontmatter "$file"; then
        scope=$(scope_label "$file")
        printf "%s\t%s\t%s\t%s\n" "$file" "$FM_TITLE" "$FM_STATUS" "$scope"
    fi
done
