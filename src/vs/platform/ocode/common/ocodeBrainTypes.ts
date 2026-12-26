/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Second Brain ("Ikinci Beyin") shared contracts.
 *
 * Pure types and constants with zero Node or DOM dependencies so they can be
 * shared by the common knowledge engine, browser UI, and unit tests.
 */

export const BRAIN_NOTE_CATEGORIES = [
	'architecture',
	'decision',
	'snippet',
	'debug',
	'security',
	'game',
	'3d',
	'motion',
	'note',
] as const;

export type BrainNoteCategory = typeof BRAIN_NOTE_CATEGORIES[number];

export const BRAIN_DEFAULT_VAULT_PATH = '.o-code/second-brain';
export const BRAIN_DEFAULT_MAX_INDEXED_FILES = 120;
export const BRAIN_CONTEXT_PACK_HEADER = '# O Code Second Brain Context Pack';

export interface IBrainNote {
	id: string;
	slug: string;
	title: string;
	category: BrainNoteCategory;
	tags: string[];
	wikilinks: string[];
	backlinks: string[];
	filePath?: string;
	body: string;
	createdAt: string;
	updatedAt: string;
}

export interface IBrainGraphNode {
	id: string;
	title: string;
	category: BrainNoteCategory;
	degree: number;
	tags: string[];
	x?: number;
	y?: number;
}

export interface IBrainGraphEdge {
	source: string;
	target: string;
	kind: 'wikilink' | 'shared-tag';
}

export interface IBrainGraphStats {
	noteCount: number;
	linkCount: number;
	tagCount: number;
	orphanCount: number;
}

export interface IBrainGraph {
	nodes: IBrainGraphNode[];
	edges: IBrainGraphEdge[];
	stats: IBrainGraphStats;
}

export interface IBrainSearchHit {
	noteId: string;
	title: string;
	category: BrainNoteCategory;
	score: number;
	snippet: string;
	matchedTerms: string[];
}

export interface IBrainContextPack {
	query: string;
	generatedAt: string;
	totalNotesScanned: number;
	hits: IBrainSearchHit[];
	markdown: string;
}

export interface IBrainNoteDraft {
	readonly id?: string;
	readonly title: string;
	readonly category: BrainNoteCategory;
	readonly tags: string[];
	readonly body: string;
}

export interface IBrainStateSnapshot {
	readonly notes: IBrainNote[];
	readonly graph: IBrainGraph;
	readonly tags: string[];
	readonly vaultPath: string;
	readonly workspaceName: string;
	readonly ephemeral: boolean;
}

export function isBrainNoteCategory(value: unknown): value is BrainNoteCategory {
	return typeof value === 'string' && (BRAIN_NOTE_CATEGORIES as readonly string[]).includes(value);
}
