/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import assert from 'assert';
import { ensureNoDisposablesAreLeakedInTestSuite } from '../../../../../base/test/common/utils.js';
import { BRAIN_CONTEXT_PACK_HEADER, type IBrainNote } from '../../../../../platform/ocode/common/ocodeBrainTypes.js';
import {
	buildBrainContextPack,
	collectBrainTags,
	computeBacklinks,
	createStarterBrainNotes,
	extractHashtags,
	extractWikilinks,
	indexWorkspaceFile,
	isBrainIndexableWorkspaceFile,
	normalizeBrainSlug,
	normalizeBrainTag,
	OCodeSecondBrainEngine,
	parseBrainMarkdown,
	searchBrainNotes,
	serializeBrainMarkdown,
	shouldSkipBrainIndexPath,
	slugifyBrainTitle,
	tokenizeBrainText,
} from '../../common/brainEngine.js';
/* eslint-disable local/code-layering, local/code-import-patterns -- brainStudioHtml is pure and DOM-free; exercised here for palette and script checks */
import {
	buildBrainSidebarHtml,
	buildBrainStudioHtml,
	getBrainCategoryLabel,
	getBrainStrings,
	parseBrainWebviewRequest,
	resolveBrainLocale,
} from '../../browser/brainStudioHtml.js';
/* eslint-enable local/code-layering, local/code-import-patterns */

const FIXED_TIME = '2026-01-01T00:00:00.000Z';

function makeNote(id: string, title: string, tags: string[], body: string): IBrainNote {
	return {
		id,
		slug: id,
		title,
		category: 'note',
		tags,
		wikilinks: [],
		backlinks: [],
		body,
		createdAt: FIXED_TIME,
		updatedAt: FIXED_TIME,
	};
}

