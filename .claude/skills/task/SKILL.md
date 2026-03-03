---
name: task
description: 'This skill should be used when the user asks to "manage tasks", "show tasks", "list tasks", "new task", "create task", "edit task", "complete task", "task board", "カンバン", "タスク", "tree", "check integrity", or invokes /task. Manages markdown-based tasks with frontmatter in the tasks/ directory.'
---

Markdown ベースのタスク管理スキル。タスクのステータスはフロントマターの `status` フィールド (`todo` / `doing` / `done`) で管理し、**UUID 付きファイル名** で安定した親子リンクを実現する。

ユーザー引数: $ARGUMENTS

---

## タスクファイル仕様

各タスクは `tasks/` ディレクトリ直下の `.md` ファイル。フォーマット:

```yaml
---
title: タスクのタイトル
id: a1b2c3              # 6文字hex UUID（ファイル名末尾と一致）
status: todo             # todo / doing / done
assignee: fumiya         # 担当者（必須）
created: 2026-02-18      # 作成日 (YYYY-MM-DD)
parent: ""               # 親タスクの UUID（空欄可）
children: []             # 子タスクの UUID リスト（空欄可）
artifacts: []            # 成果物へのパス（プロジェクトルート相対、空欄可）
---

タスクの詳細・メモ・背景など自由記述。
```

### ステータス管理

ステータスはフロントマターの `status` フィールドで管理する:

```
tasks/
  *.md         ← タスクファイル（status はフロントマターで管理）
  tasks.base   ← Obsidian Bases ビュー
  planning/    ← 仕様書・計画書（タスクではない）
```

- **ステータスの変更** = フロントマター `status` を更新（`set-status.sh` を使用）
- `status` の値: `todo` / `doing` / `done`

### ファイル名規則

```
meaningful-title-a1b2c3.md
```

- 意味のあるタイトル（kebab-case）+ ハイフン + **6文字hex UUID**
- 日本語タイトルの場合はローマ字や英訳に変換
- 例: 「エクスポート機能の実装」→ `implement-export-feature-f4e5d6.md`
- UUID 生成: `head -c 3 /dev/urandom | xxd -p`

### タスクファイルの判定

`tasks/` 直下の `.md` ファイルのうち、ファイル名が `*-[0-9a-f]{6}.md` にマッチするものがタスクファイル。マッチしないもの（Claude Code のプランファイル等）はスキップする。

### 親子リンク

- `parent:` / `children:` には **UUID** を使用（パスではない）
- 例: `parent: a1b2c3`, `children: [x1y2z3, p4q5r6]`
- UUID はフォルダ移動やリネームに影響されない安定した識別子
- 操作は `link-parent-child.sh` / `unlink-parent-child.sh` で双方向の整合性を保証

### 成果物リンク（artifacts）

- `artifacts:` にはタスクの成果物（生成されたファイル）への **プロジェクトルート相対パス** を記載する
- 例: `artifacts: [materials/bgm-candidates.md, materials/demo-scripts/daily-use.md]`
- タスク作業中にファイルを生成・作成した場合、そのパスを `artifacts` に追加する
- VSCode でクリック可能なリンクにするため、パスはプロジェクトルートからの相対パスとする
- 空欄可（成果物がないタスクもある）

### assignee ルール

- **assignee は必須**（空欄不可）:
  - 方針策定・意思決定・実作業系 → `fumiya`
  - コード実装・ドキュメント作成など作成系 → `claude`
  - 判断に迷う場合は AskUserQuestion で確認

### タスクディレクトリの探索

プロジェクトルート: 自動検出（git ルート、なければカレントディレクトリ）

タスクファイルの格納先は **スコープフラグ** によって決まる:

| フラグ | 探索対象 | 説明 |
|--------|----------|------|
| (なし) | `tasks/` | ルートのみ（デフォルト） |
| `--scope <name>` | `<SubDir>/tasks/` | サブプロジェクト固有（自動検出） |
| `--all` または `all` | 全スコープ | ルート + 全サブプロジェクト横断 |

**スコープの自動検出**: プロジェクトルート直下の `*/tasks/` ディレクトリを走査し、親ディレクトリ名からスコープ名を生成する（小文字化、スペースはハイフンに変換）。

例: `My App/tasks/` が存在する場合 → `--scope my-app` で利用可能。

スコープフラグは **全ワークフロー共通** で適用される。

### ヘルパースクリプト

`scripts/` ディレクトリにヘルパースクリプトを配備。Bash ツールで実行する。

```
SCRIPTS=".claude/skills/task/scripts"
# スクリプトは zsh で実行すること（macOS bash 3.2 は非対応）
# 例: zsh $SCRIPTS/list-tasks.sh --all
```

