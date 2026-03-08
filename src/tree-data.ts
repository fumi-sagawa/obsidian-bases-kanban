import {
	App,
	BasesEntry,
	BasesPropertyId,
	NullValue,
	TFile,
} from 'obsidian';

export interface TreeNode {
	entry: BasesEntry;
	children: TreeNode[];
	depth: number;
}

/**
 * Build a tree from flat BasesEntry[] using a parent wikilink property.
 * Entries whose parent is not in the dataset (or has no parent) become roots.
 * Circular references are broken by promoting nodes to root level.
 */
export function buildTree(
	entries: BasesEntry[],
	parentPropId: BasesPropertyId,
	app: App
): TreeNode[] {
	// Index all entries by file path
	const nodeMap = new Map<string, TreeNode>();
	for (const entry of entries) {
		nodeMap.set(entry.file.path, { entry, children: [], depth: 0 });
	}

	// Track each node's parent path for cycle detection
	const parentMap = new Map<string, string>();
	const roots: TreeNode[] = [];

	// Link children to parents
	for (const entry of entries) {
		const node = nodeMap.get(entry.file.path)!;
		const parentFile = resolveParentFile(entry, parentPropId, app);

		if (parentFile) {
			const parentNode = nodeMap.get(parentFile.path);
			if (parentNode) {
				parentNode.children.push(node);
				parentMap.set(entry.file.path, parentFile.path);
				continue;
			}
		}
		roots.push(node);
	}

	// Detect cycles: walk up the parent chain from each node.
	// If we revisit a node, there's a cycle — break it by moving to root.
	const confirmed = new Set<string>(); // known acyclic nodes
	for (const path of parentMap.keys()) {
		if (confirmed.has(path)) continue;

		const chain: string[] = [];
		const chainSet = new Set<string>();
		let current: string | undefined = path;

		while (current && !confirmed.has(current)) {
			if (chainSet.has(current)) {
				// Found a cycle — promote this node to root
				const cycleNode = nodeMap.get(current)!;
				const cycleParentPath = parentMap.get(current);
				if (cycleParentPath) {
					const cycleParent = nodeMap.get(cycleParentPath);
					if (cycleParent) {
						cycleParent.children = cycleParent.children.filter(
							(c) => c.entry.file.path !== current
						);
					}
				}
				roots.push(cycleNode);
				parentMap.delete(current);
				break;
			}
			chain.push(current);
			chainSet.add(current);
			current = parentMap.get(current);
		}

		// All nodes in this chain are confirmed acyclic
		for (const p of chain) {
			confirmed.add(p);
		}
	}

	// Assign depths
	const assignDepths = (nodes: TreeNode[], depth: number): void => {
		for (const node of nodes) {
			node.depth = depth;
			assignDepths(node.children, depth + 1);
		}
	};
	assignDepths(roots, 0);

	return roots;
}

/**
 * Resolve the parent TFile from an entry's parent property value.
 * The value is expected to be a wikilink string like "[[File Name-abc123]]".
 */
export function resolveParentFile(
	entry: BasesEntry,
	parentPropId: BasesPropertyId,
	app: App
): TFile | null {
	const value = entry.getValue(parentPropId);
	if (!value || value instanceof NullValue) return null;

	const raw = value.toString();
	if (!raw) return null;

	const linkpath = extractLinkpath(raw);
	if (!linkpath) return null;

	return app.metadataCache.getFirstLinkpathDest(linkpath, entry.file.path);
}

/**
 * Extract the link path from a wikilink string.
 * Handles formats: "[[path]]", "[[path|display]]"
 */
export function extractLinkpath(raw: string): string | null {
	const match = raw.match(/^\[\[([^\]|]+)/);
	return match ? match[1] : null;
}
