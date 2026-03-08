import {
	BasesView,
	BasesPropertyId,
	BasesEntryGroup,
	QueryController,
	NullValue,
	Notice,
	Value,
	Menu,
	TFile,
	Keymap,
	ViewOption,
	setIcon,
} from 'obsidian';
import type BasesKanbanPlugin from './main';
import { buildTree, TreeNode } from './tree-data';
import { TreeDragDropManager } from './tree-drag-drop';
import {
	detectGroupByProperty,
	getFrontmatterValueForGroup,
	updateGroupByProperty,
} from './group-utils';
import { sortByDependencies } from './dependency-sort';

const NO_VALUE_GROUP = '(No value)';

export const TreeViewType = 'tree';

export class TreeView extends BasesView {
	type = TreeViewType;
	scrollEl: HTMLElement;
	containerEl: HTMLElement;
	plugin: BasesKanbanPlugin;

	private collapsedPaths: Set<string> = new Set();
	private collapsedGroups: Set<string> = new Set();
	private dragDropManager: TreeDragDropManager;

	private groupByProperty: string | null = null;
	private groupValueMap: Map<string, unknown> = new Map();

	constructor(controller: QueryController, scrollEl: HTMLElement, plugin: BasesKanbanPlugin) {
		super(controller);
		this.scrollEl = scrollEl;
		this.plugin = plugin;
		this.containerEl = scrollEl.createDiv({ cls: 'bases-tree-container' });

		this.dragDropManager = new TreeDragDropManager({
			onReparent: (file, newParentFile, targetGroupId) =>
				this.handleReparent(file, newParentFile, targetGroupId),
		});
	}

	onload(): void {
		// Setup is done in constructor
	}

	onunload(): void {
		this.dragDropManager.destroy();
	}

	public focus(): void {
		this.containerEl.focus({ preventScroll: true });
	}

	public onDataUpdated(): void {
		this.render();
	}

	private render(): void {
		this.containerEl.empty();
		this.dragDropManager.destroy();
		this.groupValueMap.clear();

		const parentPropId = this.config.getAsPropertyId('parentProperty');
		if (!parentPropId) {
			this.containerEl.createEl('p', {
				text: 'Select a parent property in the view options to build the tree.',
				cls: 'bases-tree-placeholder',
			});
			return;
		}

		const groupedData = this.data?.groupedData ?? [];
		const hasGroupBy = groupedData.length > 1 ||
			(groupedData.length === 1 && groupedData[0].key !== undefined && !(groupedData[0].key instanceof NullValue));

		if (hasGroupBy) {
			this.groupByProperty = detectGroupByProperty(groupedData, this.allProperties, this.app);
			this.renderGrouped(groupedData, parentPropId);
		} else {
			this.groupByProperty = null;
			const entries = this.data?.data ?? [];
			if (entries.length === 0) {
				this.containerEl.createEl('p', {
					text: 'No entries found.',
					cls: 'bases-tree-placeholder',
				});
				return;
			}
			const roots = buildTree(entries, parentPropId, this.app);
			const depPropId = this.config.getAsPropertyId('dependencyProperty')
				?? this.getDefaultDepPropId();
			const sortedRoots = depPropId
				? this.sortTreeByDependencies(roots, depPropId)
				: roots;
			const listEl = this.containerEl.createDiv({ cls: 'bases-tree-list' });
			this.dragDropManager.initList(listEl, null);
			for (const node of sortedRoots) {
				this.renderNode(listEl, node, null);
			}
		}
	}

	private renderGrouped(groups: BasesEntryGroup[], parentPropId: BasesPropertyId): void {
		for (let i = 0; i < groups.length; i++) {
			const group = groups[i];
			const groupName = this.getGroupName(group.key);
			const groupId = `group-${i}`;
			const isCollapsed = this.collapsedGroups.has(groupName);

			// Store the frontmatter value for this group
			const fmValue = getFrontmatterValueForGroup(group, this.groupByProperty, this.app);
			this.groupValueMap.set(groupId, fmValue);

			// Group section
			const sectionEl = this.containerEl.createDiv({ cls: 'bases-tree-group' });

			// Group header
			const headerEl = sectionEl.createDiv({ cls: 'bases-tree-group-header' });
			const toggleEl = headerEl.createSpan({ cls: 'bases-tree-toggle' });
			setIcon(toggleEl, isCollapsed ? 'chevron-right' : 'chevron-down');

			const titleEl = headerEl.createEl('h3', { text: groupName });

			if (group.key === undefined || group.key instanceof NullValue) {
				titleEl.addClass('bases-tree-no-value-title');
			}

			headerEl.addEventListener('click', () => {
				this.toggleGroupCollapse(groupName);
			});

			// Make group header a drop target
			this.dragDropManager.initGroupHeader(headerEl, groupId);

			if (isCollapsed) continue;

			// Build tree within this group
			const roots = buildTree(group.entries, parentPropId, this.app);
			const depPropId = this.config.getAsPropertyId('dependencyProperty')
				?? this.getDefaultDepPropId();
			const sortedRoots = depPropId
				? this.sortTreeByDependencies(roots, depPropId)
				: roots;
			const listEl = sectionEl.createDiv({ cls: 'bases-tree-list' });
			this.dragDropManager.initList(listEl, groupId);

			for (const node of sortedRoots) {
				this.renderNode(listEl, node, groupId);
			}
		}
	}

	private getGroupName(key: Value | undefined): string {
		if (key === undefined || key instanceof NullValue) {
			return NO_VALUE_GROUP;
		}
		return key.toString() || NO_VALUE_GROUP;
	}

