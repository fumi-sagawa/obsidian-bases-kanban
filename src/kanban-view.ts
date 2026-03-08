import {
	BasesView,
	BasesPropertyId,
	BasesEntry,
	BasesEntryGroup,
	QueryController,
	Value,
	NullValue,
	setIcon,
	Notice,
	Keymap,
	StringValue,
	NumberValue,
	BooleanValue,
	DateValue,
	LinkValue,
	ListValue,
	Menu,
	TagValue,
	TFile,
	ViewOption,
} from 'obsidian';
import type BasesKanbanPlugin from './main';
import { DragDropManager } from './drag-drop';
import {
	detectGroupByProperty,
	getFrontmatterValueForGroup,
	updateGroupByProperty,
} from './group-utils';
import { sortByDependencies } from './dependency-sort';

// Constants
const NO_VALUE_COLUMN = '(No value)';

export const KanbanViewType = 'kanban';

export class KanbanView extends BasesView {
	type = KanbanViewType;
	scrollEl: HTMLElement;
	containerEl: HTMLElement;
	plugin: BasesKanbanPlugin;
	private boardScrollLeft = 0;

	private groupByProperty: string | null = null;
	private dragDropManager: DragDropManager;

	constructor(controller: QueryController, scrollEl: HTMLElement, plugin: BasesKanbanPlugin) {
		super(controller);
		this.scrollEl = scrollEl;
		this.plugin = plugin;
		this.containerEl = scrollEl.createDiv({ cls: 'bases-kanban-container' });

		// Initialize drag & drop manager with callbacks
		this.dragDropManager = new DragDropManager({
			onCardMoveToColumn: (file, newValue) => this.handleCardMoveToColumn(file, newValue),
		});
	}

	onload(): void {
		// Setup is done in constructor
	}

	onunload(): void {
		// Cleanup drag & drop
		this.dragDropManager.destroy();
	}

	public focus(): void {
		this.containerEl.focus({ preventScroll: true });
	}

	public onDataUpdated(): void {
		this.render();
	}

	private render(): void {
		const previousBoardEl = this.containerEl.querySelector<HTMLElement>('.bases-kanban-board');
		const scrollLeftToRestore = previousBoardEl?.scrollLeft ?? this.boardScrollLeft;
		this.boardScrollLeft = scrollLeftToRestore;

		this.containerEl.empty();

		// Get grouped data - this uses the Bases groupBy configuration
		const groupedData = this.data?.groupedData ?? [];
		
		// Check if we have groups (meaning groupBy is configured)
		const hasGroupBy = groupedData.length > 1 || 
			(groupedData.length === 1 && groupedData[0].key !== undefined && !(groupedData[0].key instanceof NullValue));

		if (!hasGroupBy && groupedData.length <= 1) {
			// No groupBy configured - show helpful message
			this.containerEl.createEl('p', {
				text: 'Set "Group by" in the sort menu to organize cards into columns.',
				cls: 'bases-kanban-placeholder'
			});
			return;
		}

		// Detect the groupBy property from the data (uses Bases groupBy configuration)
		this.groupByProperty = detectGroupByProperty(groupedData, this.allProperties, this.app);

		// Render the kanban board
		const boardEl = this.containerEl.createDiv({ cls: 'bases-kanban-board' });
		this.trackBoardScroll(boardEl);

		// Initialize drag & drop for this board
		this.dragDropManager.initBoard(boardEl);

		// Render columns in the same order as Bases grouped data
		groupedData.forEach((group, index) => {
			this.renderColumn(boardEl, group, index);
		});

		this.restoreBoardScroll(boardEl, scrollLeftToRestore);
	}

	private trackBoardScroll(boardEl: HTMLElement): void {
		boardEl.addEventListener(
			'scroll',
			() => {
				this.boardScrollLeft = boardEl.scrollLeft;
			},
			{ passive: true }
		);
	}

	private restoreBoardScroll(boardEl: HTMLElement, scrollLeft: number): void {
		if (scrollLeft <= 0) {
			return;
		}

		requestAnimationFrame(() => {
			boardEl.scrollLeft = scrollLeft;
			this.boardScrollLeft = boardEl.scrollLeft;
		});
	}

	private renderColumn(boardEl: HTMLElement, group: BasesEntryGroup, columnIndex: number): void {
		const columnEl = boardEl.createDiv({ cls: 'bases-kanban-column' });
		
		// Determine column name
		const columnName = this.getColumnName(group.key);
		const isNoValueColumn = group.key === undefined || group.key instanceof NullValue;
		const columnId = `column-${columnIndex}`;
		const columnFrontmatterValue = getFrontmatterValueForGroup(group, this.groupByProperty, this.app);

		// Store column name as data attribute for drag & drop
		columnEl.dataset.columnName = columnName;
			
		// Column header
		const headerEl = columnEl.createDiv({ cls: 'bases-kanban-column-header' });
		const titleEl = headerEl.createEl('h3', { text: columnName });
		
		if (isNoValueColumn) {
			titleEl.addClass('bases-kanban-no-value-title');
		}

		// Cards container
		const cardsEl = columnEl.createDiv({ cls: 'bases-kanban-cards' });

		// Set up cards container as drop zone
		this.dragDropManager.setupCardsDropZone(cardsEl, columnId, columnFrontmatterValue);

		// Sort cards by dependencies if configured (fallback to note.depends_on)
		const depPropId = this.config.getAsPropertyId('dependencyProperty')
			?? this.getDefaultDepPropId();
		const sortedEntries = depPropId
			? sortByDependencies(group.entries, depPropId, this.app)
			: group.entries;
		// Render cards
		sortedEntries.forEach((entry) => {
			this.renderCard(cardsEl, entry, columnName, columnId, columnFrontmatterValue);
		});
	}

