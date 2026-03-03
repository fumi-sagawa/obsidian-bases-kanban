#!/bin/zsh
# tree-tasks.sh — Display task hierarchy as a tree
# Usage: tree-tasks.sh [--scope <name>|--all]
set -euo pipefail

source "${0:a:h}/_common.sh"

# Parse scope flags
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

resolve_scope "${SCOPE_ARGS[@]}"

# Collect all tasks using associative arrays
typeset -A TASK_TITLE TASK_STATUS TASK_ASSIGNEE TASK_PARENT_UUID TASK_CHILDREN_UUIDS TASK_SCOPE TASK_UUID UUID_TO_FILE
ALL_FILES=()

while IFS= read -r file; do
    [[ -n "$file" ]] || continue

    if parse_frontmatter "$file"; then
        ALL_FILES+=("$file")
        TASK_TITLE[$file]="$FM_TITLE"
        TASK_STATUS[$file]="$FM_STATUS"
        TASK_ASSIGNEE[$file]="${FM_ASSIGNEE:--}"
        TASK_SCOPE[$file]=$(scope_label "$file")

        local uuid=$(extract_uuid "$file")
        TASK_UUID[$file]="$uuid"
        UUID_TO_FILE[$uuid]="$file"

        [[ -n "$FM_PARENT" ]] && TASK_PARENT_UUID[$file]="$FM_PARENT"

        if [[ ${#FM_CHILDREN[@]} -gt 0 ]]; then
            local children_str=""
            for child in "${FM_CHILDREN[@]}"; do
                if [[ -n "$children_str" ]]; then
                    children_str="${children_str}|${child}"
                else
                    children_str="${child}"
                fi
            done
            TASK_CHILDREN_UUIDS[$file]="$children_str"
        fi
    fi
done < <(list_task_files)

# Identify root tasks and standalone tasks
ROOT_TASKS=()
STANDALONE_TASKS=()

for file in "${ALL_FILES[@]}"; do
    local parent="${TASK_PARENT_UUID[$file]:-}"
    local children="${TASK_CHILDREN_UUIDS[$file]:-}"

    if [[ -z "$parent" && -n "$children" ]]; then
        ROOT_TASKS+=("$file")
    elif [[ -z "$parent" && -z "$children" ]]; then
        STANDALONE_TASKS+=("$file")
    fi
done

# Print tree
printed_any=0

for root in "${ROOT_TASKS[@]}"; do
    [[ $printed_any -eq 1 ]] && echo ""
    printed_any=1

    local name=$(basename "$root" .md)
    local st="${TASK_STATUS[$root]}"
    local assignee="${TASK_ASSIGNEE[$root]}"
    echo "$name ($st, $assignee)"

    local children_str="${TASK_CHILDREN_UUIDS[$root]:-}"
    if [[ -n "$children_str" ]]; then
        local child_uuids=("${(@s:|:)children_str}")
        local total=${#child_uuids[@]}
        local idx=0

        for child_uuid in "${child_uuids[@]}"; do
            idx=$((idx + 1))

            local child_file="${UUID_TO_FILE[$child_uuid]:-}"
            local child_name="(unresolved: $child_uuid)"
            local child_status="?"
            local child_assignee="-"

            if [[ -n "$child_file" ]]; then
                child_name=$(basename "$child_file" .md)
                child_status="${TASK_STATUS[$child_file]:-?}"
                child_assignee="${TASK_ASSIGNEE[$child_file]:--}"
            fi

            local prefix=""
            if [[ -n "$child_file" ]]; then
                local parent_scope="${TASK_SCOPE[$root]:-root}"
                local child_scope="${TASK_SCOPE[$child_file]:-root}"
                [[ "$parent_scope" != "$child_scope" ]] && prefix="[$child_scope] "
            fi

            if [[ $idx -eq $total ]]; then
                echo "└── ${prefix}${child_name} ($child_status, $child_assignee)"
            else
                echo "├── ${prefix}${child_name} ($child_status, $child_assignee)"
            fi
        done
    fi
done

# Print standalone tasks
if [[ ${#STANDALONE_TASKS[@]} -gt 0 ]]; then
    [[ $printed_any -eq 1 ]] && echo ""
    echo "── Standalone ──"
    for file in "${STANDALONE_TASKS[@]}"; do
        local name=$(basename "$file" .md)
        local st="${TASK_STATUS[$file]}"
        local assignee="${TASK_ASSIGNEE[$file]}"
        local scope="${TASK_SCOPE[$file]}"
        if [[ "$scope" != "root" ]]; then
            echo "- [$scope] $name ($st, $assignee)"
        else
            echo "- $name ($st, $assignee)"
        fi
    done
fi
