#!/bin/zsh
# _common.sh — Shared library for task management scripts
# Source this file: source "${0:a:h}/_common.sh"

PROJECT_ROOT=$(git rev-parse --show-toplevel 2>/dev/null || echo "${PWD}")

# Scope directories (relative to PROJECT_ROOT)
SCOPE_ROOT="tasks"

# Valid statuses (frontmatter-based)
VALID_STATUSES=(todo doing done)

# Auto-discover sub-project scopes: scan for */tasks/ directories
typeset -A DISCOVERED_SCOPES  # key=scope name, value=relative path

for dir in "$PROJECT_ROOT"/*/tasks(N/); do
    local parent_name=$(basename "$(dirname "$dir")")
    local scope_key="${(L)parent_name// /-}"
    DISCOVERED_SCOPES[$scope_key]="${dir#$PROJECT_ROOT/}"
done

# resolve_scope — Parse scope flags and set TASK_DIRS array
resolve_scope() {
    local scope=""
    local expect_scope=0
    for arg in "$@"; do
        if [[ $expect_scope -eq 1 ]]; then
            scope="$arg"
            expect_scope=0
            continue
        fi
        case "$arg" in
            --scope) expect_scope=1 ;;
            --all|all) scope="all" ;;
        esac
    done

    TASK_DIRS=()
    case "$scope" in
        all)
            TASK_DIRS+=("$PROJECT_ROOT/$SCOPE_ROOT")
            for key rel_path in "${(@kv)DISCOVERED_SCOPES}"; do
                TASK_DIRS+=("$PROJECT_ROOT/$rel_path")
            done
            ;;
        "")
            TASK_DIRS+=("$PROJECT_ROOT/$SCOPE_ROOT")
            ;;
        *)
            local rel_path="${DISCOVERED_SCOPES[$scope]:-}"
            if [[ -n "$rel_path" ]]; then
                TASK_DIRS+=("$PROJECT_ROOT/$rel_path")
            else
                echo "Error: Unknown scope '$scope'. Available: ${(k)DISCOVERED_SCOPES[*]}" >&2
                return 1
            fi
            ;;
    esac
}

# scope_label — Return human-readable scope name from directory path
scope_label() {
    local dir="$1"
    for key rel_path in "${(@kv)DISCOVERED_SCOPES}"; do
        if [[ "$dir" == *"$rel_path"* ]]; then
            echo "$key"
            return
        fi
    done
    echo "root"
}

# generate_uuid — Generate a 6-character hex UUID
generate_uuid() {
    head -c 3 /dev/urandom | xxd -p
}

# extract_uuid — Extract 6-char hex UUID from filename
extract_uuid() {
    local name=$(basename "$1" .md)
    if [[ "$name" =~ -([0-9a-f]{6})$ ]]; then
        echo "${match[1]}"
    fi
}

# is_task_file — Check if a file is a task file (has UUID suffix)
is_task_file() {
    local uuid=$(extract_uuid "$1")
    [[ -n "$uuid" ]]
}

# parse_frontmatter — Extract frontmatter fields from a task file
# Sets: FM_TITLE, FM_ID, FM_STATUS, FM_ASSIGNEE, FM_CREATED, FM_PARENT, FM_CHILDREN (array)
parse_frontmatter() {
    local file="$1"

    FM_TITLE=""
    FM_ID=""
    FM_STATUS=""
    FM_ASSIGNEE=""
    FM_CREATED=""
    FM_PARENT=""
    FM_CHILDREN=()

    local first_line
    first_line=$(head -1 "$file" 2>/dev/null)
    if [[ "$first_line" != "---" ]]; then
        return 1
    fi

    local in_frontmatter=0
    local in_children=0
    local line_num=0

    while IFS= read -r line; do
        line_num=$((line_num + 1))

        if [[ $line_num -eq 1 ]]; then
            in_frontmatter=1
            continue
        fi

        if [[ $in_frontmatter -eq 1 && "$line" == "---" ]]; then
            break
        fi

        if [[ $in_children -eq 1 ]]; then
            if [[ "$line" =~ '^[[:space:]]*-[[:space:]]+(.*)' ]]; then
                local child_val="${match[1]}"
                child_val="${child_val#\"}"
                child_val="${child_val%\"}"
                child_val="${child_val#\'}"
                child_val="${child_val%\'}"
                FM_CHILDREN+=("$child_val")
                continue
            else
                in_children=0
            fi
        fi

        if [[ "$line" =~ '^([a-zA-Z_]+):[[:space:]]*(.*)' ]]; then
            local key="${match[1]}"
            local value="${match[2]}"

            value="${value#\"}"
            value="${value%\"}"
            value="${value#\'}"
            value="${value%\'}"

            case "$key" in
                title) FM_TITLE="$value" ;;
                id) FM_ID="$value" ;;
                status) FM_STATUS="$value" ;;
                assignee) FM_ASSIGNEE="$value" ;;
                created) FM_CREATED="$value" ;;
                parent) FM_PARENT="$value" ;;
                children)
                    FM_CHILDREN=()
                    if [[ "$value" != "[]" ]]; then
                        in_children=1
                    fi
                    ;;
            esac
        fi
    done < "$file"

    return 0
}

# list_task_files — List task .md files in TASK_DIRS (flat directory)
# Usage: list_task_files [--status todo|doing|done]
list_task_files() {
    local status_filter=""
    if [[ "${1:-}" == "--status" ]]; then
        status_filter="${2:-}"
    fi

    for dir in "${TASK_DIRS[@]}"; do
        [[ -d "$dir" ]] || continue
        for file in "$dir"/*.md(N); do
            [[ -f "$file" ]] || continue
            is_task_file "$file" || continue

            if [[ -n "$status_filter" ]]; then
                local file_status
                file_status=$(awk '/^---$/{c++; next} c==1 && /^status:/{gsub(/^status:[[:space:]]*"?/, ""); gsub(/"$/, ""); print; exit}' "$file")
                [[ "$file_status" == "$status_filter" ]] || continue
            fi

            echo "$file"
        done
    done
}

# resolve_uuid — Find a task file by UUID across all TASK_DIRS
resolve_uuid() {
    local uuid="$1"
    for dir in "${TASK_DIRS[@]}"; do
        [[ -d "$dir" ]] || continue
        for file in "$dir"/*-${uuid}.md(N); do
            if [[ -f "$file" ]]; then
                echo "$file"
                return 0
            fi
        done
    done
    return 1
}

# find_task_file — Find a task file by partial name or UUID in TASK_DIRS
find_task_file() {
    local partial="${1%.md}"

    if [[ "$partial" =~ '^[0-9a-f]{6}$' ]]; then
        local resolved
        resolved=$(resolve_uuid "$partial")
        if [[ -n "$resolved" ]]; then
            echo "$resolved"
            return 0
        fi
    fi

    for dir in "${TASK_DIRS[@]}"; do
        [[ -d "$dir" ]] || continue
        for file in "$dir"/*${partial}*.md(N); do
            [[ -f "$file" ]] && is_task_file "$file" && echo "$file"
        done
    done
}

# resolve_file — Resolve a file argument to an absolute path
resolve_file() {
    local arg="$1"

    if [[ "$arg" == /* && -f "$arg" ]]; then
        echo "$arg"
        return 0
    fi

    if [[ "$arg" =~ '^[0-9a-f]{6}$' ]]; then
        local resolved
        resolved=$(resolve_uuid "$arg")
        if [[ -n "$resolved" ]]; then
            echo "$resolved"
            return 0
        fi
    fi

    local matches=()
    while IFS= read -r m; do
        [[ -n "$m" ]] && matches+=("$m")
    done < <(find_task_file "$arg")

    if [[ ${#matches[@]} -eq 1 ]]; then
        echo "${matches[1]}"
        return 0
    elif [[ ${#matches[@]} -gt 1 ]]; then
        echo "Error: Multiple matches for '$arg':" >&2
        printf "  %s\n" "${matches[@]}" >&2
        return 1
    fi
    echo "Error: File not found: $arg" >&2
    return 1
}

# update_frontmatter_status — Update the status field in a task file's frontmatter
update_frontmatter_status() {
    local file="$1"
    local new_status="$2"

    awk -v status="$new_status" '
    BEGIN { in_fm = 0; fm_count = 0 }
    /^---$/ { fm_count++; if (fm_count==1) in_fm=1; if (fm_count==2) in_fm=0; print; next }
    in_fm && /^status:/ { print "status: " status; next }
    { print }
    ' "$file" > "${file}.tmp" && mv "${file}.tmp" "$file"
}
