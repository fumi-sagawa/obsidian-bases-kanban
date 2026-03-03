#!/bin/bash
# clean-worktree.sh [feature-slug] [delete-branch: yes|no]
# No args: list worktrees. With args: remove specified worktree.
set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
WORKTREES_DIR="$REPO_ROOT/.worktrees"

# List mode
if [ $# -eq 0 ]; then
    if [ ! -d "$WORKTREES_DIR" ] || [ -z "$(ls -A "$WORKTREES_DIR" 2>/dev/null)" ]; then
        echo "No worktrees in .worktrees/"
        exit 0
    fi

    echo "Worktrees in .worktrees/:"
    for dir in "$WORKTREES_DIR"/*/; do
        [ -d "$dir" ] || continue
        name=$(basename "$dir")
        branch=$(git -C "$dir" branch --show-current 2>/dev/null || echo "unknown")
        # Check for uncommitted changes
        if git -C "$dir" diff --quiet 2>/dev/null && git -C "$dir" diff --cached --quiet 2>/dev/null; then
            status="clean"
        else
            status="has uncommitted changes"
        fi
        echo "  $name  (branch: $branch, $status)"
    done
    exit 0
fi

# Remove mode
FEATURE_SLUG="$1"
DELETE_BRANCH="${2:-no}"
WORKTREE_DIR="$WORKTREES_DIR/$FEATURE_SLUG"
BRANCH_NAME="feature/$FEATURE_SLUG"

if [ ! -d "$WORKTREE_DIR" ]; then
    echo "Error: Worktree not found: .worktrees/$FEATURE_SLUG"
    echo ""
    echo "Available worktrees:"
    ls -1 "$WORKTREES_DIR" 2>/dev/null || echo "  (none)"
    exit 1
fi

# Check for uncommitted changes
if ! git -C "$WORKTREE_DIR" diff --quiet 2>/dev/null || ! git -C "$WORKTREE_DIR" diff --cached --quiet 2>/dev/null; then
    echo "Warning: Worktree has uncommitted changes!"
    echo "  Directory: .worktrees/$FEATURE_SLUG"
    git -C "$WORKTREE_DIR" status --short
    echo ""
    echo "Use 'git worktree remove --force' manually if you want to discard changes."
    exit 1
fi

# Remove worktree
git worktree remove "$WORKTREE_DIR"
echo "Removed worktree: .worktrees/$FEATURE_SLUG"

# Optionally delete branch
if [ "$DELETE_BRANCH" = "yes" ]; then
    if git show-ref --verify --quiet "refs/heads/$BRANCH_NAME"; then
        git branch -D "$BRANCH_NAME"
        echo "Deleted branch: $BRANCH_NAME"
    fi
fi

# Clean up empty .worktrees directory
if [ -d "$WORKTREES_DIR" ] && [ -z "$(ls -A "$WORKTREES_DIR" 2>/dev/null)" ]; then
    rmdir "$WORKTREES_DIR"
    echo "Removed empty .worktrees/ directory"
fi

# Prune stale worktree references
git worktree prune
