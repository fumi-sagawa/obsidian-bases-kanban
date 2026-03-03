---
name: worktree
description: Git worktree management for parallel feature development. Use when the user wants to (1) start a new feature in an isolated worktree, (2) create a feature branch with a worktree and open in VS Code, (3) clean up or remove finished worktrees, (4) list existing worktrees. Triggers include /worktree, "new worktree", "create worktree", "clean worktree".
---

Git worktree skill for creating isolated workspaces for parallel feature development.
Worktrees are created under `.worktrees/` in the repository root with `feature/<slug>` branches.

User arguments: $ARGUMENTS

## Routing

- `$ARGUMENTS` is empty or contains a feature description → **Create Workflow**
- `$ARGUMENTS` starts with `clean` → **Clean Workflow**
- `$ARGUMENTS` starts with `list` or `ls` → **List Workflow**

---

## Create Workflow

1. **Understand the task**: If `$ARGUMENTS` contains a feature description, use it. Otherwise, use AskUserQuestion to ask what they want to work on.

2. **Derive branch slug**: Convert the description to a kebab-case slug (3-5 words). Confirm with the user:
   - "Branch: `feature/<slug>`, base: `develop` — OK?"

3. **Base branch**: Default to `develop`. If the user specifies another base, use that.

4. **Create worktree**:
   ```bash
   bash .claude/skills/worktree/scripts/create-worktree.sh <slug> <base-branch>
   ```

5. **Report**: Show created worktree info and the following commands (do NOT auto-open VS Code — it inherits `CLAUDECODE` env var and blocks nested Claude Code sessions):
   - **VS Code で開く** (スタンドアロンのターミナルから実行): `code <worktree-absolute-path>`
   - **ターミナルで Claude セッション開始**: `cd <worktree-absolute-path> && claude`
   - **クリーンアップ**: `/worktree clean <slug>`

---

## Clean Workflow

`$ARGUMENTS` examples: `clean`, `clean my-feature`, `clean all`

1. **List**: Run the script to show existing worktrees:
   ```bash
   bash .claude/skills/worktree/scripts/clean-worktree.sh
   ```

2. **Select**: If a name is given (e.g., `clean my-feature`), use it. Otherwise, ask the user which to remove using AskUserQuestion.

3. **Confirm**: Ask the user:
   - "Remove worktree `.worktrees/<name>`? Also delete branch `feature/<name>`?"

4. **Remove**:
   ```bash
   bash .claude/skills/worktree/scripts/clean-worktree.sh <slug> yes|no
   ```
   Second arg: `yes` to also delete the branch, `no` to keep it.

5. If `clean all` was specified, repeat for each worktree with individual confirmation.

---

## List Workflow

```bash
bash .claude/skills/worktree/scripts/clean-worktree.sh
```

Display the results. Also run `git worktree list` for a complete view including worktrees outside `.worktrees/`.
