import {
	App,
	BasesEntry,
	BasesEntryGroup,
	BasesPropertyId,
	BooleanValue,
	ListValue,
	NullValue,
	NumberValue,
	TFile,
	Value,
} from 'obsidian';

/**
 * Detect the groupBy property by finding which frontmatter property
 * matches the group key values.
 */
export function detectGroupByProperty(
	groups: BasesEntryGroup[],
	allProperties: BasesPropertyId[],
	app: App
): string | null {
	const groupWithKey = groups.find(g => g.hasKey() && g.entries.length > 0);
	if (!groupWithKey || !groupWithKey.key) {
		return null;
	}

	const groupKey = groupWithKey.key;
	const entry = groupWithKey.entries[0];

	const fileCache = app.metadataCache.getFileCache(entry.file);
	const frontmatter = fileCache?.frontmatter;

	if (frontmatter) {
		for (const propName of Object.keys(frontmatter)) {
			if (propName === 'position') continue;

			const propId = `note.${propName}` as BasesPropertyId;
			const propValue = entry.getValue(propId);
			if (propValue && valuesMatch(propValue, groupKey)) {
				return propName;
			}
		}
	}

	for (const propId of allProperties) {
		if (!propId.startsWith('note.')) continue;

		const value = entry.getValue(propId);
		if (value && valuesMatch(value, groupKey)) {
			return propId.substring(5);
		}
	}

	return null;
}

/**
 * Get the frontmatter-compatible value for a group's key.
 */
export function getFrontmatterValueForGroup(
	group: BasesEntryGroup,
	groupByProperty: string | null,
	app: App
): unknown {
	if (group.key === undefined || group.key instanceof NullValue) {
		return null;
	}

	if (!groupByProperty || group.entries.length === 0) {
		return convertValueToFrontmatter(group.key);
	}

	const sampleEntry = group.entries[0];
	const fileCache = app.metadataCache.getFileCache(sampleEntry.file);
	const frontmatter = fileCache?.frontmatter;

	if (frontmatter && Object.prototype.hasOwnProperty.call(frontmatter, groupByProperty)) {
		return cloneFrontmatterValue(frontmatter[groupByProperty]);
	}

	const propertyValue = sampleEntry.getValue(`note.${groupByProperty}` as BasesPropertyId);
	if (propertyValue) {
		return convertValueToFrontmatter(propertyValue);
	}

	return convertValueToFrontmatter(group.key);
}

/**
 * Update the groupBy frontmatter property on a file.
 */
export async function updateGroupByProperty(
	file: TFile,
	groupByProperty: string,
	newValue: unknown,
	app: App
): Promise<void> {
	await app.fileManager.processFrontMatter(file, (fm) => {
		if (newValue === null || newValue === undefined) {
			delete fm[groupByProperty];
		} else {
			fm[groupByProperty] = cloneFrontmatterValue(newValue);
		}
	});
}

export function convertValueToFrontmatter(value: Value): unknown {
	if (value instanceof NullValue) {
		return null;
	}
	if (value instanceof ListValue) {
		return value
			.toString()
			.split(',')
			.map((item) => item.trim())
			.filter((item) => item.length > 0)
			.map((item) => item.startsWith('#') ? item.substring(1) : item);
	}
	if (value instanceof NumberValue) {
		const parsed = Number(value.toString());
		return Number.isNaN(parsed) ? value.toString() : parsed;
	}
	if (value instanceof BooleanValue) {
		return value.isTruthy();
	}
	return value.toString();
}

export function cloneFrontmatterValue(value: unknown): unknown {
	if (Array.isArray(value)) {
		return value.map((item) => cloneFrontmatterValue(item));
	}

	if (value !== null && typeof value === 'object') {
		const cloned: Record<string, unknown> = {};
		for (const [key, objectValue] of Object.entries(value as Record<string, unknown>)) {
			cloned[key] = cloneFrontmatterValue(objectValue);
		}
		return cloned;
	}

	return value;
}

function valuesMatch(a: Value, b: Value): boolean {
	return Value.equals(a, b) || Value.looseEquals(a, b);
}
