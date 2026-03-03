#!/bin/zsh
# list-tasks.sh — List all tasks with frontmatter as TSV
# Usage: list-tasks.sh [--scope <name>|--all] [--status todo|doing|done]
set -euo pipefail

source "${0:a:h}/_common.sh"

# Parse arguments
STATUS_FILTER=""
SCOPE_ARGS=()
local expect_status=0
local expect_scope=0

for arg in "$@"; do
    if [[ $expect_status -eq 1 ]]; then
        STATUS_FILTER="$arg"
        expect_status=0
        continue
    fi
    if [[ $expect_scope -eq 1 ]]; then
        SCOPE_ARGS+=("--scope" "$arg")
        expect_scope=0
        continue
    fi
    case "$arg" in
        --status) expect_status=1 ;;
        --scope) expect_scope=1 ;;
        --all|all) SCOPE_ARGS+=("$arg") ;;
    esac
done

resolve_scope "${SCOPE_ARGS[@]}"

# Print header
printf "FILE\tTITLE\tSTATUS\tASSIGNEE\tCREATED\tPARENT\tCHILDREN_COUNT\tSCOPE\n"

skipped=0

while IFS= read -r file; do
    [[ -n "$file" ]] || continue

    if ! parse_frontmatter "$file"; then
        skipped=$((skipped + 1))
        continue
    fi

    # Status from frontmatter
    local task_status="$FM_STATUS"

    # Apply status filter
    if [[ -n "$STATUS_FILTER" && "$task_status" != "$STATUS_FILTER" ]]; then
        continue
    fi

    child_count=${#FM_CHILDREN[@]}
    scope=$(scope_label "$file")

    printf "%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n" \
        "$file" \
        "$FM_TITLE" \
        "$task_status" \
        "$FM_ASSIGNEE" \
        "$FM_CREATED" \
        "$FM_PARENT" \
        "$child_count" \
        "$scope"

done < <(list_task_files ${STATUS_FILTER:+--status} ${STATUS_FILTER})

if [[ $skipped -gt 0 ]]; then
    echo "Warning: Skipped $skipped file(s) without valid frontmatter" >&2
fi