suite('O Code Second Brain', () => {

	ensureNoDisposablesAreLeakedInTestSuite();

	suite('Markdown + YAML frontmatter', () => {

		const rawNote = [
			'---',
			'title: \'ADR-001: Local-First Storage\'',
			'category: decision',
			'tags: [Architecture, "Zero Data Retention", "#zdr"]',
			'createdAt: 2026-01-02T03:04:05.000Z',
			'updatedAt: 2026-01-03T03:04:05.000Z',
			'---',
			'# ADR-001: Local-First Storage',
			'',
			'Links to [[Project Architecture]] and [[zdr-rules|ZDR Rules]] and [[decision-log#ADR-001]].',
			'',
			'Inline `[[Ignored Inline]]` and code:',
			'```md',
			'[[Ignored Fence]]',
			'#ignored-fence',
			'```',
			'',
			'URL fragment: https://example.com/docs#section and heading below.',
			'',
			'## Heading Hashtag Not Tag',
			'',
			'Real tags: #Architecture and #Güvenlik and #123.',
		].join('\n');

		test('parses frontmatter, wikilinks, and hashtags without false positives', () => {
			const note = parseBrainMarkdown(rawNote, 'adr-001', 'docs/adr-001.md');
			assert.deepStrictEqual(
				{
					id: note.id,
					slug: note.slug,
					title: note.title,
					category: note.category,
					tags: note.tags,
					wikilinks: note.wikilinks,
					backlinks: note.backlinks,
					filePath: note.filePath,
					createdAt: note.createdAt,
					updatedAt: note.updatedAt,
				},
				{
					id: 'adr-001',
					slug: 'adr-001',
					title: 'ADR-001: Local-First Storage',
					category: 'decision',
					tags: ['architecture', 'zero-data-retention', 'zdr', 'güvenlik'],
					wikilinks: ['project-architecture', 'zdr-rules', 'decision-log'],
					backlinks: [],
					filePath: 'docs/adr-001.md',
					createdAt: '2026-01-02T03:04:05.000Z',
					updatedAt: '2026-01-03T03:04:05.000Z',
				}
			);
			assert.ok(note.body.startsWith('# ADR-001: Local-First Storage'));
			assert.ok(note.body.includes('[[Ignored Fence]]'));
		});

		test('serializes and round-trips through YAML frontmatter', () => {
			const note = parseBrainMarkdown(rawNote, 'adr-001', 'docs/adr-001.md');
			const serialized = serializeBrainMarkdown(note);
			assert.deepStrictEqual(serialized.split('\n').slice(0, 8), [
				'---',
				'title: \'ADR-001: Local-First Storage\'',
				'category: decision',
				'tags: [architecture, zero-data-retention, zdr, \'güvenlik\']',
				'createdAt: \'2026-01-02T03:04:05.000Z\'',
				'updatedAt: \'2026-01-03T03:04:05.000Z\'',
				'source: docs/adr-001.md',
				'---',
			]);
			const reparsed = parseBrainMarkdown(serialized, note.slug, note.filePath);
			const project = (value: IBrainNote) => ({
				id: value.id,
				slug: value.slug,
				title: value.title,
				category: value.category,
				tags: value.tags,
				wikilinks: value.wikilinks,
				filePath: value.filePath,
				body: value.body,
				createdAt: value.createdAt,
				updatedAt: value.updatedAt,
			});
			assert.deepStrictEqual(project(reparsed), project(note));
		});

		test('supports block arrays, BOM, CRLF, quoted strings, and headings fallback', () => {
			const blockRaw = '\uFEFF---\r\ntitle: "Block Array Note"\r\ncategory: security\r\ntags:\r\n  - ZDR\r\n  - privacy\r\n---\r\n\r\n# Block Array Note\r\n\r\nBody text #handler and #Okuyucu.\r\n';
			const block = parseBrainMarkdown(blockRaw, 'block-array-note');
			const plain = parseBrainMarkdown('# My Plain Note\n\nSome [[target-note]] text.', 'plain-file');
			const unknownCategory = parseBrainMarkdown('---\ncategory: 3d\ntags: []\n---\n# Cube Rig', 'cube-rig');
			assert.deepStrictEqual(
				{
					block: {
						title: block.title,
						category: block.category,
						tags: block.tags,
						wikilinks: block.wikilinks,
						body: block.body,
					},
					plain: {
						slug: plain.slug,
						title: plain.title,
						category: plain.category,
						wikilinks: plain.wikilinks,
					},
					unknownCategory: {
						category: unknownCategory.category,
						title: unknownCategory.title,
					},
				},
				{
					block: {
						title: 'Block Array Note',
						category: 'security',
						tags: ['zdr', 'privacy', 'handler', 'okuyucu'],
						wikilinks: [],
						body: '# Block Array Note\n\nBody text #handler and #Okuyucu.',
					},
					plain: {
						slug: 'plain-file',
						title: 'My Plain Note',
						category: 'note',
						wikilinks: ['target-note'],
					},
					unknownCategory: {
						category: '3d',
						title: 'Cube Rig',
					},
				}
			);
		});

		test('normalizes slugs, tags, and Turkish tokens', () => {
			assert.deepStrictEqual(
				{
					slug1: normalizeBrainSlug('İkinci Beyin Notu.md'),
					slug2: slugifyBrainTitle('Çalışma Alanı / 3D Sahne'),
					slug3: normalizeBrainSlug('---'),
					tag1: normalizeBrainTag('#Zero Data Retention'),
					tag2: normalizeBrainTag('GÜVENLİK'),
					tokens: tokenizeBrainText('İkinci Beyin Güvenlik'),
				},
				{
					slug1: 'ikinci-beyin-notu',
					slug2: 'calisma-alani-3d-sahne',
					slug3: '',
					tag1: 'zero-data-retention',
					tag2: 'güvenlik',
					tokens: ['ikinci', 'beyin', 'guvenlik'],
				}
			);
			assert.deepStrictEqual(
				{
					hashtags: extractHashtags('## Heading\n\n#alpha [link](https://x.dev/#beta) `#gamma` #delta #42 #epsilon'),
					wikilinks: extractWikilinks('[[Alpha Note]] [[beta|Alias]] [[gamma#section]] `[[skip]]` [[delta.md]]'),
				},
				{
					hashtags: ['alpha', 'delta', 'epsilon'],
					wikilinks: ['alpha-note', 'beta', 'gamma', 'delta'],
				}
			);
		});
	});

	suite('Backlinks and knowledge graph', () => {

		function createGraphEngine(): OCodeSecondBrainEngine {
			const engine = new OCodeSecondBrainEngine([], { now: () => FIXED_TIME });
			engine.createNote({ title: 'Alpha Node', category: 'architecture', tags: ['shared'], body: '# Alpha Node\n\nSee [[Beta Node]] and [[Missing Note]] and [[alpha-node]].' });
			engine.createNote({ title: 'Beta Node', category: 'decision', tags: ['shared'], body: '# Beta Node\n\nLinks back to [[Alpha Node]].' });
			engine.createNote({ title: 'Gamma Node', category: 'security', tags: ['solo-tag', 'shared'], body: '# Gamma Node\n\nNo wikilinks here.' });
			engine.createNote({ title: 'Delta Node', category: 'note', tags: [], body: '# Delta Node\n\nIsolated note.' });
			return engine;
		}

		test('resolves bidirectional backlinks and ignores self or missing targets', () => {
			const engine = createGraphEngine();
			assert.deepStrictEqual(
				{
					alpha: engine.getNote('alpha-node')?.wikilinks,
					backlinks: {
						alpha: engine.getNote('alpha-node')?.backlinks,
						beta: engine.getNote('beta-node')?.backlinks,
						gamma: engine.getNote('gamma-node')?.backlinks,
						delta: engine.getNote('delta-node')?.backlinks,
					},
					direct: [...computeBacklinks(engine.notes)].sort(([a], [b]) => a.localeCompare(b)).map(([id, links]) => `${id}<-${links.join(',')}`),
				},
				{
					alpha: ['beta-node', 'missing-note', 'alpha-node'],
					backlinks: {
						alpha: ['beta-node'],
						beta: ['alpha-node'],
						gamma: [],
						delta: [],
					},
					direct: ['alpha-node<-beta-node', 'beta-node<-alpha-node', 'delta-node<-', 'gamma-node<-'],
				}
			);
		});

		test('builds wikilink and shared-tag edges with degree and orphan stats', () => {
			const engine = createGraphEngine();
			const graph = engine.buildKnowledgeGraph();
			const wikilinkOnly = engine.buildKnowledgeGraph({ includeSharedTagEdges: false });
			assert.deepStrictEqual(
				{
					stats: graph.stats,
					edges: graph.edges.map(edge => `${edge.source}->${edge.target}:${edge.kind}`),
					nodes: graph.nodes.map(node => ({ id: node.id, degree: node.degree })),
					wikilinkOnly: {
						stats: wikilinkOnly.stats,
						edges: wikilinkOnly.edges.map(edge => `${edge.source}->${edge.target}:${edge.kind}`),
					},
					tags: collectBrainTags(engine.notes),
				},
				{
					stats: { noteCount: 4, linkCount: 3, tagCount: 2, orphanCount: 1 },
					edges: ['alpha-node->beta-node:wikilink', 'alpha-node->gamma-node:shared-tag', 'beta-node->gamma-node:shared-tag'],
					nodes: [
						{ id: 'alpha-node', degree: 2 },
						{ id: 'beta-node', degree: 2 },
						{ id: 'delta-node', degree: 0 },
						{ id: 'gamma-node', degree: 2 },
					],
					wikilinkOnly: {
						stats: { noteCount: 4, linkCount: 1, tagCount: 2, orphanCount: 2 },
						edges: ['alpha-node->beta-node:wikilink'],
					},
					tags: [{ tag: 'shared', count: 3 }, { tag: 'solo-tag', count: 1 }],
				}
			);
		});

		test('recomputes backlinks and graph after note mutations', () => {
			const engine = createGraphEngine();
			engine.updateNote('beta-node', { body: '# Beta Node\n\nNo links now. #fresh-tag' });
			const afterUpdate = {
				alphaBacklinks: engine.getNote('alpha-node')?.backlinks,
				betaTags: engine.getNote('beta-node')?.tags,
				edges: engine.buildKnowledgeGraph({ includeSharedTagEdges: false }).edges.map(edge => `${edge.source}->${edge.target}:${edge.kind}`),
			};
			assert.deepStrictEqual(afterUpdate, {
				alphaBacklinks: [],
				betaTags: ['shared', 'fresh-tag'],
				edges: ['alpha-node->beta-node:wikilink'],
			});
			engine.removeNote('gamma-node');
			const afterRemove = { stats: engine.buildKnowledgeGraph().stats, hasGamma: !!engine.getNote('gamma-node') };
			assert.deepStrictEqual(afterRemove, {
				stats: { noteCount: 3, linkCount: 1, tagCount: 2, orphanCount: 1 },
				hasGamma: false,
			});
		});

		test('creates cross-linked starter notes with a rich graph', () => {
			const engine = new OCodeSecondBrainEngine(createStarterBrainNotes(FIXED_TIME), { now: () => FIXED_TIME });
			const graph = engine.buildKnowledgeGraph();
			assert.deepStrictEqual(
				{
					titles: engine.notes.map(note => note.title),
					stats: graph.stats,
					edges: graph.edges.map(edge => `${edge.source}->${edge.target}:${edge.kind}`),
					degrees: graph.nodes.map(node => `${node.id}:${node.degree}`),
					backlinks: graph.nodes.map(node => `${node.id}<-${(engine.getNote(node.id)?.backlinks ?? []).join(',')}`),
				},
				{
					titles: ['Decision Log', 'Project Architecture', 'Zero Data Retention Rules'],
					stats: { noteCount: 3, linkCount: 3, tagCount: 7, orphanCount: 0 },
					edges: [
						'decision-log->project-architecture:wikilink',
						'decision-log->zero-data-retention:wikilink',
						'project-architecture->zero-data-retention:wikilink',
					],
					degrees: ['decision-log:2', 'project-architecture:2', 'zero-data-retention:2'],
					backlinks: [
						'decision-log<-project-architecture,zero-data-retention',
						'project-architecture<-decision-log,zero-data-retention',
						'zero-data-retention<-decision-log,project-architecture',
					],
				}
			);
		});
	});

	suite('BM25 search', () => {

		const searchCorpus: IBrainNote[] = [
			makeNote('retention-core', 'Zero Data Retention Policy', ['security', 'zdr'], 'Local-first architecture where note content stays on device.'),
			makeNote('retention-body', 'Release Notes', ['release'], 'Mentions retention once in the body about retention policies and data handling.'),
			makeNote('cache-notes', 'Cache Strategy', ['performance'], 'Retention of cached entries is bounded by a short TTL window.'),
			makeNote('unrelated', 'Game Loop Timing', ['godot'], 'Delta time clamps keep frame pacing steady for the physics step.'),
		];

		test('ranks by BM25 with title, tag, and body boosts', () => {
			const results = searchBrainNotes(searchCorpus, 'retention');
			const quoted = searchBrainNotes(searchCorpus, 'Zero Data Retention');
			const tagHit = searchBrainNotes(searchCorpus, 'security');
			const titleHit = searchBrainNotes(searchCorpus, 'strategy');
			assert.deepStrictEqual(
				{
					ids: results.map(hit => hit.noteId),
					scoresDescending: results.every((hit, index) => index === 0 || results[index - 1].score >= hit.score),
					first: {
						noteId: results[0].noteId,
						title: results[0].title,
						category: results[0].category,
						matchedTerms: results[0].matchedTerms,
					},
					quotedFirst: {
						noteId: quoted[0].noteId,
						matchedTerms: quoted[0].matchedTerms,
						snippet: quoted[0].snippet,
					},
					tagHit: tagHit.map(hit => hit.noteId),
					titleHit: titleHit[0]?.noteId,
					bodySnippet: results[1]?.snippet,
					limited: searchBrainNotes(searchCorpus, 'retention', 1).length,
					stopped: searchBrainNotes(searchCorpus, 'the and of'),
				},
				{
					ids: ['retention-core', 'retention-body', 'cache-notes'],
					scoresDescending: true,
					first: {
						noteId: 'retention-core',
						title: 'Zero Data Retention Policy',
						category: 'note',
						matchedTerms: ['retention'],
					},
					quotedFirst: {
						noteId: 'retention-core',
						matchedTerms: ['zero', 'data', 'retention'],
						snippet: '**Zero** **Data** **Retention** Policy',
					},
					tagHit: ['retention-core'],
					titleHit: 'cache-notes',
					bodySnippet: 'Mentions **retention** once in the body about **retention** policies and data handling.',
					limited: 1,
					stopped: [],
				}
			);
		});

		test('matches Turkish queries across I variants and diacritics', () => {
			const trCorpus: IBrainNote[] = [
				makeNote('tr-title', 'Güvenlik Kuralları', ['guvenlik'], 'Sıfır veri saklama ilkeleri burada açıklanır.'),
				makeNote('tr-body', 'Arayüz Notları', ['arayuz'], 'Bu notta güvenlik konusuna kısaca değinilir.'),
				makeNote('tr-dotted', 'İkinci Beyin Mimarisi', [], 'Yerel bilgi grafiği.'),
				makeNote('en-note', 'Security Rules', ['security'], 'Zero data retention rules for local vaults.'),
			];
			const upper = searchBrainNotes(trCorpus, 'GÜVENLİK');
			const lower = searchBrainNotes(trCorpus, 'güvenlik');
			const ascii = searchBrainNotes(trCorpus, 'guvenlik');
			const sentence = searchBrainNotes(trCorpus, 'sıfır veri');
			const dotted = searchBrainNotes(trCorpus, 'İkinci Beyin');
			assert.deepStrictEqual(
				{
					upperIds: upper.map(hit => hit.noteId),
					lowerIds: lower.map(hit => hit.noteId),
					asciiIds: ascii.map(hit => hit.noteId),
					upperTerms: upper[0]?.matchedTerms,
					asciiTerms: ascii[0]?.matchedTerms,
					turkishSnippet: upper[0]?.snippet,
					sentenceIds: sentence.map(hit => hit.noteId),
					dottedIds: dotted.map(hit => hit.noteId),
				},
				{
					upperIds: ['tr-title', 'tr-body'],
					lowerIds: ['tr-title', 'tr-body'],
					asciiIds: ['tr-title', 'tr-body'],
					upperTerms: ['güvenlik'],
					asciiTerms: ['guvenlik'],
					turkishSnippet: '**Güvenlik** Kuralları',
					sentenceIds: ['tr-title'],
					dottedIds: ['tr-dotted'],
				}
			);
		});
	});

	suite('Engine mutations and context packs', () => {

		test('creates unique slugs, updates links, and keeps tags in sync', () => {
			const engine = new OCodeSecondBrainEngine([], { now: () => FIXED_TIME });
			const first = engine.createNote({ title: 'Zero Data Retention', tags: ['ZDR', '#zdr'], body: '# Zero Data Retention\n\nSee [[Decision Log]] and #security.' });
			const second = engine.createNote({ title: 'Zero Data Retention' });
			const decision = engine.createNote({ title: 'Decision Log', category: 'decision', tags: ['Decision'], body: '# Decision Log\n\nRecorded decision.' });
			const saved = engine.saveDraft({ id: first.id, title: 'Zero Data Retention Policy', category: 'security', tags: ['zdr'], body: 'Updated #privacy [[Decision Log]]' });
			assert.deepStrictEqual(
				{
					first: { slug: first.slug, category: first.category, tags: first.tags, wikilinks: first.wikilinks },
					second: { slug: second.slug, category: second.category },
					decision: { slug: decision.slug, category: decision.category, backlinks: decision.backlinks },
					saved: { slug: saved.slug, title: saved.title, category: saved.category, tags: saved.tags, wikilinks: saved.wikilinks, updatedAt: saved.updatedAt },
					backlinksAfter: engine.getNote('decision-log')?.backlinks,
					allTags: engine.getTags(),
					size: engine.size,
				},
				{
					first: { slug: 'zero-data-retention', category: 'security', tags: ['zdr', 'security'], wikilinks: ['decision-log'] },
					second: { slug: 'zero-data-retention-2', category: 'note' },
					decision: { slug: 'decision-log', category: 'decision', backlinks: ['zero-data-retention'] },
					saved: { slug: 'zero-data-retention', title: 'Zero Data Retention Policy', category: 'security', tags: ['zdr', 'privacy'], wikilinks: ['decision-log'], updatedAt: FIXED_TIME },
					backlinksAfter: ['zero-data-retention'],
					allTags: [{ tag: 'decision', count: 1 }, { tag: 'privacy', count: 1 }, { tag: 'zdr', count: 1 }],
					size: 3,
				}
			);
		});

		test('builds grounded context packs with hits, links, and vault index', () => {
			const engine = new OCodeSecondBrainEngine(createStarterBrainNotes(FIXED_TIME), { now: () => FIXED_TIME });
			const pack = engine.buildContextPack('zero data retention', 3);
			const overview = engine.buildContextPack('', 5);
			const miss = engine.buildContextPack('nonexistent-quantum-token', 3);
			const standalone = buildBrainContextPack(engine.notes, 'retention', 1, FIXED_TIME);
			assert.deepStrictEqual(
				{
					query: pack.query,
					generatedAt: pack.generatedAt,
					totalNotesScanned: pack.totalNotesScanned,
					hitCount: pack.hits.length,
					hitIds: pack.hits.map(hit => hit.noteId).sort(),
					topHit: pack.hits[0].noteId,
					startsWithHeader: pack.markdown.startsWith(BRAIN_CONTEXT_PACK_HEADER),
					contains: [
						'- **Query:** zero data retention',
						'- **Generated At:** 2026-01-01T00:00:00.000Z',
						'- **Notes Scanned:** 3',
						'- **Matches:** 3',
						'Strict Zero Data Retention',
						'### 1. Zero Data Retention Rules',
						'- **Note:** `zero-data-retention.md` | **Category:** security',
						'- **Outgoing Links:** [[project-architecture]], [[decision-log]]',
						'- **Backlinks:** [[decision-log]], [[project-architecture]]',
						'## Grounded Matches',
						'## Vault Index',
						'- **Decision Log** (`decision-log`, decision)',
						'- **Project Architecture** (`project-architecture`, architecture)',
						'- **Zero Data Retention Rules** (`zero-data-retention`, security)',
					].map(fragment => pack.markdown.includes(fragment)),
					overview: {
						hits: overview.hits.length,
						hasOverviewLabel: overview.markdown.includes('(Vault Overview)'),
						hasOverviewSection: overview.markdown.includes('## Vault Overview') && overview.markdown.includes('O Code is a local-first, Zero Data Retention desktop workspace built on a layered architecture.'),
						hasAllNotes: ['Decision Log', 'Project Architecture', 'Zero Data Retention Rules'].every(title => overview.markdown.includes(title)),
					},
					miss: {
						hits: miss.hits.length,
						hasNoMatchLine: miss.markdown.includes('No notes matched the query "nonexistent-quantum-token"'),
					},
					standalone: {
						query: standalone.query,
						hits: standalone.hits.length,
						topHit: standalone.hits[0]?.noteId,
						totalNotesScanned: standalone.totalNotesScanned,
					},
				},
				{
					query: 'zero data retention',
					generatedAt: FIXED_TIME,
					totalNotesScanned: 3,
					hitCount: 3,
					hitIds: ['decision-log', 'project-architecture', 'zero-data-retention'],
					topHit: 'zero-data-retention',
					startsWithHeader: true,
					contains: new Array(14).fill(true),
					overview: { hits: 0, hasOverviewLabel: true, hasOverviewSection: true, hasAllNotes: true },
					miss: { hits: 0, hasNoMatchLine: true },
					standalone: { query: 'retention', hits: 1, topHit: 'zero-data-retention', totalNotesScanned: 3 },
				}
			);
		});
	});

	suite('Workspace auto-indexing', () => {

		test('indexes package.json dependencies, dev dependencies, and scripts', () => {
			const content = JSON.stringify({
				name: 'o-code-sample',
				version: '1.2.3',
				description: 'Local-first sample workspace.',
				license: 'MIT',
				main: 'out/main.js',
				scripts: { test: 'mocha', build: 'gulp build' },
				dependencies: { marked: '^12.0.0' },
				devDependencies: { typescript: '^5.0.0' },
			});
			const note = indexWorkspaceFile('package.json', content, FIXED_TIME);
			const nested = indexWorkspaceFile('extensions/demo/package.json', JSON.stringify({ name: 'demo-ext', dependencies: {} }), FIXED_TIME);
			assert.ok(note);
			assert.ok(nested);
			assert.deepStrictEqual(
				{
					slug: note.slug,
					title: note.title,
					category: note.category,
					tags: note.tags,
					filePath: note.filePath,
					createdAt: note.createdAt,
					updatedAt: note.updatedAt,
					contains: [
						'# o-code-sample Package Manifest',
						'Source: `package.json`',
						'Local-first sample workspace.',
						'Version: `1.2.3` | License: `MIT` | Entry: `out/main.js`',
						'## Scripts',
						'- `build`: `gulp build`',
						'- `test`: `mocha`',
						'## Dependencies',
						'- `marked`: `^12.0.0`',
						'## Dev Dependencies',
						'- `typescript`: `^5.0.0`',
					].map(fragment => note.body.includes(fragment)),
					nested: { slug: nested.slug, title: nested.title, tags: nested.tags, noDeps: nested.body.includes('No scripts or dependencies declared.') },
					invalidJson: indexWorkspaceFile('package.json', '{not json', FIXED_TIME),
				},
				{
					slug: 'package-manifest',
					title: 'o-code-sample Package Manifest',
					category: 'architecture',
					tags: ['package', 'manifest', 'dependencies', 'runtime', 'dev'],
					filePath: 'package.json',
					createdAt: FIXED_TIME,
					updatedAt: FIXED_TIME,
					contains: new Array(11).fill(true),
					nested: {
						slug: 'extensions-demo-package-manifest',
						title: 'demo-ext Package Manifest',
						tags: ['package', 'manifest', 'dependencies'],
						noDeps: true,
					},
					invalidJson: undefined,
				}
			);
		});

		test('indexes README headings, summary, and highlights', () => {
			const content = [
				'# Sample Studio',
				'',
				'Local-first knowledge workspace for game and app teams.',
				'',
				'## Features',
				'',
				'- Offline vault storage',
				'- Fast local search',
				'- Context packs for agents',
				'',
				'## Setup',
				'',
				'Run `pnpm install` to begin.',
			].join('\n');
			const note = indexWorkspaceFile('README.md', content, FIXED_TIME);
			assert.ok(note);
			assert.deepStrictEqual(
				{
					slug: note.slug,
					title: note.title,
					category: note.category,
					tags: note.tags,
					filePath: note.filePath,
					contains: [
						'Source: `README.md`',
						'## Summary',
						'Local-first knowledge workspace for game and app teams.',
						'## Headings',
						'- Features',
						'- Setup',
						'## Highlights',
						'- Offline vault storage',
					].map(fragment => note.body.includes(fragment)),
				},
				{
					slug: 'readme-overview',
					title: 'Sample Studio',
					category: 'architecture',
					tags: ['readme', 'documentation', 'overview'],
					filePath: 'README.md',
					contains: new Array(8).fill(true),
				}
			);
		});

		test('indexes TypeScript exports and TODO markers', () => {
			const content = [
				'/**',
				' * Local search engine.',
				' */',
				'export interface SearchOptions { limit: number; }',
				'export class BrainIndex {',
				'\trun(): void { /* TODO: add stemming */ }',
				'}',
				'export async function searchNotes(query: string): Promise<string[]> { return [query]; }',
				'// FIXME: handle empty queries',
				'const internal = 1;',
			].join('\n');
			const note = indexWorkspaceFile('src/engine.ts', content, FIXED_TIME);
			assert.ok(note);
			assert.deepStrictEqual(
				{
					slug: note.slug,
					title: note.title,
					category: note.category,
					tags: note.tags,
					filePath: note.filePath,
					contains: [
						'Source: `src/engine.ts` | Language: TypeScript',
						'## Exports',
						'### Classes',
						'- `BrainIndex`',
						'### Functions',
						'- `searchNotes`',
						'### Interfaces',
						'- `SearchOptions`',
						'## TODO / FIXME',
						'- TODO: add stemming',
						'- FIXME: handle empty queries',
					].map(fragment => note.body.includes(fragment)),
					plainModule: indexWorkspaceFile('src/plain.ts', 'const internal = 1;\n', FIXED_TIME),
				},
				{
					slug: 'src-engine-module-map',
					title: 'engine.ts Module Map',
					category: 'architecture',
					tags: ['code', 'typescript', 'exports', 'todo'],
					filePath: 'src/engine.ts',
					contains: new Array(11).fill(true),
					plainModule: undefined,
				}
			);
		});

		test('indexes Python modules and GDScript game scripts', () => {
			const python = [
				'"""Utilities for local vault maintenance."""',
				'',
				'class VaultTool:',
				'    def run(self):',
				'        pass',
				'',
				'def cleanup_vault(path):',
				'    # TODO: prune stale drafts',
				'    return path',
			].join('\n');
			const gdscript = [
				'class_name PlayerController',
				'extends CharacterBody2D',
				'',
				'signal health_changed(value)',
				'',
				'@export var max_health: int = 100',
				'@onready var sprite = $Sprite',
				'',
				'func _ready() -> void:',
				'\tpass',
				'',
				'func take_damage(amount: int) -> void:',
				'\t# TODO: add invulnerability frames',
				'\tpass',
			].join('\n');
			const pythonNote = indexWorkspaceFile('scripts/tool.py', python, FIXED_TIME);
			const gdNote = indexWorkspaceFile('game/player.gd', gdscript, FIXED_TIME);
			assert.ok(pythonNote);
			assert.ok(gdNote);
			assert.deepStrictEqual(
				{
					python: {
						slug: pythonNote.slug,
						title: pythonNote.title,
						category: pythonNote.category,
						tags: pythonNote.tags,
						filePath: pythonNote.filePath,
						contains: [
							'Language: Python',
							'## Summary',
							'Utilities for local vault maintenance.',
							'### Classes',
							'- `VaultTool`',
							'### Functions',
							'- `cleanup_vault`',
							'- TODO: prune stale drafts',
						].map(fragment => pythonNote.body.includes(fragment)),
					},
					gdscript: {
						slug: gdNote.slug,
						title: gdNote.title,
						category: gdNote.category,
						tags: gdNote.tags,
						filePath: gdNote.filePath,
						contains: [
							'Language: GDScript',
							'Extends: `CharacterBody2D`',
							'### Classes',
							'- `PlayerController`',
							'### Functions',
							'- `take_damage` (amount: int)',
							'### Signals',
							'- `health_changed`',
							'### Vars',
							'- `max_health`',
							'- `sprite`',
							'- TODO: add invulnerability frames',
						].map(fragment => gdNote.body.includes(fragment)),
					},
				},
				{
					python: {
						slug: 'scripts-tool-module-map',
						title: 'tool.py Module Map',
						category: 'architecture',
						tags: ['code', 'python', 'exports', 'todo'],
						filePath: 'scripts/tool.py',
						contains: new Array(8).fill(true),
					},
					gdscript: {
						slug: 'game-player-module-map',
						title: 'player.gd Module Map',
						category: 'game',
						tags: ['code', 'gdscript', 'exports', 'godot', 'todo'],
						filePath: 'game/player.gd',
						contains: new Array(12).fill(true),
					},
				}
			);
		});

		test('indexes ADR and design documents plus TODO-only files', () => {
			const adr = [
				'# ADR-002: Local Vault Storage',
				'',
				'## Status',
				'',
				'Accepted',
				'',
				'## Context',
				'',
				'Agents need knowledge without remote storage.',
				'',
				'## Decision',
				'',
				'Use Markdown files in `.o-code/second-brain/`.',
				'',
				'## Consequences',
				'',
				'Zero data leaves the device.',
			].join('\n');
			const design = [
				'# Vault Design Overview',
				'',
				'Local knowledge base layout.',
				'',
				'## Storage',
				'',
				'Markdown files live in the workspace.',
			].join('\n');
			const adrNote = indexWorkspaceFile('docs/adr/0002-local-vault.md', adr, FIXED_TIME);
			const designNote = indexWorkspaceFile('docs/design/overview.md', design, FIXED_TIME);
			const todoNote = indexWorkspaceFile('scripts/deploy.sh', '#!/usr/bin/env bash\n# TODO: add rollback step\necho deploy\n', FIXED_TIME);
			const cssNote = indexWorkspaceFile('styles/main.css', 'body { color: red; }\n', FIXED_TIME);
			assert.ok(adrNote);
			assert.ok(designNote);
			assert.ok(todoNote);
			assert.deepStrictEqual(
				{
					adr: {
						slug: adrNote.slug,
						title: adrNote.title,
						category: adrNote.category,
						tags: adrNote.tags,
						filePath: adrNote.filePath,
						contains: [
							'Source: `docs/adr/0002-local-vault.md`',
							'## Status',
							'Accepted',
							'## Context',
							'Agents need knowledge without remote storage.',
							'## Decision',
							'Use Markdown files in `.o-code/second-brain/`.',
							'## Consequences',
							'Zero data leaves the device.',
						].map(fragment => adrNote.body.includes(fragment)),
					},
					design: {
						slug: designNote.slug,
						title: designNote.title,
						category: designNote.category,
						tags: designNote.tags,
						contains: [
							'## Summary',
							'Local knowledge base layout.',
							'## Sections',
							'- Storage',
						].map(fragment => designNote.body.includes(fragment)),
					},
					todo: {
						slug: todoNote.slug,
						title: todoNote.title,
						category: todoNote.category,
						tags: todoNote.tags,
						filePath: todoNote.filePath,
						contains: [
							'Source: `scripts/deploy.sh`',
							'## TODO / FIXME',
							'- TODO: add rollback step',
						].map(fragment => todoNote.body.includes(fragment)),
					},
					cssNote,
				},
				{
					adr: {
						slug: 'docs-adr-0002-local-vault',
						title: 'ADR-002: Local Vault Storage',
						category: 'decision',
						tags: ['docs', 'markdown', 'decision', 'adr'],
						filePath: 'docs/adr/0002-local-vault.md',
						contains: new Array(9).fill(true),
					},
					design: {
						slug: 'docs-design-overview',
						title: 'Vault Design Overview',
						category: 'architecture',
						tags: ['docs', 'markdown', 'architecture'],
						contains: new Array(4).fill(true),
					},
					todo: {
						slug: 'scripts-deploy-todo',
						title: 'deploy.sh Todo Markers',
						category: 'debug',
						tags: ['todo', 'debug', 'code'],
						filePath: 'scripts/deploy.sh',
						contains: new Array(3).fill(true),
					},
					cssNote: undefined,
				}
			);
		});

		test('skips dependency, build, output, and vault paths', () => {
			assert.deepStrictEqual(
				[
					'node_modules/pkg/index.js',
					'.git/HEAD',
					'.build/extensions/readme.md',
					'out-vscode-min/vs/foo.js',
					'out/main.js',
					'.o-code/second-brain/project-architecture.md',
					'src/out-runner.ts',
					'src/vs/foo.ts',
					'package.json',
					'docs/adr/0002-local-vault.md',
				].map(path => shouldSkipBrainIndexPath(path)),
				[true, true, true, true, true, true, false, false, false, false]
			);
			assert.deepStrictEqual(
				['package.json', 'src/index.ts', 'game/player.gd', 'scripts/tool.py', 'README.md', 'tsconfig.json', 'styles/main.css', 'node_modules/a/package.json'].map(path => isBrainIndexableWorkspaceFile(path)),
				[true, true, true, true, true, false, false, false]
			);
			assert.strictEqual(indexWorkspaceFile('node_modules/pkg/README.md', '# Ignored', FIXED_TIME), undefined);
		});
	});

	suite('Studio and sidebar HTML', () => {

		const EN_STRINGS = getBrainStrings('en');
		const TR_STRINGS = getBrainStrings('tr');

		function extractScripts(html: string): string[] {
			const scripts: string[] = [];
			const regex = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
			for (const match of html.matchAll(regex)) {
				scripts.push(match[1]);
			}
			return scripts;
		}

		test('detects locale and exposes Title Case bilingual strings', () => {
			assert.deepStrictEqual(
				{
					tr: [resolveBrainLocale('tr'), resolveBrainLocale('tr-TR'), resolveBrainLocale('TR_tr')],
					en: [resolveBrainLocale('en-US'), resolveBrainLocale(undefined), resolveBrainLocale('')],
					enLabels: [EN_STRINGS.studioTitle, EN_STRINGS.newNote, EN_STRINGS.copyContextPack, EN_STRINGS.indexWorkspace, EN_STRINGS.emptySelection, EN_STRINGS.openStudio],
					trLabels: [TR_STRINGS.studioTitle, TR_STRINGS.newNote, TR_STRINGS.copyContextPack, TR_STRINGS.emptySelection, TR_STRINGS.openStudio],
					categories: [getBrainCategoryLabel('architecture', 'en'), getBrainCategoryLabel('3d', 'en'), getBrainCategoryLabel('architecture', 'tr'), getBrainCategoryLabel('3d', 'tr'), getBrainCategoryLabel('motion', 'tr')],
					enKeyParity: Object.keys(EN_STRINGS).sort().join('|') === Object.keys(TR_STRINGS).sort().join('|'),
				},
				{
					tr: ['tr', 'tr', 'tr'],
					en: ['en', 'en', 'en'],
					enLabels: ['Second Brain Studio', 'New Note', 'Copy Context Pack', 'Index Workspace', 'Select a Note or Create a New One', 'Open Graph Studio'],
					trLabels: ['İkinci Beyin Stüdyosu', 'Yeni Not', 'Bağlam Paketini Kopyala', 'Bir Not Seçin veya Yeni Not Oluşturun', 'Grafik Stüdyosunu Aç'],
					categories: ['Architecture', '3D', 'Mimari', '3B', 'Hareket'],
					enKeyParity: true,
				}
			);
		});

		test('studio and sidebar HTML are self-contained, palette-strict, and script-valid', () => {
			const studioEn = buildBrainStudioHtml({ locale: 'en', workspaceName: 'O Code', nonce: 'testnonce' });
			const studioTr = buildBrainStudioHtml({ locale: 'tr', workspaceName: 'O Code', ephemeral: true, nonce: 'testnonce' });
			const sidebarEn = buildBrainSidebarHtml({ locale: 'en', nonce: 'testnonce' });
			const sidebarTr = buildBrainSidebarHtml({ locale: 'tr', nonce: 'testnonce' });
			const allHtml = studioEn + studioTr + sidebarEn + sidebarTr;
			const allowedHex = new Set(['#000000', '#0A0A0A', '#111111', '#1F1F1F', '#2A2A2A', '#FFFFFF', '#E5E5E5', '#FF0000']);
			const hexColors = [...new Set([...allHtml.replace(/&#\d+;/g, '').matchAll(/#[0-9a-fA-F]{6}\b/g)].map(match => match[0].toUpperCase()))].sort();
			const scriptErrors: string[] = [];
			for (const html of [studioEn, studioTr, sidebarEn, sidebarTr]) {
				for (const script of extractScripts(html)) {
					try {
						new Function(script);
					} catch (error) {
						scriptErrors.push(String(error));
					}
				}
			}
			assert.deepStrictEqual(
				{
					studioScripts: extractScripts(studioEn).length,
					sidebarScripts: extractScripts(sidebarEn).length,
					scriptErrors,
					hexColors,
					unexpectedColors: hexColors.filter(color => !allowedHex.has(color)),
					lowercaseBlueOrPurple: /blue|purple|violet|indigo|cyan|magenta/.test(allHtml.toLowerCase()),
					externalUrls: /https?:\/\//.test(allHtml),
					hasExternalTags: /<link\b|src=/i.test(allHtml),
					cspNonce: studioEn.includes('<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'nonce-testnonce\'; script-src \'nonce-testnonce\';'),
					uppercaseTransform: allHtml.includes('text-transform: uppercase'),
					studioFeatures: [
						'id="graph-canvas"',
						'stepPhysics()',
						'requestAnimationFrame(tick)',
						'addEventListener(\'pointerdown\'',
						'addEventListener(\'wheel\'',
						'id="note-list"',
						'id="editor-form"',
						'id="outgoing-links"',
						'id="incoming-links"',
						'id="related-links"',
						'Local-Only ZDR',
					].map(fragment => studioEn.includes(fragment)),
					studioTr: ['İkinci Beyin Stüdyosu', 'Yerel ZDR', 'Geçici Oturum'].map(fragment => studioTr.includes(fragment)),
					sidebarFeatures: ['id="sb-search"', 'id="sb-list"', 'Open Graph Studio', 'Copy Context Pack'].map(fragment => sidebarEn.includes(fragment)),
					sidebarTr: sidebarTr.includes('Grafik Stüdyosunu Aç'),
				},
				{
					studioScripts: 1,
					sidebarScripts: 1,
					scriptErrors: [],
					hexColors: [...allowedHex].sort(),
					unexpectedColors: [],
					lowercaseBlueOrPurple: false,
					externalUrls: false,
					hasExternalTags: false,
					cspNonce: true,
					uppercaseTransform: false,
					studioFeatures: new Array(11).fill(true),
					studioTr: new Array(3).fill(true),
					sidebarFeatures: new Array(4).fill(true),
					sidebarTr: true,
				}
			);
		});

		test('escapes embedded workspace names and validates webview requests', () => {
			const hostile = '</script><script>alert(1)</script>';
			const html = buildBrainStudioHtml({ workspaceName: hostile, nonce: 'n1' });
			assert.deepStrictEqual(
				{
					rawInjection: html.includes(hostile),
					scriptCount: extractScripts(html).length,
					requests: [
						parseBrainWebviewRequest({ type: 'ready' }),
						parseBrainWebviewRequest({ type: 'search', requestId: 3, query: 'zdr' }),
						parseBrainWebviewRequest({ type: 'saveNote', note: { title: 'T', body: 'B', category: 'bogus', tags: ['a', 5] } }),
						parseBrainWebviewRequest({ type: 'deleteNote', noteId: '' }),
						parseBrainWebviewRequest({ type: 'openStudio', noteId: 'x' }),
						parseBrainWebviewRequest({ type: 'copyContextPack' }),
						parseBrainWebviewRequest(null),
						parseBrainWebviewRequest({ type: 'unknown' }),
					],
				},
				{
					rawInjection: false,
					scriptCount: 1,
					requests: [
						{ type: 'ready' },
						{ type: 'search', requestId: 3, query: 'zdr' },
						{ type: 'saveNote', note: { title: 'T', category: 'note', tags: ['a'], body: 'B' } },
						undefined,
						{ type: 'openStudio', noteId: 'x' },
						{ type: 'copyContextPack' },
						undefined,
						undefined,
					],
				}
			);
		});
	});
});
