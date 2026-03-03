#!/bin/bash
# create-worktree.sh <feature-slug> [base-branch]
# Creates a git worktree at .worktrees/<feature-slug> with branch feature/<feature-slug>
set -euo pipefail

if [ $# -lt 1 ]; then
    echo "Usage: create-worktree.sh <feature-slug> [base-branch]"
    exit 1
fi

FEATURE_SLUG="$1"
BASE_BRANCH="${2:-develop}"
REPO_ROOT="$(git rev-parse --show-toplevel)"
WORKTREE_DIR="$REPO_ROOT/.worktrees/$FEATURE_SLUG"
BRANCH_NAME="feature/$FEATURE_SLUG"

# Validate
if [ -d "$WORKTREE_DIR" ]; then
    echo "Error: Worktree directory already exists: $WORKTREE_DIR"
    exit 1
fi

if git show-ref --verify --quiet "refs/heads/$BRANCH_NAME"; then
    echo "Error: Branch already exists: $BRANCH_NAME"
    exit 1
fi

# Create .worktrees directory
mkdir -p "$REPO_ROOT/.worktrees"

# Create worktree
git worktree add "$WORKTREE_DIR" -b "$BRANCH_NAME" "$BASE_BRANCH"

echo ""
echo "Worktree created:"
echo "  Directory: .worktrees/$FEATURE_SLUG"
echo "  Branch:    $BRANCH_NAME"
echo "  Base:      $BASE_BRANCH"

# Show next steps (don't auto-open VS Code — it inherits CLAUDECODE env var in nested sessions)
echo ""
echo "Next steps:"
echo "  # Open in VS Code (run from a standalone terminal, not from Claude Code):"
echo "  code $WORKTREE_DIR"
echo ""
echo "  # Or start a Claude session in the terminal:"
echo "  cd $WORKTREE_DIR && claude"
