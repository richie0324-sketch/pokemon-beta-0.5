import { applyAttempt, chooseNext, LearnerState, LevelChange, newLearner } from './adaptive';
import { getSkillsForStrands } from './skillRegistry';
import { ALL_STRANDS, SkillLevel, Strand } from './types';

/**
 * Local record of practice. Lives in its own localStorage key, separate from the
 * game's save slots, and is written after every answer (the game save is manual).
 * One profile per trainer ID, so each save slot keeps its own record.
 */

const STORAGE_KEY = 'mathmon_practice_v1';
const MAX_ATTEMPTS = 2000;
const MAX_DAYS = 90;

export type PracticeMode = 'basics' | 'chapter';

export interface PracticeSettings {
    /** 'basics' = adaptive basic skills; 'chapter' = the region's original chapter questions. */
    mode: PracticeMode;
    strands: Strand[];
}

/** One answered question. Short keys keep the stored log small. */
export interface AttemptRecord {
    t: number; // timestamp (ms)
    s: string; // skill id, or "chapter:<topic>"
    l: number; // level 1-5 (chapter questions: 1-4 for Easy..Challenge)
    c: 0 | 1; // correct
    ms: number; // response time
}

export interface TopicTotals {
    attempts: number;
    correct: number;
    totalMs: number;
    lastAt: number;
}

export interface PracticeProfile {
    studentId: string;
    name: string;
    learner: LearnerState;
    /** Totals for the original chapter questions, keyed by topic. Not adaptive. */
    chapters: Record<string, TopicTotals>;
    /** Per-day [attempts, correct], keyed YYYY-MM-DD in local time. */
    daily: Record<string, [number, number]>;
    attempts: AttemptRecord[];
}

interface PracticeData {
    settings: PracticeSettings;
    profiles: Record<string, PracticeProfile>;
}

const DEFAULT_SETTINGS: PracticeSettings = { mode: 'basics', strands: [...ALL_STRANDS] };

const newId = (): string =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export const dayKey = (ts: number): string => {
    const d = new Date(ts);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
};

const load = (): PracticeData => {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<PracticeData>;
            const strands = (parsed.settings?.strands ?? []).filter(s => ALL_STRANDS.includes(s));
            return {
                settings: {
                    mode: parsed.settings?.mode === 'chapter' ? 'chapter' : 'basics',
                    strands: strands.length > 0 ? strands : [...ALL_STRANDS],
                },
                profiles: parsed.profiles ?? {},
            };
        }
    } catch (e) {
        console.error('Practice record could not be read; starting a new one.', e);
    }
    return { settings: { ...DEFAULT_SETTINGS }, profiles: {} };
};

const save = (data: PracticeData): void => {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
        console.error('Practice record could not be saved.', e);
    }
};

const ensureProfile = (data: PracticeData, profileKey: string, name: string): PracticeProfile => {
    let profile = data.profiles[profileKey];
    if (!profile) {
        profile = { studentId: newId(), name, learner: newLearner(), chapters: {}, daily: {}, attempts: [] };
        data.profiles[profileKey] = profile;
    }
    if (name) profile.name = name;
    return profile;
};

const logAttempt = (profile: PracticeProfile, record: AttemptRecord): void => {
    profile.attempts.push(record);
    if (profile.attempts.length > MAX_ATTEMPTS) {
        profile.attempts = profile.attempts.slice(profile.attempts.length - MAX_ATTEMPTS);
    }
    const key = dayKey(record.t);
    const [n, c] = profile.daily[key] ?? [0, 0];
    profile.daily[key] = [n + 1, c + record.c];

    const days = Object.keys(profile.daily).sort();
    for (const old of days.slice(0, Math.max(0, days.length - MAX_DAYS))) delete profile.daily[old];
};

export const PracticeStorage = {
    getSettings: (): PracticeSettings => load().settings,

    setSettings: (settings: PracticeSettings): void => {
        const data = load();
        data.settings = {
            mode: settings.mode,
            strands: settings.strands.length > 0 ? settings.strands : [...ALL_STRANDS],
        };
        save(data);
    },

    getProfile: (profileKey: string): PracticeProfile | null => load().profiles[profileKey] ?? null,

    listProfiles: (): { key: string; profile: PracticeProfile }[] =>
        Object.entries(load().profiles).map(([key, profile]) => ({ key, profile })),

    /** The skill and level for the next basic-skills question. Does not change anything. */
    nextBasicsItem: (profileKey: string): { skillId: string; level: SkillLevel } => {
        const data = load();
        const learner = data.profiles[profileKey]?.learner ?? newLearner();
        const enabled = getSkillsForStrands(data.settings.strands).map(s => s.id);
        return chooseNext(learner, enabled);
    },

    recordBasicsAttempt: (
        profileKey: string,
        name: string,
        skillId: string,
        level: SkillLevel,
        isCorrect: boolean,
        ms: number
    ): { change: LevelChange | null; level: SkillLevel } => {
        const data = load();
        const profile = ensureProfile(data, profileKey, name);
        const now = Date.now();
        const result = applyAttempt(profile.learner, skillId, isCorrect, ms, now);
        profile.learner = result.state;
        logAttempt(profile, { t: now, s: skillId, l: level, c: isCorrect ? 1 : 0, ms });
        save(data);
        return { change: result.change, level: result.level };
    },

    recordChapterAttempt: (
        profileKey: string,
        name: string,
        topic: string,
        difficultyIndex: number,
        isCorrect: boolean,
        ms: number
    ): void => {
        const data = load();
        const profile = ensureProfile(data, profileKey, name);
        const now = Date.now();
        const prev = profile.chapters[topic] ?? { attempts: 0, correct: 0, totalMs: 0, lastAt: 0 };
        profile.chapters[topic] = {
            attempts: prev.attempts + 1,
            correct: prev.correct + (isCorrect ? 1 : 0),
            totalMs: prev.totalMs + ms,
            lastAt: now,
        };
        logAttempt(profile, { t: now, s: `chapter:${topic}`, l: difficultyIndex, c: isCorrect ? 1 : 0, ms });
        save(data);
    },
};
