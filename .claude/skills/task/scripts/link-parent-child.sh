#!/bin/zsh
# link-parent-child.sh — Create bidirectional parent-child relationship using UUIDs
# Usage: link-parent-child.sh <parent-file-or-uuid> <child-file-or-uuid> [--force]
set -euo pipefail

source "${0:a:h}/_common.sh"

if [[ $# -lt 2 ]]; then
    echo "Usage: link-parent-child.sh <parent-file-or-uuid> <child-file-or-uuid> [--force]" >&2
    exit 1
fi

PARENT_ARG="$1"
CHILD_ARG="$2"
FORCE=0
[[ "${3:-}" == "--force" ]] && FORCE=1

# Resolve files
resolve_scope --all

PARENT_FILE=$(resolve_file "$PARENT_ARG") || exit 1
CHILD_FILE=$(resolve_file "$CHILD_ARG") || exit 1

# Extract UUIDs
PARENT_UUID=$(extract_uuid "$PARENT_FILE")
CHILD_UUID=$(extract_uuid "$CHILD_FILE")

if [[ -z "$PARENT_UUID" ]]; then
    echo "Error: Parent file has no UUID in filename: $PARENT_FILE" >&2
    exit 1
fi
if [[ -z "$CHILD_UUID" ]]; then
    echo "Error: Child file has no UUID in filename: $CHILD_FILE" >&2
    exit 1
fi

# Parse parent frontmatter
if ! parse_frontmatter "$PARENT_FILE"; then
    echo "Error: Parent file has no valid frontmatter: $PARENT_FILE" >&2
    exit 1
fi
PARENT_FM_CHILDREN=("${FM_CHILDREN[@]}")

# Parse child frontmatter
if ! parse_frontmatter "$CHILD_FILE"; then
    echo "Error: Child file has no valid frontmatter: $CHILD_FILE" >&2
    exit 1
fi

# Check if child already has a different parent
if [[ -n "$FM_PARENT" ]]; then
    if [[ "$FM_PARENT" != "$PARENT_UUID" ]]; then
        if [[ $FORCE -eq 0 ]]; then
            echo "Error: Child already has parent UUID: $FM_PARENT" >&2
            echo "Use --force to override." >&2
            exit 1
        fi
    else
        echo "Already linked: $(basename "$PARENT_FILE") -> $(basename "$CHILD_FILE")"
        exit 0
    fi
fi

# Update child's parent field with parent UUID
awk -v parent_uuid="$PARENT_UUID" '
BEGIN { in_fm = 0; fm_count = 0 }
/^---$/ {
    fm_count++
    if (fm_count == 1) { in_fm = 1; print; next }
    if (fm_count == 2) { in_fm = 0; print; next }
}
in_fm && /^parent:/ {
    print "parent: " parent_uuid
    next
}
{ print }
' "$CHILD_FILE" > "${CHILD_FILE}.tmp" && mv "${CHILD_FILE}.tmp" "$CHILD_FILE"

# Check if child UUID already in parent's children list
already_in_list=0
for existing in "${PARENT_FM_CHILDREN[@]}"; do
    if [[ "$existing" == "$CHILD_UUID" ]]; then
        already_in_list=1
        break
    fi
done

if [[ $already_in_list -eq 0 ]]; then
    awk -v new_child="$CHILD_UUID" '
    BEGIN { in_fm = 0; fm_count = 0; in_children = 0; added = 0 }
    /^---$/ {
        fm_count++
        if (fm_count == 1) { in_fm = 1; print; next }
        if (fm_count == 2) { in_fm = 0; print; next }
    }
    in_fm && /^children:[[:space:]]*\[\]/ {
        print "children:"
        print "  - " new_child
        added = 1
        next
    }
    in_fm && /^children:/ && !/\[\]/ {
        print
        in_children = 1
        next
    }
    in_fm && in_children && /^[[:space:]]*-[[:space:]]/ {
        print
        next
    }
    in_fm && in_children {
        print "  - " new_child
        added = 1
        in_children = 0
        print
        next
    }
    { print }
    END {
        if (in_children && !added) {
            print "  - " new_child
        }
    }
    ' "$PARENT_FILE" > "${PARENT_FILE}.tmp" && mv "${PARENT_FILE}.tmp" "$PARENT_FILE"
fi

echo "Linked: $(basename "$PARENT_FILE") -> $(basename "$CHILD_FILE")"
echo "  Parent UUID: $PARENT_UUID"
echo "  Child UUID:  $CHILD_UUID"
