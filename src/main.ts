import { Plugin } from 'obsidian';
import { KanbanView } from './kanban-view';
import { TreeView } from './tree-view';
import { KanbanSettings, DEFAULT_SETTINGS, KanbanSettingTab } from './settings';

export default class BasesKanbanPlugin extends Plugin {
	settings: KanbanSettings;

	async onload() {
		await this.loadSettings();

		this.registerBasesView('kanban', {
			name: 'Kanban',
			icon: 'lucide-kanban',
			factory: (controller, containerEl) => new KanbanView(controller, containerEl, this),
			options: () => KanbanView.getViewOptions(),
		});

		this.registerBasesView('tree', {
			name: 'Tree',
			icon: 'lucide-list-tree',
			factory: (controller, containerEl) => new TreeView(controller, containerEl, this),
			options: () => TreeView.getViewOptions(),
		});

		this.addSettingTab(new KanbanSettingTab(this.app, this));
	}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}

	onunload() {
	}
}
