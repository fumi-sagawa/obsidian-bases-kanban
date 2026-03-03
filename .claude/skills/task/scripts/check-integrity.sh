#!/bin/zsh
# check-integrity.sh — Validate task file integrity and relationships
# Usage: check-integrity.sh [--scope <name>|--all] [--fix]
set -euo pipefail

source "${0:a:h}/_common.sh"

# Parse arguments
FIX_MODE=0
SCOPE_ARGS=()
local expect_scope=0
for arg in "$@"; do
    if [[ $expect_scope -eq 1 ]]; then
        SCOPE_ARGS+=("--scope" "$arg")
        expect_scope=0
        continue
    fi
    case "$arg" in
        --fix) FIX_MODE=1 ;;
        --scope) expect_scope=1 ;;
        --all|all) SCOPE_ARGS+=("$arg") ;;
    esac
done
[[ ${#SCOPE_ARGS[@]} -eq 0 ]] && SCOPE_ARGS=("--all")

resolve_scope "${SCOPE_ARGS[@]}"

# Collect all task data
typeset -A FILE_EXISTS FILE_TITLE FILE_ASSIGNEE FILE_ID FILE_STATUS FILE_PARENT FILE_CHILDREN UUID_TO_FILE UUID_COUNT
ALL_FILES=()
ISSUES=()

scanned=0

while IFS= read -r file; do
    [[ -n "$file" ]] || continue
    scanned=$((scanned + 1))
    FILE_EXISTS[$file]=1

    if ! parse_frontmatter "$file"; then
        ISSUES+=("missing_frontmatter|$file|File does not have YAML frontmatter")
        continue
    fi

    ALL_FILES+=("$file")
    FILE_TITLE[$file]="$FM_TITLE"
    FILE_ASSIGNEE[$file]="$FM_ASSIGNEE"
    FILE_ID[$file]="$FM_ID"
    FILE_STATUS[$file]="$FM_STATUS"

    # Extract UUID from filename
    local filename_uuid=$(extract_uuid "$file")

    # Check id field matches filename UUID
    if [[ -n "$FM_ID" && -n "$filename_uuid" && "$FM_ID" != "$filename_uuid" ]]; then
        ISSUES+=("id_mismatch|$file|Frontmatter id '$FM_ID' does not match filename UUID '$filename_uuid'")
    fi

    # Check id field exists
    if [[ -z "$FM_ID" ]]; then
        ISSUES+=("missing_id|$file|Frontmatter id field is empty or missing")
    fi

    # Track UUID uniqueness
    if [[ -n "$filename_uuid" ]]; then
        UUID_COUNT[$filename_uuid]=$(( ${UUID_COUNT[$filename_uuid]:-0} + 1 ))
        UUID_TO_FILE[$filename_uuid]="$file"
    fi

    # Check status is valid
    if [[ -z "$FM_STATUS" ]]; then
        ISSUES+=("missing_status|$file|Status field is empty or missing")
    elif [[ "$FM_STATUS" != "todo" && "$FM_STATUS" != "doing" && "$FM_STATUS" != "done" ]]; then
        ISSUES+=("invalid_status|$file|Status '$FM_STATUS' is not valid (must be: todo, doing, done)")
    fi

    # Validate assignee
    if [[ -z "$FM_ASSIGNEE" ]]; then
        ISSUES+=("empty_assignee|$file|Assignee is empty (required field)")
    fi

    # Store parent UUID
    if [[ -n "$FM_PARENT" ]]; then
        FILE_PARENT[$file]="$FM_PARENT"
    fi

    # Store children UUIDs
    if [[ ${#FM_CHILDREN[@]} -gt 0 ]]; then
        local children_str=""
        for child in "${FM_CHILDREN[@]}"; do
            if [[ -n "$children_str" ]]; then
                children_str="${children_str}|${child}"
            else
                children_str="${child}"
            fi
        done
        FILE_CHILDREN[$file]="$children_str"
    fi
done < <(list_task_files)

# Check UUID uniqueness
for uuid count in "${(@kv)UUID_COUNT}"; do
    if [[ $count -gt 1 ]]; then
        ISSUES+=("duplicate_uuid|GLOBAL|UUID '$uuid' is used by $count files")
    fi
done

# Cross-reference checks
for file in "${ALL_FILES[@]}"; do
    local parent_uuid="${FILE_PARENT[$file]:-}"

    if [[ -n "$parent_uuid" ]]; then
        if [[ -z "${UUID_TO_FILE[$parent_uuid]:-}" ]]; then
            ISSUES+=("missing_parent_ref|$file|Parent UUID '$parent_uuid' does not resolve to any task file")
        fi
    fi

    local children_str="${FILE_CHILDREN[$file]:-}"
    if [[ -n "$children_str" ]]; then
        local child_list=("${(@s:|:)children_str}")
        for child_uuid in "${child_list[@]}"; do
            if [[ -z "${UUID_TO_FILE[$child_uuid]:-}" ]]; then
                ISSUES+=("missing_child_ref|$file|Child UUID '$child_uuid' does not resolve to any task file")
            fi
        done
    fi

    # Check asymmetric parent
    if [[ -n "$parent_uuid" && -n "${UUID_TO_FILE[$parent_uuid]:-}" ]]; then
        local parent_file="${UUID_TO_FILE[$parent_uuid]}"
        local parent_children="${FILE_CHILDREN[$parent_file]:-}"
        local my_uuid=$(extract_uuid "$file")
        if [[ -n "$parent_children" ]]; then
            local found=0
            local pchildren=("${(@s:|:)parent_children}")
            for pc in "${pchildren[@]}"; do
                [[ "$pc" == "$my_uuid" ]] && found=1 && break
            done
            if [[ $found -eq 0 ]]; then
                ISSUES+=("asymmetric_parent|$file|Lists parent '$parent_uuid' but parent's children does not include '$my_uuid'")
            fi
        else
            ISSUES+=("asymmetric_parent|$file|Lists parent '$parent_uuid' but parent has no children list")
        fi
    fi

    # Check asymmetric child
    if [[ -n "$children_str" ]]; then
        local child_list=("${(@s:|:)children_str}")
        local my_uuid=$(extract_uuid "$file")
        for child_uuid in "${child_list[@]}"; do
            if [[ -n "${UUID_TO_FILE[$child_uuid]:-}" ]]; then
                local child_file="${UUID_TO_FILE[$child_uuid]}"
                local child_parent="${FILE_PARENT[$child_file]:-}"
                if [[ "$child_parent" != "$my_uuid" ]]; then
                    ISSUES+=("asymmetric_child|$file|Lists child '$child_uuid' but child's parent is '${child_parent:-empty}'")
                fi
            fi
        done
    fi
done

# Count issues by type
typeset -A ISSUE_COUNTS
for issue in "${ISSUES[@]}"; do
    local type="${issue%%|*}"
    ISSUE_COUNTS[$type]=$(( ${ISSUE_COUNTS[$type]:-0} + 1 ))
done

# Output results
echo "Scanned: $scanned files"
echo "Issues: ${#ISSUES[@]}"
echo ""

if [[ ${#ISSUES[@]} -gt 0 ]]; then
    typeset -A PRINTED_TYPE
    for issue in "${ISSUES[@]}"; do
        local type="${issue%%|*}"
        local rest="${issue#*|}"
        local file="${rest%%|*}"
        local detail="${rest#*|}"

        if [[ -z "${PRINTED_TYPE[$type]:-}" ]]; then
            echo "### $type (${ISSUE_COUNTS[$type]})"
            PRINTED_TYPE[$type]=1
        fi
        if [[ "$file" == "GLOBAL" ]]; then
            echo "  - $detail"
        else
            echo "  - $(basename "$file"): $detail"
        fi
    done

    echo ""
    echo "Summary:"
    for type count in "${(@kv)ISSUE_COUNTS}"; do
        echo "  $type: $count"
    done
fi

# Fix mode
if [[ $FIX_MODE -eq 1 && ${#ISSUES[@]} -gt 0 ]]; then
    echo ""
    echo "--- Applying fixes ---"
    fixed=0

    for issue in "${ISSUES[@]}"; do
        local type="${issue%%|*}"
        local rest="${issue#*|}"
        local file="${rest%%|*}"

        case "$type" in
            id_mismatch|missing_id)
                if [[ -f "$file" ]]; then
                    local correct_uuid=$(extract_uuid "$file")
                    if [[ -n "$correct_uuid" ]]; then
                        awk -v uuid="$correct_uuid" '
                        BEGIN { in_fm = 0; fm_count = 0 }
                        /^---$/ { fm_count++; if (fm_count==1) in_fm=1; if (fm_count==2) in_fm=0; print; next }
                        in_fm && /^id:/ { print "id: " uuid; next }
                        { print }
                        ' "$file" > "${file}.tmp" && mv "${file}.tmp" "$file"
                        echo "Fixed: $(basename "$file") — id set to $correct_uuid"
                        fixed=$((fixed + 1))
                    fi
                fi
                ;;
        esac
    done

    echo ""
    echo "$fixed fix(es) applied."
fi

# Exit code
[[ ${#ISSUES[@]} -gt 0 ]] && exit 1
exit 0
