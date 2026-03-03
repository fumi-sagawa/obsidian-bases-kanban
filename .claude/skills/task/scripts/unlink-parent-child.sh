#!/bin/zsh
# unlink-parent-child.sh — Remove bidirectional parent-child relationship
# Usage: unlink-parent-child.sh <parent-file-or-uuid> <child-file-or-uuid>
set -euo pipefail

source "${0:a:h}/_common.sh"

if [[ $# -lt 2 ]]; then
    echo "Usage: unlink-parent-child.sh <parent-file-or-uuid> <child-file-or-uuid>" >&2
    exit 1
fi

PARENT_ARG="$1"
CHILD_ARG="$2"

resolve_scope --all

PARENT_FILE=$(resolve_file "$PARENT_ARG") || exit 1
CHILD_FILE=$(resolve_file "$CHILD_ARG") || exit 1

# Extract UUIDs
CHILD_UUID=$(extract_uuid "$CHILD_FILE")

# Clear child's parent field
awk '
BEGIN { in_fm = 0; fm_count = 0 }
/^---$/ {
    fm_count++
    if (fm_count == 1) { in_fm = 1; print; next }
    if (fm_count == 2) { in_fm = 0; print; next }
}
in_fm && /^parent:/ {
    print "parent: \"\""
    next
}
{ print }
' "$CHILD_FILE" > "${CHILD_FILE}.tmp" && mv "${CHILD_FILE}.tmp" "$CHILD_FILE"

# Remove child UUID from parent's children list
awk -v child_uuid="$CHILD_UUID" '
BEGIN { in_fm = 0; fm_count = 0; in_children = 0; child_count = 0 }
/^---$/ {
    fm_count++
    if (fm_count == 1) { in_fm = 1; print; next }
    if (fm_count == 2) {
        if (in_children) {
            if (child_count == 0) {
                print "children: []"
            } else {
                print "children:"
                for (i = 1; i <= child_count; i++) print buf[i]
            }
        }
        in_fm = 0; in_children = 0; print; next
    }
}
in_fm && /^children:/ {
    in_children = 1
    child_count = 0
    next
}
in_fm && in_children && /^[[:space:]]*-[[:space:]]/ {
    line = $0
    gsub(/^[[:space:]]*-[[:space:]]+/, "", line)
    gsub(/^"/, "", line); gsub(/"$/, "", line)
    gsub(/^'\''/, "", line); gsub(/'\''$/, "", line)
    # Compare UUID
    if (line == child_uuid) next  # skip this child
    child_count++
    buf[child_count] = $0
    next
}
in_fm && in_children {
    if (child_count == 0) {
        print "children: []"
    } else {
        print "children:"
        for (i = 1; i <= child_count; i++) print buf[i]
    }
    in_children = 0
    print
    next
}
{ print }
END {
    if (in_children) {
        if (child_count == 0) {
            print "children: []"
        } else {
            print "children:"
            for (i = 1; i <= child_count; i++) print buf[i]
        }
    }
}
' "$PARENT_FILE" > "${PARENT_FILE}.tmp" && mv "${PARENT_FILE}.tmp" "$PARENT_FILE"

echo "Unlinked: $(basename "$PARENT_FILE") -/-> $(basename "$CHILD_FILE")"
echo "  Parent: $PARENT_FILE"
echo "  Child:  $CHILD_FILE"
