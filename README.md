# Bases Kanban

Requires [Obsidian 1.10.6](https://obsidian.md/changelog/2025-11-25-desktop-v1.10.6/). This plugin adds custom views to [Obsidian Bases](https://help.obsidian.md/bases).

![Bases Kanban Screenshot](screenshot.png)

## Features

### Kanban view

-   **Display notes as cards** grouped by a property value (e.g., status, priority)
-   **Drag and drop cards** between columns to update the groupBy property
-   **Click cards** to open the corresponding note
-   **Card properties** displayed based on Bases "Properties" configuration
-   **Dependency-based sorting** within columns using a `depends_on` wikilink property

### Tree view

-   **Hierarchical display** of notes based on a parent property (wikilink type, e.g., `parent: "[[Parent Task]]"`)
-   **Collapsible nodes** to expand/collapse subtrees
-   **Drag and drop** to reparent nodes (drop on a node to make it a child, drop on group header or empty area to make it a root)
-   **Group support** with Bases "Group by" setting; cross-group drag and drop updates the groupBy property automatically
-   **Configure parent property** via View options in Bases
-   **Dependency-based sorting** of sibling nodes using a `depends_on` wikilink property

## Installation

### For development

1. Clone this repository into your vault's `.obsidian/plugins/` folder
2. Run `npm install`
3. Run `npm run dev` to start development mode
4. Enable the plugin in Obsidian Settings → Community plugins

### Building

```bash
npm run build
```

## Usage

### Kanban view

1. Create a Base in Obsidian
2. Switch to **Kanban** view from the view switcher
3. Use the **Sort menu** to configure:
    - **Group by**: The property that defines columns (e.g., `status`)
    - **Sort by**: Optional criteria for card ordering (handled by Bases)

### Tree view

1. Create a Base in Obsidian
2. Switch to **Tree** view from the view switcher
3. Configure **Parent property** in the view options (e.g., `parent`)
4. Ensure your notes have a parent property with a wikilink value (e.g., `parent: "[[Parent Task]]"`)
5. Optionally configure **Group by** to organize the tree into sections

### Dependency sorting

Both views support automatic sorting based on task dependencies. If a note has a `depends_on` property with a wikilink to another note, the dependency will appear above the dependent in the list.

Add a `depends_on` property to your note's frontmatter:

```yaml
---
status: todo
depends_on: "[[Setup Database]]"
---
```

Multiple dependencies are also supported:

```yaml
---
depends_on: "[[Task A]], [[Task B]]"
---
```

**How it works:**

-   A stable topological sort (Kahn's algorithm) is applied within each kanban column or tree sibling group
-   Tasks with no dependencies appear first
-   Tasks that depend on other tasks appear after their dependencies
-   Circular dependencies are handled gracefully (placed at the end in original order)
-   Tasks with no dependency relationship between them preserve the Bases sort order (e.g., by due date)

**Configuration:**

-   The sort activates automatically when a `depends_on` property exists in the Base
-   You can also configure which property to use via the **Dependency property** option in the view settings

### Drag and drop

| View   | Action                           | Effect                                             |
| ------ | -------------------------------- | -------------------------------------------------- |
| Kanban | Drag a card to another column    | Updates the card's groupBy property in frontmatter |
| Tree   | Drop a node onto another node    | Sets the target as the dragged node's parent       |
| Tree   | Drop a node onto group header    | Makes the node a root in that group                |
| Tree   | Drop a node onto empty area      | Makes the node a root                              |

## How it works

The plugin uses the Bases framework for data:

-   **Kanban**: Column grouping uses the Bases "Group by" setting. Card properties displayed use the Bases "Properties" configuration.
-   **Tree**: Hierarchy is built from a configurable parent property (wikilinks). Nodes without a parent or with an empty parent become root nodes. Circular references are detected and promoted to root.
-   **Dependency sorting**: Both views apply a stable topological sort using the `depends_on` wikilink property. Dependencies are resolved within each column (kanban) or sibling group (tree). The sort preserves the Bases sort order for unrelated tasks.

When you drag and drop, the plugin updates the note's frontmatter via `processFrontMatter()`.

## License

MIT
