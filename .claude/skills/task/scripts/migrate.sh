#!/bin/zsh
# migrate.sh — Migrate tasks from frontmatter-based status to folder-based status with UUID filenames
# Usage: migrate.sh [--dry-run]
# This is a one-shot migration script.
set -euo pipefail

source "${0:a:h}/_common.sh"

DRY_RUN=0
[[ "${1:-}" == "--dry-run" ]] && DRY_RUN=1

# All task base directories to process
ALL_TASK_BASES=("$PROJECT_ROOT/$SCOPE_ROOT")
for key rel_path in "${(@kv)DISCOVERED_SCOPES}"; do
    ALL_TASK_BASES+=("$PROJECT_ROOT/$rel_path")
done

# --- Phase 0: Create status subdirectories ---
echo "=== Phase 0: Creating status subdirectories ==="
for base in "${ALL_TASK_BASES[@]}"; do
    [[ -d "$base" ]] || continue
    for sd in "${STATUS_DIRS[@]}"; do
        local target="$base/$sd"
        if [[ ! -d "$target" ]]; then
            if [[ $DRY_RUN -eq 1 ]]; then
                echo "  [dry-run] mkdir -p $target"
            else
                mkdir -p "$target"
                echo "  Created: $target"
            fi
        fi
    done
done

# --- Phase 1: Collect old-format task files and assign UUIDs ---
echo ""
echo "=== Phase 1: Collecting task files & assigning UUIDs ==="

# Old parse_frontmatter that still reads status field
parse_old_frontmatter() {
    local file="$1"
    FM_TITLE="" FM_STATUS="" FM_ASSIGNEE="" FM_CREATED="" FM_PARENT="" FM_CHILDREN=()

    local first_line
    first_line=$(head -1 "$file" 2>/dev/null)
    [[ "$first_line" == "---" ]] || return 1

    local in_frontmatter=0 in_children=0 line_num=0
    while IFS= read -r line; do
        line_num=$((line_num + 1))
        [[ $line_num -eq 1 ]] && { in_frontmatter=1; continue; }
        [[ $in_frontmatter -eq 1 && "$line" == "---" ]] && break

        if [[ $in_children -eq 1 ]]; then
            if [[ "$line" =~ '^[[:space:]]*-[[:space:]]+(.*)' ]]; then
                local child_val="${match[1]}"
                child_val="${child_val#\"}"; child_val="${child_val%\"}"
                child_val="${child_val#\'}"; child_val="${child_val%\'}"
                FM_CHILDREN+=("$child_val")
                continue
            else
                in_children=0
            fi
        fi

        if [[ "$line" =~ '^([a-zA-Z_]+):[[:space:]]*(.*)' ]]; then
            local key="${match[1]}" value="${match[2]}"
            value="${value#\"}"; value="${value%\"}"
            value="${value#\'}"; value="${value%\'}"
            case "$key" in
                title) FM_TITLE="$value" ;;
                status) FM_STATUS="$value" ;;
                assignee) FM_ASSIGNEE="$value" ;;
                created) FM_CREATED="$value" ;;
                parent) FM_PARENT="$value" ;;
                children) FM_CHILDREN=(); [[ "$value" != "[]" ]] && in_children=1 ;;
            esac
        fi
    done < "$file"
    return 0
}

# Collect all old-format .md files (in task base dirs, not in status subdirs)
typeset -A PATH_TO_UUID UUID_SET
OLD_FILES=()

