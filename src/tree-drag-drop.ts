import { TFile, BasesEntry } from 'obsidian';

export interface TreeDragDropCallbacks {
	onReparent: (file: TFile, newParentFile: TFile | null, targetGroupId: string | null) => Promise<void>;
}

interface TreeDragState {
	entry: BasesEntry;
	element: HTMLElement;
	dragPreviewEl: HTMLElement | null;
	sourceGroupId: string | null;
}

/**
 * Manages drag and drop for tree view reparenting.
 *
 * Dropping on a row makes the dragged item a child of that row.
 * Dropping on the list background (empty space) moves to root.
 * When dropping across groups, the targetGroupId is passed to the callback
 * so the groupBy property can also be updated.
 */
export class TreeDragDropManager {
	private callbacks: TreeDragDropCallbacks;
	private dragState: TreeDragState | null = null;
	private allListEls: HTMLElement[] = [];
	private suppressClickUntil = 0;
	private activeDropTarget: HTMLElement | null = null;

	constructor(callbacks: TreeDragDropCallbacks) {
		this.callbacks = callbacks;
	}

	public initList(listEl: HTMLElement, groupId: string | null): void {
		this.allListEls.push(listEl);
		listEl.dataset.groupId = groupId ?? '';

		listEl.addEventListener('dragover', (e) => this.handleListDragOver(e, listEl));
		listEl.addEventListener('drop', (e) => this.handleListDrop(e, listEl, groupId));
	}

	public initGroupHeader(headerEl: HTMLElement, groupId: string): void {
		headerEl.addEventListener('dragover', (e) => this.handleGroupHeaderDragOver(e, headerEl));
		headerEl.addEventListener('dragleave', (e) => this.handleGroupHeaderDragLeave(e, headerEl));
		headerEl.addEventListener('drop', (e) => this.handleGroupHeaderDrop(e, headerEl, groupId));
	}

	public destroy(): void {
		this.allListEls = [];
		this.dragState = null;
		this.suppressClickUntil = 0;
		this.clearDropHighlight();
	}

	public shouldSuppressClick(): boolean {
		return Date.now() < this.suppressClickUntil;
	}

	public makeNodeDraggable(
		rowEl: HTMLElement,
		entry: BasesEntry,
		groupId: string | null
	): void {
		rowEl.setAttribute('draggable', 'true');
		rowEl.classList.add('bases-tree-draggable');

		rowEl.addEventListener('dragstart', (e) => this.handleDragStart(e, rowEl, entry, groupId));
		rowEl.addEventListener('dragend', () => this.handleDragEnd());
		rowEl.addEventListener('dragover', (e) => this.handleRowDragOver(e, rowEl));
		rowEl.addEventListener('dragleave', (e) => this.handleRowDragLeave(e, rowEl));
		rowEl.addEventListener('drop', (e) => this.handleRowDrop(e, rowEl, entry, groupId));
	}

	private handleDragStart(e: DragEvent, rowEl: HTMLElement, entry: BasesEntry, groupId: string | null): void {
		if (!e.dataTransfer) return;
		this.suppressClickUntil = Date.now() + 250;
		e.stopPropagation();

		const dragPreviewEl = this.createDragPreview(rowEl);
		if (dragPreviewEl) {
			const rect = rowEl.getBoundingClientRect();
			const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
			const offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
			e.dataTransfer.setDragImage(dragPreviewEl, offsetX, offsetY);
		}

		this.dragState = { entry, element: rowEl, dragPreviewEl, sourceGroupId: groupId };
		e.dataTransfer.effectAllowed = 'move';
		e.dataTransfer.setData('text/plain', `tree:${entry.file.path}`);

		// Mark all lists as drag-active
		for (const el of this.allListEls) {
			el.classList.add('bases-tree-dragging-active');
		}
		requestAnimationFrame(() => {
			const nodeEl = rowEl.closest('.bases-tree-node');
			if (nodeEl instanceof HTMLElement) {
				nodeEl.classList.add('bases-tree-dragging');
			}
		});
	}

	private createDragPreview(rowEl: HTMLElement): HTMLElement | null {
		const previewEl = rowEl.cloneNode(true);
		if (!(previewEl instanceof HTMLElement)) return null;

		const rect = rowEl.getBoundingClientRect();
		previewEl.classList.add('bases-tree-drag-preview');
		previewEl.style.width = `${Math.ceil(rect.width)}px`;
		previewEl.style.height = `${Math.ceil(rect.height)}px`;
		document.body.appendChild(previewEl);
		return previewEl;
	}