| スクリプト | 用途 |
|-----------|------|
| `list-tasks.sh` | 全タスクをTSV形式で一括取得 |
| `find-task.sh` | 部分名またはUUIDからタスクファイルを検索 |
| `tree-tasks.sh` | 親子関係をツリー表示 |
| `link-parent-child.sh` | 親子関係を双方向で作成（UUID ベース） |
| `unlink-parent-child.sh` | 親子関係を双方向で削除（UUID ベース） |
| `set-status.sh` | ステータス変更（フロントマター更新、カスケード対応） |
| `check-integrity.sh` | 整合性チェック（--fix で自動修正） |

---

## ルーティング

`$ARGUMENTS` に応じてワークフローを振り分ける。スコープフラグ（`--scope <name>`, `--all`, `all`）は先に抽出して残りの文字列でワークフローを判定する。

- `$ARGUMENTS` が空、`list`、`board` → **List ワークフロー**
- `$ARGUMENTS` が `new` または `create` で始まる → **New ワークフロー**
- `$ARGUMENTS` が `edit` で始まる → **Edit ワークフロー**
- `$ARGUMENTS` が `done` で始まる → **Done ワークフロー**
- `$ARGUMENTS` が `doing` で始まる → **Doing ワークフロー**
- `$ARGUMENTS` が `todo` で始まる → **Todo ワークフロー**（ステータスを todo に戻す）
- `$ARGUMENTS` が `summary` で始まる → **Summary ワークフロー**
- `$ARGUMENTS` が `tree` で始まる → **Tree ワークフロー**
- `$ARGUMENTS` が `check` で始まる → **Integrity ワークフロー**

---

## List ワークフロー（カンバン表示）

対象スコープ内の全タスクをカンバン形式で表示する。

### 手順

1. `list-tasks.sh` でタスク一覧を取得:
   ```bash
   zsh $SCRIPTS/list-tasks.sh [--scope <name>|--all]
   ```
2. TSV 出力を `STATUS` フィールド（フロントマター由来）でグループ化
3. 以下のフォーマットで出力:

**単一スコープの場合:**

```
## 📋 Task Board

### 🟡 Doing (1)
| Title                    | Assignee | Created    | File                        |
|--------------------------|----------|------------|-----------------------------|
| リリース自動化改善        | fumiya   | 2026-02-15 | release-automation-a1b2c3.md |

### 🔵 Todo (2)
| Title                    | Assignee | Created    | File                        |
|--------------------------|----------|------------|-----------------------------|
| Web のOGP設定            | fumiya   | 2026-02-18 | web-ogp-setup-d4e5f6.md     |
| Manual のFAQ追加         | claude   | 2026-02-17 | manual-faq-x1y2z3.md        |

✅ Done: 3 件
```

**`--all` の場合（複数スコープ）:**

```
## 📋 Task Board (All Projects)

### 📂 Root
#### 🟡 Doing (1)
| Title                    | Assignee | Created    | File                        |
|--------------------------|----------|------------|-----------------------------|
| リリース自動化改善        | fumiya   | 2026-02-15 | release-automation-a1b2c3.md |

#### 🔵 Todo (1)
| ... |

✅ Done: 2 件

### 📂 Frontend
(タスクなし)

### 📂 Backend
(タスクなし)
```

### 表示ルール

- **表示順**: Doing → Todo
- Doing を最上部に表示（今やっていることが最重要）
- **Done は件数のみ表示**（テーブルは出さない）
- 各セクション内は `created` の新しい順
- タスクが0件のセクションも見出しだけ表示（`(0)` と表示）
- `parent` / `children` がある場合、Title の横にインデントまたは `↳` で親子関係を示す
- `--all` の場合、タスクが1件もないプロジェクトは「(タスクなし)」と1行で表示
- **`--all` のプロジェクト見出しは VSCode で開けるフォルダリンクにする**
  - 形式: `[プロジェクト名](プロジェクトルートの相対パス/)`
  - Root → `[Root](tasks/)`、サブプロジェクト → `[SubProject](SubProject/)` 等

---

## New ワークフロー

対話的に新規タスクを作成する。

### 手順

1. `$ARGUMENTS` に `new` 以降の文字列があれば、それをタイトルのヒントにする
2. AskUserQuestion で以下を質問:
   - **タイトル**: タスクの概要（ヒントがあればデフォルト値として提示）
   - **担当者**: fumiya / claude（必須、空欄不可）
3. タイトルから kebab-case のファイル名を生成（日本語はローマ字化）
4. 6文字 UUID を生成: `head -c 3 /dev/urandom | xxd -p`
5. ファイル名を `{kebab-title}-{uuid}.md` とする
6. `assets/task_template.md` をベースに、回答を埋め込んだファイルを **スコープに応じた `tasks/`** に作成
   - `id:` フィールドに生成した UUID を設定
7. 作成完了を報告し、カンバンボードを表示

### 親子関係

- `$ARGUMENTS` に `--parent <filename-or-uuid>` が含まれる場合:
  - `link-parent-child.sh` で双方向に親子関係を設定:
    ```bash
    zsh $SCRIPTS/link-parent-child.sh <parent-file-or-uuid> <new-task-file>
    ```

