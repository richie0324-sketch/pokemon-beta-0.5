import { MAX_LEVEL, MIN_LEVEL, SkillLevel } from './types';

/**
 * Staged adaptive routing, in the style of NAPLAN's tailored testing.
 *
 * Questions on one skill arrive in short blocks ("testlets"). The result of each
 * block decides the next one: do well and the next block for that skill is harder,
 * struggle and it is easier, otherwise it stays where it is. The level a student
 * settles at is the evidence a teacher sees.
 */

export const TESTLET_SIZE = 5;
export const START_LEVEL: SkillLevel = 2;
/** Correct answers in a block needed to move up, and at or below which to move down. */
export const MOVE_UP_AT = 4;
export const MOVE_DOWN_AT = 2;

export interface SkillProgress {
    level: SkillLevel;
    /** Questions answered in the block in progress. */
    testletCount: number;
    testletCorrect: number;
    testletsDone: number;
    attempts: number;
    correct: number;
    totalMs: number;
    lastAt: number;
}

export interface LearnerState {
    skills: Record<string, SkillProgress>;
    /** Skill whose block is in progress, if any. */
    currentSkillId: string | null;
    /** Skill of the block just finished, so the next block is a different one. */
    lastSkillId: string | null;
}

export type LevelChange = 'up' | 'down' | 'same';

export const newLearner = (): LearnerState => ({ skills: {}, currentSkillId: null, lastSkillId: null });

export const newSkillProgress = (): SkillProgress => ({
    level: START_LEVEL,
    testletCount: 0,
    testletCorrect: 0,
    testletsDone: 0,
    attempts: 0,
    correct: 0,
    totalMs: 0,
    lastAt: 0,
});

const clampLevel = (n: number): SkillLevel => Math.max(MIN_LEVEL, Math.min(MAX_LEVEL, n)) as SkillLevel;

/** Where a finished block sends the student next. */
export const routeAfterTestlet = (level: SkillLevel, correct: number, isFirstTestlet: boolean): SkillLevel => {
    if (correct >= MOVE_UP_AT) {
        // A perfect first block is a placement signal: skip a level.
        const jump = isFirstTestlet && correct === TESTLET_SIZE ? 2 : 1;
        return clampLevel(level + jump);
    }
    if (correct <= MOVE_DOWN_AT) return clampLevel(level - 1);
    return level;
};

/**
 * Picks the skill and level for the next question. Does not change the state:
 * a question that is shown but never answered (a timeout, a fled battle) costs nothing.
 */
export const chooseNext = (
    state: LearnerState,
    enabledSkillIds: string[],
    rand: () => number = Math.random
): { skillId: string; level: SkillLevel } => {
    if (enabledSkillIds.length === 0) throw new Error('chooseNext needs at least one enabled skill');

    const current = state.currentSkillId;
    if (current && enabledSkillIds.includes(current)) {
        return { skillId: current, level: state.skills[current]?.level ?? START_LEVEL };
    }

    // Start a new block. Skills at lower levels and skills not yet seen come up more often.
    const pool =
        enabledSkillIds.length > 1 ? enabledSkillIds.filter(id => id !== state.lastSkillId) : enabledSkillIds;
    const weights = pool.map(id => {
        const p = state.skills[id];
        if (!p || p.attempts === 0) return 6;
        return MAX_LEVEL + 1 - p.level;
    });
    const total = weights.reduce((a, b) => a + b, 0);
    let r = rand() * total;
    let chosen = pool[pool.length - 1];
    for (let i = 0; i < pool.length; i++) {
        r -= weights[i];
        if (r < 0) {
            chosen = pool[i];
            break;
        }
    }
    return { skillId: chosen, level: state.skills[chosen]?.level ?? START_LEVEL };
};

/** Records an answer and, when a block finishes, routes the skill to its next level. */
export const applyAttempt = (
    state: LearnerState,
    skillId: string,
    isCorrect: boolean,
    ms: number,
    now: number
): { state: LearnerState; change: LevelChange | null; level: SkillLevel } => {
    const prev = state.skills[skillId] ?? newSkillProgress();
    const next: SkillProgress = {
        ...prev,
        testletCount: prev.testletCount + 1,
        testletCorrect: prev.testletCorrect + (isCorrect ? 1 : 0),
        attempts: prev.attempts + 1,
        correct: prev.correct + (isCorrect ? 1 : 0),
        totalMs: prev.totalMs + ms,
        lastAt: now,
    };

    let change: LevelChange | null = null;
    let currentSkillId: string | null = skillId;
    let lastSkillId = state.lastSkillId;

    if (next.testletCount >= TESTLET_SIZE) {
        const routed = routeAfterTestlet(prev.level, next.testletCorrect, prev.testletsDone === 0);
        change = routed > prev.level ? 'up' : routed < prev.level ? 'down' : 'same';
        next.level = routed;
        next.testletCount = 0;
        next.testletCorrect = 0;
        next.testletsDone = prev.testletsDone + 1;
        currentSkillId = null;
        lastSkillId = skillId;
    }

    return {
        state: { skills: { ...state.skills, [skillId]: next }, currentSkillId, lastSkillId },
        change,
        level: next.level,
    };
};