	private handleDragEnd(): void {
		this.clearDragState();
	}

	private handleRowDragOver(e: DragEvent, rowEl: HTMLElement): void {
		if (!this.dragState) return;
		if (this.dragState.element === rowEl) return;

		e.preventDefault();
		e.stopPropagation();

		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}

		this.setDropHighlight(rowEl);
	}

	private handleRowDragLeave(e: DragEvent, rowEl: HTMLElement): void {
		const relatedTarget = e.relatedTarget as HTMLElement | null;
		if (relatedTarget && rowEl.contains(relatedTarget)) return;

		if (this.activeDropTarget === rowEl) {
			this.clearDropHighlight();
		}
	}

	private handleRowDrop(
		e: DragEvent,
		rowEl: HTMLElement,
		targetEntry: BasesEntry,
		targetGroupId: string | null
	): void {
		e.preventDefault();
		e.stopPropagation();

		if (!this.dragState) return;
		if (this.dragState.element === rowEl) return;

		// Pass targetGroupId only if it differs from source
		const groupId = targetGroupId !== this.dragState.sourceGroupId ? targetGroupId : null;
		void this.callbacks.onReparent(this.dragState.entry.file, targetEntry.file, groupId);
		this.clearDragState();
	}

	private handleListDragOver(e: DragEvent, listEl: HTMLElement): void {
		if (!this.dragState) return;

		const target = e.target as HTMLElement;
		if (target.closest('.bases-tree-node-row')) return;

		e.preventDefault();
		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}

		this.clearDropHighlight();
		listEl.classList.add('bases-tree-drop-root');
	}

	private handleListDrop(e: DragEvent, listEl: HTMLElement, groupId: string | null): void {
		if (!this.dragState) return;

		const target = e.target as HTMLElement;
		if (target.closest('.bases-tree-node-row')) return;

		e.preventDefault();

		const effectiveGroupId = groupId !== this.dragState.sourceGroupId ? groupId : null;
		void this.callbacks.onReparent(this.dragState.entry.file, null, effectiveGroupId);
		this.clearDragState();
	}

	// Group header drop zones
	private handleGroupHeaderDragOver(e: DragEvent, headerEl: HTMLElement): void {
		if (!this.dragState) return;

		e.preventDefault();
		e.stopPropagation();

		if (e.dataTransfer) {
			e.dataTransfer.dropEffect = 'move';
		}

		this.setDropHighlight(headerEl);
	}

	private handleGroupHeaderDragLeave(e: DragEvent, headerEl: HTMLElement): void {
		const relatedTarget = e.relatedTarget as HTMLElement | null;
		if (relatedTarget && headerEl.contains(relatedTarget)) return;

		if (this.activeDropTarget === headerEl) {
			this.clearDropHighlight();
		}
	}

	private handleGroupHeaderDrop(e: DragEvent, headerEl: HTMLElement, groupId: string): void {
		e.preventDefault();
		e.stopPropagation();

		if (!this.dragState) return;

		// Drop on group header → move to root of that group
		const effectiveGroupId = groupId !== this.dragState.sourceGroupId ? groupId : null;
		void this.callbacks.onReparent(this.dragState.entry.file, null, effectiveGroupId);
		this.clearDragState();
	}

	private setDropHighlight(el: HTMLElement): void {
		this.clearDropHighlight();
		el.classList.add('bases-tree-drop-child');
		this.activeDropTarget = el;
	}

	private clearDropHighlight(): void {
		if (this.activeDropTarget) {
			this.activeDropTarget.classList.remove('bases-tree-drop-child');
			this.activeDropTarget = null;
		}
		for (const el of this.allListEls) {
			el.classList.remove('bases-tree-drop-root');
		}
	}

	private clearDragState(): void {
		if (this.dragState) {
			const nodeEl = this.dragState.element.closest('.bases-tree-node');
			if (nodeEl instanceof HTMLElement) {
				nodeEl.classList.remove('bases-tree-dragging');
			}
			if (this.dragState.dragPreviewEl) {
				this.dragState.dragPreviewEl.remove();
			}
		}

		this.clearDropHighlight();

		for (const el of this.allListEls) {
			el.classList.remove('bases-tree-dragging-active');
		}

		this.dragState = null;
		this.suppressClickUntil = Date.now() + 250;
	}
}