---

## Edit ワークフロー

既存タスクを編集する。

### 手順

1. `$ARGUMENTS` から対象ファイル名またはUUIDを取得（例: `/task edit web-ogp-setup` または `/task edit a1b2c3`）
   - `.md` 拡張子は省略可能
   - ファイル名が不明な場合は `find-task.sh` で検索:
     ```bash
     zsh $SCRIPTS/find-task.sh <partial-name-or-uuid> [scope-flags]
     ```
   - 候補が複数の場合は AskUserQuestion で選択させる
2. 対象ファイルを Read で読み込み、現在の内容を表示
3. AskUserQuestion で何を変更するか質問:
   - タイトル変更
   - 担当者変更
   - 本文の編集
   - 親子関係の設定
4. Edit ツールでフロントマターまたは本文を更新
   - **ステータス変更は Edit ではなく Done/Doing/Todo ワークフロー**（`set-status.sh` でフロントマター更新）
   - 親子関係の変更時は `link-parent-child.sh` / `unlink-parent-child.sh` を使用
5. 更新後の内容を表示

---

## Done / Doing / Todo ワークフロー

タスクのステータスを変更する（フロントマター更新）。

### 手順

1. `$ARGUMENTS` から対象ファイル名またはUUIDを取得（例: `/task done web-ogp-setup` または `/task done a1b2c3`）
   - ファイル名が不明な場合は `find-task.sh` で検索、候補を AskUserQuestion で選択
2. **Done の場合のみ**: タスクファイルを読み、`artifacts` が空なら成果物の有無を確認する
   - タスク作業中に生成されたファイルがあれば `artifacts:` にパスを追加（Edit ツール）
   - 成果物がない場合はそのまま進める
3. `set-status.sh` でステータスを変更（フロントマター更新）:
   ```bash
   zsh $SCRIPTS/set-status.sh <todo|doing|done> <file-or-uuid> [--cascade]
   ```
   - `--cascade` は子タスクにも再帰的にステータスを適用する場合に使用
4. 変更完了を報告
5. カンバンボードを表示

---

## Summary ワークフロー

スコープ内の全タスクの統計を表示する。

### 手順

1. `list-tasks.sh` でタスク一覧を取得:
   ```bash
   zsh $SCRIPTS/list-tasks.sh [scope-flags]
   ```
2. TSV 出力を集計して以下を表示:

```
## 📊 Task Summary

**Total**: 12 tasks

| Status | Count |
|--------|-------|
| 🟡 Doing | 2   |
| 🔵 Todo  | 7   |
| ✅ Done  | 3   |

### By Assignee
| Assignee | Todo | Doing | Done |
|----------|------|-------|------|
| fumiya   | 3    | 1     | 2    |
| claude   | 2    | 1     | 1    |

### Parent Tasks (with children)
- 📂 demo-video-production-a1b2c3 (doing) — 3 children (1 done, 2 todo)
```

`--all` の場合はプロジェクト別のブレイクダウンも追加する。

---

## Tree ワークフロー

タスクの親子関係をツリー形式で表示する。

### 手順

1. `tree-tasks.sh` でツリーを取得:
   ```bash
   zsh $SCRIPTS/tree-tasks.sh [--scope <name>|--all]
   ```
2. 出力をそのまま表示

出力例:
```
demo-video-production-a1b2c3 (todo, fumiya)
├── demo-davinci-template-d4e5f6 (todo, fumiya)
├── demo-bgm-selection-789abc (todo, fumiya)
└── demo-shoot-logic-pro-def012 (todo, fumiya)

hold-repeat-input-docs-345678 (done, claude)
└── [manual] manual-hold-repeat-input-9abcde (done, claude)

── Standalone ──
- setup-task-management-f01234 (done, claude)
```

---

## Integrity ワークフロー

タスクファイルの整合性をチェックする。

### 手順

1. `check-integrity.sh` で整合性チェック:
   ```bash
   zsh $SCRIPTS/check-integrity.sh [--scope <name>|--all] [--fix]
   ```
2. 結果を表示
3. `--fix` が指定された場合、自動修正可能な項目を修正

チェック項目:
- フロントマターの欠落
- `id:` フィールドとファイル名 UUID の不一致
- UUID の重複（異なるファイルが同じ UUID）
- assignee の空欄
- `parent:` / `children:` の UUID が解決不能
- 双方向の非対称（A→B が child だが B→A が parent でない）
- `status` フィールドが未設定 or 不正な値（`todo` / `doing` / `done` 以外）

---

## 補足

### テンプレートの参照

新規タスク作成時は `assets/task_template.md` のフロントマター構造を使用する。`id:` は `GENERATED` プレースホルダーを実際の UUID に置き換える。

### UUID 規則

- 6文字の小文字 hex（`[0-9a-f]{6}`）
- ファイル名末尾とフロントマター `id:` が一致すること
- 親子リンクはすべて UUID で参照