	private renderNode(parentEl: HTMLElement, node: TreeNode, groupId: string | null): void {
		const nodeEl = parentEl.createDiv({ cls: 'bases-tree-node' });
		nodeEl.dataset.filePath = node.entry.file.path;

		const hasChildren = node.children.length > 0;
		const isCollapsed = this.collapsedPaths.has(node.entry.file.path);

		// Row
		const rowEl = nodeEl.createDiv({ cls: 'bases-tree-node-row' });
		rowEl.style.paddingLeft = `${node.depth * 20}px`;

		// Toggle icon
		const toggleEl = rowEl.createSpan({ cls: 'bases-tree-toggle' });
		if (hasChildren) {
			setIcon(toggleEl, isCollapsed ? 'chevron-right' : 'chevron-down');
			toggleEl.addEventListener('click', (evt) => {
				evt.stopPropagation();
				this.toggleCollapse(node.entry.file.path);
			});
		} else {
			toggleEl.addClass('bases-tree-toggle-spacer');
		}

		// Title
		const titleEl = rowEl.createSpan({ cls: 'bases-tree-node-title' });
		const link = titleEl.createEl('a', {
			text: node.entry.file.basename,
			cls: 'internal-link',
		});
		link.setAttribute('draggable', 'false');

		const filePath = node.entry.file.path;

		// Click to open
		const openNote = (evt: MouseEvent) => {
			if (this.dragDropManager.shouldSuppressClick()) {
				evt.preventDefault();
				return;
			}
			evt.preventDefault();
			void this.app.workspace.openLinkText(filePath, '', Keymap.isModEvent(evt));
		};
		rowEl.addEventListener('click', (evt) => {
			if (evt.button !== 0) return;
			openNote(evt);
		});
		rowEl.addEventListener('auxclick', (evt) => {
			if (evt.button !== 1) return;
			openNote(evt);
		});

		// Context menu
		rowEl.addEventListener('contextmenu', (evt) => {
			if (this.dragDropManager.shouldSuppressClick()) {
				evt.preventDefault();
				return;
			}
			evt.preventDefault();
			evt.stopPropagation();
			const menu = new Menu();
			const sourcePath = this.app.workspace.getActiveFile()?.path ?? '';
			if (this.app.workspace.handleLinkContextMenu(menu, filePath, sourcePath)) {
				menu.showAtMouseEvent(evt);
			}
		});

		// Make row draggable
		this.dragDropManager.makeNodeDraggable(rowEl, node.entry, groupId);

		// Children container
		if (hasChildren) {
			const childrenEl = nodeEl.createDiv({ cls: 'bases-tree-children' });
			if (isCollapsed) {
				childrenEl.addClass('is-collapsed');
			}
			for (const child of node.children) {
				this.renderNode(childrenEl, child, groupId);
			}
		}
	}

	private toggleCollapse(filePath: string): void {
		if (this.collapsedPaths.has(filePath)) {
			this.collapsedPaths.delete(filePath);
		} else {
			this.collapsedPaths.add(filePath);
		}
		this.render();
	}

	private toggleGroupCollapse(groupName: string): void {
		if (this.collapsedGroups.has(groupName)) {
			this.collapsedGroups.delete(groupName);
		} else {
			this.collapsedGroups.add(groupName);
		}
		this.render();
	}

	/**
	 * Update frontmatter when a node is reparented via drag & drop.
	 * If targetGroupId is provided, also update the groupBy property.
	 */
	private async handleReparent(
		file: TFile,
		newParentFile: TFile | null,
		targetGroupId: string | null
	): Promise<void> {
		const parentPropId = this.config.getAsPropertyId('parentProperty');
		if (!parentPropId) return;

		const propName = parentPropId.startsWith('note.')
			? parentPropId.substring(5)
			: parentPropId;

		// Update parent property
		await this.app.fileManager.processFrontMatter(file, (fm) => {
			if (newParentFile) {
				fm[propName] = `[[${newParentFile.basename}]]`;
			} else {
				fm[propName] = '';
			}
		});

		// Update groupBy property if moving across groups
		if (targetGroupId && this.groupByProperty) {
			const newGroupValue = this.groupValueMap.get(targetGroupId);
			await updateGroupByProperty(file, this.groupByProperty, newGroupValue, this.app);
		} else if (targetGroupId && !this.groupByProperty) {
			new Notice('Could not detect the group by property.');
		}
	}

	private getDefaultDepPropId(): BasesPropertyId | null {
		const fallback = 'note.depends_on' as BasesPropertyId;
		return this.allProperties.includes(fallback) ? fallback : null;
	}

	/**
	 * Recursively sort siblings (children of the same parent) by dependencies.
	 */
	private sortTreeByDependencies(nodes: TreeNode[], depPropId: BasesPropertyId): TreeNode[] {
		const entries = nodes.map(n => n.entry);
		const sorted = sortByDependencies(entries, depPropId, this.app);

		const pathToNode = new Map(nodes.map(n => [n.entry.file.path, n]));
		const sortedNodes = sorted.map(e => pathToNode.get(e.file.path)!);

		for (const node of sortedNodes) {
			if (node.children.length > 1) {
				node.children = this.sortTreeByDependencies(node.children, depPropId);
			}
		}

		return sortedNodes;
	}

	static getViewOptions(): ViewOption[] {
		return [
			{
				type: 'property',
				key: 'parentProperty',
				displayName: 'Parent property',
				default: 'note.parent',
			} as ViewOption,
			{
				type: 'property',
				key: 'dependencyProperty',
				displayName: 'Dependency property',
				default: 'note.depends_on',
			} as ViewOption,
		];
	}
}
