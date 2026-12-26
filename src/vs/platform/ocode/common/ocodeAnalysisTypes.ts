/*---------------------------------------------------------------------------------------------
 *  Copyright (c) O Code. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * O Code Analysis Modes - shared data contract.
 *
 * Pure, dependency-free types and helpers so both the common analyzers and the
 * workbench browser layer can share them without pulling in Node or DOM APIs.
 * All analysis runs 100% on-device with Strict Zero Data Retention (ZDR).
 */

export type OCodeAnalysisMode = 'debug' | 'tech-debt' | 'security' | 'architecture';
export type AnalysisSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type AnalysisGrade = 'A' | 'B' | 'C' | 'D' | 'F';

export const OCODE_ANALYSIS_MODES: readonly OCodeAnalysisMode[] = ['debug', 'tech-debt', 'security', 'architecture'];
export const OCODE_ANALYSIS_SEVERITIES: readonly AnalysisSeverity[] = ['critical', 'high', 'medium', 'low', 'info'];

export const OCODE_ANALYSIS_MARKER_OWNER = 'ocode-analysis';
export const OCODE_ANALYSIS_STUDIO_VIEW_TYPE = 'ocode.analysisStudio';
export const OCODE_ANALYSIS_SIDEBAR_VIEW_ID = 'ocode.analysisView';
export const OCODE_ANALYSIS_VIEW_CONTAINER_ID = 'workbench.view.ocodeAnalysis';
export const OCODE_SETTING_ANALYSIS_MAX_FILES = 'ocode.analysis.maxFiles';
export const OCODE_ANALYSIS_DEFAULT_MAX_FILES = 150;
export const OCODE_ANALYSIS_MIN_MAX_FILES = 10;
export const OCODE_ANALYSIS_MAX_MAX_FILES = 500;
export const OCODE_ANALYSIS_MAX_FILE_BYTES = 256 * 1024;

export interface IAnalysisFileInput {
	readonly relativePath: string;
	readonly uriString?: string;
	readonly content: string;
}

export interface IAnalysisFinding {
	readonly id: string;
	readonly mode: OCodeAnalysisMode;
	readonly ruleId: string;
	readonly title: string;
	readonly message: string;
	readonly severity: AnalysisSeverity;
	readonly filePath: string;
	readonly line: number;
	readonly column: number;
	readonly endLine?: number;
	readonly endColumn?: number;
	readonly snippet?: string;
	readonly remediation: string;
	readonly cwe?: string;
	readonly owasp?: string;
}

export interface IAnalysisSummary {
	readonly critical: number;
	readonly high: number;
	readonly medium: number;
	readonly low: number;
	readonly info: number;
}

export interface IAnalysisReport {
	readonly mode: OCodeAnalysisMode;
	readonly generatedAt: string;
	readonly filesScanned: number;
	readonly linesScanned: number;
	readonly score: number;
	readonly grade: AnalysisGrade;
	readonly summary: IAnalysisSummary;
	readonly findings: readonly IAnalysisFinding[];
	readonly metrics: Readonly<Record<string, number | string>>;
}

export function emptyAnalysisSummary(): IAnalysisSummary {
	return { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
}

export function isOCodeAnalysisMode(value: string): value is OCodeAnalysisMode {
	return value === 'debug' || value === 'tech-debt' || value === 'security' || value === 'architecture';
}

export function isAnalysisSeverity(value: string): value is AnalysisSeverity {
	return value === 'critical' || value === 'high' || value === 'medium' || value === 'low' || value === 'info';
}

/**
 * Returns the Title Case display name for an analysis mode in English or Turkish.
 */
export function getAnalysisModeTitle(mode: OCodeAnalysisMode, isTurkish: boolean): string {
	if (isTurkish) {
		switch (mode) {
			case 'debug':
				return 'Hata Ayıklama Çözümlemesi';
			case 'tech-debt':
				return 'Teknik Borç Çözümlemesi';
			case 'security':
				return 'Güvenlik Çözümlemesi';
			case 'architecture':
				return 'Mimari ve Performans Çözümlemesi';
		}
	}

	switch (mode) {
		case 'debug':
			return 'Debug Analysis';
		case 'tech-debt':
			return 'Technical Debt Analysis';
		case 'security':
			return 'Security Analysis';
		case 'architecture':
			return 'Architecture Analysis';
	}
}

/** Returns the bilingual localized string using the active O Code UI language. */
export function pickOCodeBilingual(isTurkish: boolean, english: string, turkish: string): string {
	return isTurkish ? turkish : english;
}
