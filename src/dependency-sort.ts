import {
	App,
	BasesEntry,
	BasesPropertyId,
	NullValue,
} from 'obsidian';

/**
 * Extract all wikilink paths from a string.
 * Handles both single "[[Link]]" and multiple "[[A]], [[B]]" formats.
 */
function extractAllLinkpaths(raw: string): string[] {
	const paths: string[] = [];
	const regex = /\[\[([^\]|]+)/g;
	let match: RegExpExecArray | null;
	while ((match = regex.exec(raw)) !== null) {
		paths.push(match[1]);
	}
	return paths;
}

/**
 * Resolve dependency file paths from an entry's dependency property.
 * Returns file paths that exist within the provided entry set.
 */
function resolveDependencies(
	entry: BasesEntry,
	dependencyPropId: BasesPropertyId,
	app: App,
	entryPaths: Set<string>
): string[] {
	const value = entry.getValue(dependencyPropId);
	if (!value || value instanceof NullValue) return [];

	const raw = value.toString();
	if (!raw) return [];

	const linkpaths = extractAllLinkpaths(raw);
	const resolved: string[] = [];

	for (const linkpath of linkpaths) {
		const file = app.metadataCache.getFirstLinkpathDest(linkpath, entry.file.path);
		if (file && entryPaths.has(file.path)) {
			resolved.push(file.path);
		}
	}

	return resolved;
}

/**
 * Sort entries using stable topological sort (Kahn's algorithm) based on
 * a dependency wikilink property.
 *
 * Entries whose dependencies are outside the input set or have no dependencies
 * appear first. Circular dependencies are handled gracefully by appending
 * cycle participants in their original order. Entries with no dependency
 * relationship retain their original relative order (stable sort).
 */
export function sortByDependencies(
	entries: BasesEntry[],
	dependencyPropId: BasesPropertyId,
	app: App
): BasesEntry[] {
	if (entries.length <= 1) return entries;

	// Map file path → original index
	const pathToIndex = new Map<string, number>();
	const pathToEntry = new Map<string, BasesEntry>();
	const entryPaths = new Set<string>();

	for (let i = 0; i < entries.length; i++) {
		const path = entries[i].file.path;
		pathToIndex.set(path, i);
		pathToEntry.set(path, entries[i]);
		entryPaths.add(path);
	}

	// Build adjacency: dependents[A] = entries that depend on A
	// inDegree[B] = number of dependencies B has within this set
	const dependents = new Map<string, string[]>();
	const inDegree = new Map<string, number>();

	for (const path of entryPaths) {
		dependents.set(path, []);
		inDegree.set(path, 0);
	}

	for (const entry of entries) {
		const deps = resolveDependencies(entry, dependencyPropId, app, entryPaths);
		inDegree.set(entry.file.path, deps.length);
		for (const depPath of deps) {
			dependents.get(depPath)!.push(entry.file.path);
		}
	}

	// Kahn's algorithm with stable ordering (use original index as tiebreaker)
	// Use a sorted queue: always pick the entry with the lowest original index
	const queue: string[] = [];
	for (const path of entryPaths) {
		if (inDegree.get(path) === 0) {
			queue.push(path);
		}
	}
	queue.sort((a, b) => pathToIndex.get(a)! - pathToIndex.get(b)!);

	const result: BasesEntry[] = [];
	const processed = new Set<string>();

	while (queue.length > 0) {
		const path = queue.shift()!;
		processed.add(path);
		result.push(pathToEntry.get(path)!);

		// Collect newly freed entries, then sort by original index for stability
		const newlyFreed: string[] = [];
		for (const depPath of dependents.get(path)!) {
			const newDegree = inDegree.get(depPath)! - 1;
			inDegree.set(depPath, newDegree);
			if (newDegree === 0) {
				newlyFreed.push(depPath);
			}
		}

		if (newlyFreed.length > 0) {
			newlyFreed.sort((a, b) => pathToIndex.get(a)! - pathToIndex.get(b)!);
			// Insert into queue maintaining sorted order
			for (const freed of newlyFreed) {
				const freedIdx = pathToIndex.get(freed)!;
				let insertAt = queue.length;
				for (let i = 0; i < queue.length; i++) {
					if (pathToIndex.get(queue[i])! > freedIdx) {
						insertAt = i;
						break;
					}
				}
				queue.splice(insertAt, 0, freed);
			}
		}
	}

	// Append cycle participants in original order
	if (processed.size < entries.length) {
		for (const entry of entries) {
			if (!processed.has(entry.file.path)) {
				result.push(entry);
			}
		}
	}

	return result;
}
