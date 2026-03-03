import { TFile } from 'obsidian';
import type { BasesEntry } from 'obsidian';

export interface DragState {
	sourceColumnId: string;
	element: HTMLElement;
	entry: BasesEntry;
	dragPreviewEl: HTMLElement | null;
}

export interface DragDropCallbacks {
	onCardMoveToColumn: (file: TFile, newColumnValue: unknown) => Promise<void>;
}

/**
 * Manages drag and drop operations for cards in the kanban board.
 *
 * Drag and drop is intentionally limited to cross-column card moves,
 * which update the grouped frontmatter property.
 */
export class DragDropManager {
	private callbacks: DragDropCallbacks;
	private dragState: DragState | null = null;
	private boardEl: HTMLElement | null = null;
	private suppressCardClickUntil = 0;

	constructor(callbacks: DragDropCallbacks) {
		this.callbacks = callbacks;
	}

	/**
	 * Initialize drag and drop on the board.
	 */
	public initBoard(boardEl: HTMLElement): void {
		this.boardEl = boardEl;
	}

	/**
	 * Clean up when view is unloaded.
	 */
	public destroy(): void {
		this.boardEl = null;
		this.dragState = null;
		this.suppressCardClickUntil = 0;
	}

	/**
	 * Prevent accidental card open right after drag and drop.
	 */
	public shouldSuppressCardClick(): boolean {
		return Date.now() < this.suppressCardClickUntil;
	}

	/**
	 * Make a card draggable.
	 */
	public makeCardDraggable(
		cardEl: HTMLElement,
		entry: BasesEntry,
		columnId: string,
		columnValue: unknown
	): void {
		cardEl.setAttribute('draggable', 'true');
		cardEl.classList.add('bases-kanban-draggable');

		cardEl.addEventListener('dragstart', (e) => this.handleCardDragStart(e, cardEl, entry, columnId));
		cardEl.addEventListener('dragend', (e) => this.handleDragEnd(e));
		cardEl.addEventListener('dragover', (e) => this.handleCardDragOver(e, cardEl, columnId));
		cardEl.addEventListener('drop', (e) => this.handleCardDrop(e, columnId, columnValue));
	}

	/**
	 * Set up a cards container as a drop zone.
	 */
	public setupCardsDropZone(cardsEl: HTMLElement, columnId: string, columnValue: unknown): void {
		cardsEl.addEventListener('dragover', (e) => this.handleCardsContainerDragOver(e, cardsEl, columnId));
		cardsEl.addEventListener('dragleave', (e) => this.handleDragLeave(e, cardsEl));
		cardsEl.addEventListener('drop', (e) => this.handleCardsContainerDrop(e, columnId, columnValue));
	}

	private handleCardDragStart(
		e: DragEvent,
		cardEl: HTMLElement,
		entry: BasesEntry,
		columnId: string
	): void {
		if (!e.dataTransfer) return;
		this.suppressCardClickUntil = Date.now() + 250;

		e.stopPropagation();

		const dragPreviewEl = this.createDragPreview(cardEl);
		if (dragPreviewEl) {
			const rect = cardEl.getBoundingClientRect();
			const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
			const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
			e.dataTransfer.setDragImage(dragPreviewEl, offsetX, offsetY);
		}

		this.dragState = {
			sourceColumnId: columnId,
			element: cardEl,
			entry,
			dragPreviewEl,
		};

		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('text/plain', `card:${entry.file.path}`);

		this.boardEl?.classList.add('dragging-active');
		requestAnimationFrame(() => {
			cardEl.classList.add('bases-kanban-dragging');
		});
	}

	private createDragPreview(cardEl: HTMLElement): HTMLElement | null {
		const previewEl = cardEl.cloneNode(true);
		if (!(previewEl instanceof HTMLElement)) {
			return null;
		}

		const rect = cardEl.getBoundingClientRect();
		previewEl.classList.add('bases-kanban-drag-preview');
		previewEl.style.width = `${Math.ceil(rect.width)}px`;
		previewEl.style.height = `${Math.ceil(rect.height)}px`;
		document.body.appendChild(previewEl);
		return previewEl;
	}

	private handleCardDragOver(
		e: DragEvent,
		cardEl: HTMLElement,
		targetColumnId: string
	): void {
		if (!this.dragState) return;
		if (this.dragState.sourceColumnId === targetColumnId) return;

		e.preventDefault();
		e.stopPropagation();

		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}

		const cardsEl = cardEl.parentElement;
		if (cardsEl) {
			this.setActiveDropZone(cardsEl);
		}
	}

	private handleCardDrop(
		e: DragEvent,
		targetColumnId: string,
		targetColumnValue: unknown
	): void {
		e.preventDefault();
		e.stopPropagation();

		if (!this.dragState) return;
		if (this.dragState.sourceColumnId === targetColumnId) return;

		void this.processCardDrop(this.dragState.entry, targetColumnValue);
		this.clearDragState();
	}

	private handleCardsContainerDragOver(
		e: DragEvent,
		cardsEl: HTMLElement,
		targetColumnId: string
	): void {
		if (!this.dragState) return;
		if (this.dragState.sourceColumnId === targetColumnId) return;

		e.preventDefault();

		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}

		this.setActiveDropZone(cardsEl);
	}

	private handleCardsContainerDrop(
		e: DragEvent,
		targetColumnId: string,
		targetColumnValue: unknown
	): void {
		e.preventDefault();

		if (!this.dragState) return;
		if (this.dragState.sourceColumnId === targetColumnId) return;

		void this.processCardDrop(this.dragState.entry, targetColumnValue);
		this.clearDragState();
	}

	private async processCardDrop(entry: BasesEntry, targetColumnValue: unknown): Promise<void> {
		await this.callbacks.onCardMoveToColumn(entry.file, targetColumnValue);
	}

	private getDropZoneElement(element: HTMLElement): HTMLElement {
		return element.closest<HTMLElement>('.bases-kanban-column') ?? element;
	}

	private setActiveDropZone(cardsEl: HTMLElement): void {
		const dropZoneEl = this.getDropZoneElement(cardsEl);
		if (this.boardEl) {
			this.boardEl.querySelectorAll('.bases-kanban-drop-zone-active').forEach(el => {
				el.classList.remove('bases-kanban-drop-zone-active');
			});
		}
		dropZoneEl.classList.add('bases-kanban-drop-zone-active');
	}

	private handleDragEnd(_e: DragEvent): void {
		this.clearDragState();
	}

	private handleDragLeave(e: DragEvent, element: HTMLElement): void {
		const dropZoneEl = this.getDropZoneElement(element);
		const relatedTarget = e.relatedTarget as HTMLElement | null;
		if (relatedTarget && dropZoneEl.contains(relatedTarget)) {
			return;
		}

		dropZoneEl.classList.remove('bases-kanban-drop-zone-active');
	}

	private clearDragState(): void {
		if (this.dragState?.element) {
			this.dragState.element.classList.remove('bases-kanban-dragging');
		}
		if (this.dragState?.dragPreviewEl) {
			this.dragState.dragPreviewEl.remove();
		}

		if (this.boardEl) {
			this.boardEl.classList.remove('dragging-active');
			this.boardEl.querySelectorAll('.bases-kanban-drop-zone-active').forEach(el => {
				el.classList.remove('bases-kanban-drop-zone-active');
			});
		}

		this.dragState = null;
		this.suppressCardClickUntil = Date.now() + 250;
	}
}