	private getColumnName(key: Value | undefined): string {
		if (key === undefined || key instanceof NullValue) {
			return NO_VALUE_COLUMN;
		}
		return key.toString() || NO_VALUE_COLUMN;
	}

	private renderCard(
		container: HTMLElement,
		entry: BasesEntry,
		columnName: string,
		columnId: string,
		columnValue: unknown
	): void {
		const cardEl = container.createDiv({ cls: 'bases-kanban-card' });

		// Store data attributes for drag & drop
		cardEl.dataset.filePath = entry.file.path;
		cardEl.dataset.columnName = columnName;

		// Card title (always file name)
		const titleEl = cardEl.createDiv({ cls: 'bases-kanban-card-title' });
		const filePath = entry.file.path;
		
		const link = titleEl.createEl('a', { 
			text: entry.file.basename,
			cls: 'internal-link'
		});
		link.setAttribute('draggable', 'false');

		const openNote = (evt: MouseEvent) => {
			if (this.dragDropManager.shouldSuppressCardClick()) {
				evt.preventDefault();
				return;
			}
			evt.preventDefault();
			void this.app.workspace.openLinkText(filePath, '', Keymap.isModEvent(evt));
		};
		cardEl.addEventListener('click', (evt) => {
			if (evt.button !== 0) return;
			openNote(evt);
		});
		cardEl.addEventListener('auxclick', (evt) => {
			if (evt.button !== 1) return;
			openNote(evt);
		});

		cardEl.addEventListener('contextmenu', (evt) => {
			if (this.dragDropManager.shouldSuppressCardClick()) {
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

		// Render visible properties from the Properties panel
		const visibleProperties = this.data?.properties ?? [];
		
		// Filter out file.name since we already show the title
		const propertiesToShow = visibleProperties.filter(prop => prop !== 'file.name');
		
		if (propertiesToShow.length > 0) {
			const propsEl = cardEl.createDiv({ cls: 'bases-kanban-card-properties' });
			
			for (const propId of propertiesToShow) {
				const value = entry.getValue(propId);
				if (value === null || value instanceof NullValue) continue;
				
				this.renderPropertyRow(propsEl, propId, value);
			}
		}

		// Make card draggable
		this.dragDropManager.makeCardDraggable(cardEl, entry, columnId, columnValue);
	}

	private renderPropertyRow(container: HTMLElement, propId: BasesPropertyId, value: Value): void {
		const rowEl = container.createDiv({ cls: 'bases-kanban-property-row' });
		
		// Icon based on value type
		const iconEl = rowEl.createSpan({ cls: 'bases-kanban-property-icon' });
		const iconName = this.getIconForValue(value, propId);
		setIcon(iconEl, iconName);
		
		// Value
		const valueEl = rowEl.createSpan({ cls: 'bases-kanban-property-value' });
		valueEl.setText(this.formatValue(value));
	}

	private getIconForValue(value: Value, propId: BasesPropertyId): string {
		// Check property ID patterns first
		if (propId.startsWith('file.')) {
			const subProp = propId.substring(5);
			switch (subProp) {
				case 'name':
				case 'path':
				case 'folder':
					return 'file';
				case 'ext':
				case 'extension':
					return 'file-type';
				case 'size':
					return 'hard-drive';
				case 'ctime':
				case 'mtime':
				case 'created time':
				case 'modified time':
					return 'calendar';
				case 'tags':
					return 'tags';
				case 'links':
				case 'backlinks':
					return 'link';
				default:
					return 'file';
			}
		}

		// Check value type
		if (value instanceof DateValue) return 'calendar';
		if (value instanceof NumberValue) return 'hash';
		if (value instanceof BooleanValue) return 'check-square';
		if (value instanceof ListValue) return 'list';
		if (value instanceof LinkValue) return 'link';
		if (value instanceof TagValue) return 'tag';
		if (value instanceof StringValue) return 'type';
		
		// Default
		return 'text';
	}

	private formatValue(value: Value): string {
		if (value instanceof ListValue) {
			// For lists, show comma-separated values
			return value.toString();
		}
		if (value instanceof BooleanValue) {
			return value.isTruthy() ? 'Yes' : 'No';
		}
		return value.toString();
	}

	private getDefaultDepPropId(): BasesPropertyId | null {
		const fallback = 'note.depends_on' as BasesPropertyId;
		return this.allProperties.includes(fallback) ? fallback : null;
	}

	// ==================== Drag & Drop Callbacks ====================

	/**
	 * Handle card being moved to a different column
	 */
	private async handleCardMoveToColumn(file: TFile, newColumnValue: unknown): Promise<void> {
		if (!this.groupByProperty) {
			new Notice('Could not detect the group by property. Ensure cards have frontmatter for the grouped property.');
			return;
		}

		await updateGroupByProperty(file, this.groupByProperty, newColumnValue, this.app);
	}

	static getViewOptions(): ViewOption[] {
		return [
			{
				type: 'property',
				key: 'dependencyProperty',
				displayName: 'Dependency property',
				default: 'note.depends_on',
			} as ViewOption,
		];
	}
}