collect_old_files() {
    local base="$1"
    [[ -d "$base" ]] || return
    for file in "$base"/*.md(N); do
        [[ -f "$file" ]] || continue
        # Skip files that already have UUID suffix (already migrated)
        if is_task_file "$file"; then
            echo "  Skipped (already has UUID): $(basename "$file")"
            continue
        fi
        # Must have frontmatter with status field
        if parse_old_frontmatter "$file"; then
            if [[ -n "$FM_STATUS" ]]; then
                OLD_FILES+=("$file")
            else
                echo "  Skipped (no status field): $(basename "$file")"
            fi
        else
            echo "  Skipped (no frontmatter): $(basename "$file")"
        fi
    done
    # Also collect from archive/
    if [[ -d "$base/archive" ]]; then
        for file in "$base/archive"/*.md(N); do
            [[ -f "$file" ]] || continue
            if is_task_file "$file"; then
                echo "  Skipped (already has UUID): $(basename "$file")"
                continue
            fi
            if parse_old_frontmatter "$file"; then
                # Archive files default to done status
                [[ -z "$FM_STATUS" ]] && FM_STATUS="done"
                OLD_FILES+=("$file")
            fi
        done
    fi
}

for base in "${ALL_TASK_BASES[@]}"; do
    collect_old_files "$base"
done

echo "  Found ${#OLD_FILES[@]} task files to migrate"

# Assign UUIDs
assign_uuids() {
    for file in "${OLD_FILES[@]}"; do
        local uuid
        while true; do
            uuid=$(generate_uuid)
            [[ -z "${UUID_SET[$uuid]:-}" ]] && break
        done
        UUID_SET[$uuid]=1
        PATH_TO_UUID[$file]="$uuid"
        echo "  $(basename "$file") -> UUID: $uuid"
    done
}
assign_uuids

# Build reverse mapping for parent/children path resolution
# We need to resolve absolute paths AND relative paths used in old files
typeset -A RESOLVED_PATH_TO_UUID

for file in "${OLD_FILES[@]}"; do
    local uuid="${PATH_TO_UUID[$file]}"
    RESOLVED_PATH_TO_UUID[$file]="$uuid"
    # Also add with PROJECT_ROOT-relative path for relative path resolution
    local rel="${file#$PROJECT_ROOT/}"
    RESOLVED_PATH_TO_UUID[$rel]="$uuid"
done

# --- Phase 2: Transform and move files ---
echo ""
echo "=== Phase 2: Transforming and moving files ==="

migrated=0

for file in "${OLD_FILES[@]}"; do
    parse_old_frontmatter "$file"

    local uuid="${PATH_TO_UUID[$file]}"
    local old_name=$(basename "$file" .md)
    local new_name="${old_name}-${uuid}.md"
    local task_status="${FM_STATUS:-todo}"

    # Determine which task base this file belongs to
    local task_base=""
    for base in "${ALL_TASK_BASES[@]}"; do
        if [[ "$file" == "$base/"* ]]; then
            task_base="$base"
            break
        fi
    done
    [[ -z "$task_base" ]] && { echo "  Error: Cannot determine base for $file" >&2; continue; }

    local new_path="$task_base/$task_status/$new_name"

    # Resolve parent path -> UUID
    local parent_uuid=""
    if [[ -n "$FM_PARENT" ]]; then
        # Try absolute path first
        local resolved_parent="$FM_PARENT"
        [[ "$resolved_parent" != /* ]] && resolved_parent="$PROJECT_ROOT/$resolved_parent"
        parent_uuid="${RESOLVED_PATH_TO_UUID[$resolved_parent]:-}"
        # Try without leading slash resolution
        if [[ -z "$parent_uuid" ]]; then
            parent_uuid="${RESOLVED_PATH_TO_UUID[$FM_PARENT]:-}"
        fi
        if [[ -z "$parent_uuid" ]]; then
            echo "  Warning: Could not resolve parent '$FM_PARENT' for $(basename "$file")" >&2
        fi
    fi

    # Resolve children paths -> UUIDs
    local children_uuids=()
    for child in "${FM_CHILDREN[@]}"; do
        local resolved_child="$child"
        [[ "$resolved_child" != /* ]] && resolved_child="$PROJECT_ROOT/$resolved_child"
        local child_uuid="${RESOLVED_PATH_TO_UUID[$resolved_child]:-}"
        if [[ -z "$child_uuid" ]]; then
            child_uuid="${RESOLVED_PATH_TO_UUID[$child]:-}"
        fi
        if [[ -n "$child_uuid" ]]; then
            children_uuids+=("$child_uuid")
        else
            echo "  Warning: Could not resolve child '$child' for $(basename "$file")" >&2
        fi
    done

    # Build new frontmatter
    local children_yaml="[]"
    if [[ ${#children_uuids[@]} -gt 0 ]]; then
        children_yaml=""
        for cu in "${children_uuids[@]}"; do
            children_yaml="${children_yaml}\n  - ${cu}"
        done
    fi

    if [[ $DRY_RUN -eq 1 ]]; then
        echo "  [dry-run] $file"
        echo "    -> $new_path"
        echo "    id: $uuid, parent: ${parent_uuid:-(empty)}, children: ${children_uuids[*]:-(none)}"
    else
        # Rewrite frontmatter: remove status, add id, convert parent/children to UUIDs
        local tmp_file="${file}.migrate.tmp"

        awk -v uuid="$uuid" \
            -v parent_uuid="$parent_uuid" \
            -v children_yaml="$children_yaml" '
        BEGIN { in_fm = 0; fm_count = 0; in_children = 0; printed_id = 0 }
        /^---$/ {
            fm_count++
            if (fm_count == 1) { in_fm = 1; print; next }
            if (fm_count == 2) {
                if (in_children) in_children = 0
                in_fm = 0; print; next
            }
        }
        # Skip status line
        in_fm && /^status:/ { next }
        # Replace title line — add id right after title
        in_fm && /^title:/ && !printed_id {
            print
            print "id: " uuid
            printed_id = 1
            next
        }
        # Replace parent line
        in_fm && /^parent:/ {
            if (parent_uuid != "") {
                print "parent: " parent_uuid
            } else {
                print "parent: \"\""
            }
            next
        }
        # Replace children section
        in_fm && /^children:/ {
            if (children_yaml == "[]") {
                print "children: []"
            } else {
                printf "children:%s\n", children_yaml
            }
            in_children = 1
            next
        }
        # Skip old children list items
        in_fm && in_children && /^[[:space:]]*-[[:space:]]/ { next }
        in_fm && in_children { in_children = 0; print; next }
        { print }
        ' "$file" > "$tmp_file"

        # Move to new location
        mv "$tmp_file" "$new_path"
        rm -f "$file"

        echo "  Migrated: $(basename "$file") -> $task_status/$new_name"
        migrated=$((migrated + 1))
    fi
done

echo ""
echo "=== Migration complete ==="
echo "Migrated: $migrated file(s)"

if [[ $DRY_RUN -eq 1 ]]; then
    echo "(dry-run mode — no files were modified)"
fi