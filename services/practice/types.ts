// Basic-skills practice: shared types.

export type Strand = 'times_tables' | 'decimals' | 'fractions';

export type SkillLevel = 1 | 2 | 3 | 4 | 5;

export const MIN_LEVEL = 1;
export const MAX_LEVEL = 5;

/** What a generator returns before options are shuffled. */
export interface RawItem {
    question: string;
    correct: string;
    /** Candidate wrong answers, best (most diagnostic) first. Duplicates are filtered out. */
    distractors: string[];
    explanation: string;
}

export interface SkillDefinition {
    id: string;
    strand: Strand;
    name: string;
    /** Short description of each level, index 0 = level 1. Shown to teachers. */
    levels: [string, string, string, string, string];
    generate: (level: SkillLevel) => RawItem;
}

export const STRAND_NAMES: Record<Strand, string> = {
    times_tables: 'Times Tables',
    decimals: 'Decimals',
    fractions: 'Fractions',
};

export const ALL_STRANDS: Strand[] = ['times_tables', 'decimals', 'fractions'];
