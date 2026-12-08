import { dayKey, PracticeProfile } from './practiceStorage';
import { SKILLS } from './skillRegistry';
import { ALL_STRANDS, Strand } from './types';

/**
 * Student reports and the teacher's class view.
 *
 * There is no server: a student copies a short report code (or shares it by any
 * means the class already uses) and the teacher pastes the codes into the teacher
 * view on their own device, which keeps the latest report per student.
 */

const CODE_PREFIX = 'MMR1.';
const TEACHER_KEY = 'mathmon_teacher_v1';
const REPORT_DAYS = 28;

export interface SkillSummary {
    level: number;
    attempts: number;
    correct: number;
    avgSec: number;
    lastAt: number;
}

export interface StudentReport {
    v: 1;
    studentId: string;
    name: string;
    generatedAt: number;
    skills: Record<string, SkillSummary>;
    chapters: Record<string, { attempts: number; correct: number; lastAt: number }>;
    /** Last 28 days, YYYY-MM-DD -> [attempts, correct]. */
    daily: Record<string, [number, number]>;
}

export const buildReport = (profile: PracticeProfile, now: number = Date.now()): StudentReport => {
    const skills: Record<string, SkillSummary> = {};
    for (const [id, p] of Object.entries(profile.learner.skills)) {
        if (p.attempts === 0) continue;
        skills[id] = {
            level: p.level,
            attempts: p.attempts,
            correct: p.correct,
            avgSec: Math.round(p.totalMs / p.attempts / 100) / 10,
            lastAt: p.lastAt,
        };
    }

    const chapters: StudentReport['chapters'] = {};
    for (const [topic, t] of Object.entries(profile.chapters)) {
        chapters[topic] = { attempts: t.attempts, correct: t.correct, lastAt: t.lastAt };
    }

    const daily: StudentReport['daily'] = {};
    for (let i = 0; i < REPORT_DAYS; i++) {
        const key = dayKey(now - i * 86400000);
        if (profile.daily[key]) daily[key] = profile.daily[key];
    }

    return { v: 1, studentId: profile.studentId, name: profile.name || 'Unnamed', generatedAt: now, skills, chapters, daily };
};

// ---------- Report codes ----------

const toBase64 = (text: string): string => {
    const bytes = new TextEncoder().encode(text);
    let binary = '';
    bytes.forEach(b => (binary += String.fromCharCode(b)));
    return btoa(binary);
};

const fromBase64 = (b64: string): string => {
    const binary = atob(b64);
    const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
    return new TextDecoder().decode(bytes);
};

export const encodeReport = (report: StudentReport): string => CODE_PREFIX + toBase64(JSON.stringify(report));

const isReport = (value: unknown): value is StudentReport => {
    if (!value || typeof value !== 'object') return false;
    const r = value as Record<string, unknown>;
    return (
        r.v === 1 &&
        typeof r.studentId === 'string' &&
        typeof r.name === 'string' &&
        typeof r.generatedAt === 'number' &&
        typeof r.skills === 'object' &&
        r.skills !== null &&
        typeof r.daily === 'object' &&
        r.daily !== null
    );
};

export const decodeReport = (code: string): StudentReport | null => {
    const trimmed = code.trim();
    if (!trimmed.startsWith(CODE_PREFIX)) return null;
    try {
        const parsed: unknown = JSON.parse(fromBase64(trimmed.slice(CODE_PREFIX.length)));
        if (!isReport(parsed)) return null;
        return { ...parsed, chapters: parsed.chapters ?? {} };
    } catch {
        return null;
    }
};

/** Finds every report code in a block of pasted text (one or many, any separators). */
export const decodeMany = (text: string): { reports: StudentReport[]; failed: number } => {
    const tokens = text.split(/\s+/).filter(t => t.startsWith(CODE_PREFIX));
    const reports: StudentReport[] = [];
    let failed = 0;
    for (const token of tokens) {
        const report = decodeReport(token);
        if (report) reports.push(report);
        else failed++;
    }
    return { reports, failed };
};

// ---------- Teacher's stored class ----------

export const TeacherStore = {
    load: (): StudentReport[] => {
        try {
            const raw = localStorage.getItem(TEACHER_KEY);
            if (!raw) return [];
            const parsed: unknown = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.filter(isReport) : [];
        } catch {
            return [];
        }
    },

    /** Adds reports, keeping only the newest one per student. Returns the updated class. */
    merge: (incoming: StudentReport[]): StudentReport[] => {
        const byId = new Map<string, StudentReport>();
        for (const r of [...TeacherStore.load(), ...incoming]) {
            const existing = byId.get(r.studentId);
            if (!existing || r.generatedAt >= existing.generatedAt) byId.set(r.studentId, r);
        }
        const all = Array.from(byId.values());
        localStorage.setItem(TEACHER_KEY, JSON.stringify(all));
        return all;
    },

    remove: (studentId: string): StudentReport[] => {
        const all = TeacherStore.load().filter(r => r.studentId !== studentId);
        localStorage.setItem(TEACHER_KEY, JSON.stringify(all));
        return all;
    },
};

// ---------- Analysis ----------

export const percent = (correct: number, attempts: number): number =>
    attempts === 0 ? 0 : Math.round((correct / attempts) * 100);

export interface StudentOverview {
    report: StudentReport;
    attempts: number;
    accuracy: number;
    last7: number;
    lastActive: number;
    /** Average level across the skills the student has tried in each strand, or null. */
    strandLevel: Record<Strand, number | null>;
    /** Skills with enough evidence that are still at level 1-2 or under 60% correct. */
    needsSupport: string[];
}

/** Minimum answers on a skill before it is flagged; one full block. */
const MIN_EVIDENCE = 5;

export const summariseStudent = (report: StudentReport, now: number = Date.now()): StudentOverview => {
    let attempts = 0;
    let correct = 0;
    let lastActive = 0;
    for (const s of Object.values(report.skills)) {
        attempts += s.attempts;
        correct += s.correct;
        lastActive = Math.max(lastActive, s.lastAt);
    }
    for (const c of Object.values(report.chapters)) {
        attempts += c.attempts;
        correct += c.correct;
        lastActive = Math.max(lastActive, c.lastAt);
    }

    let last7 = 0;
    for (let i = 0; i < 7; i++) last7 += report.daily[dayKey(now - i * 86400000)]?.[0] ?? 0;

    const strandLevel = {} as Record<Strand, number | null>;
    for (const strand of ALL_STRANDS) {
        const tried = SKILLS.filter(s => s.strand === strand && report.skills[s.id]);
        strandLevel[strand] =
            tried.length === 0
                ? null
                : Math.round((tried.reduce((sum, s) => sum + report.skills[s.id].level, 0) / tried.length) * 10) / 10;
    }

    const needsSupport = SKILLS.filter(s => {
        const r = report.skills[s.id];
        return !!r && r.attempts >= MIN_EVIDENCE && (r.level <= 2 || percent(r.correct, r.attempts) < 60);
    }).map(s => s.id);

    return { report, attempts, accuracy: percent(correct, attempts), last7, lastActive, strandLevel, needsSupport };
};

export interface SkillClassSummary {
    skillId: string;
    students: number;
    avgLevel: number | null;
    accuracy: number | null;
    /** Names of students flagged on this skill. */
    needsSupport: string[];
}

export const summariseClass = (reports: StudentReport[]): SkillClassSummary[] =>
    SKILLS.map(skill => {
        const rows = reports
            .map(r => ({ name: r.name, s: r.skills[skill.id] }))
            .filter((x): x is { name: string; s: SkillSummary } => !!x.s);
        const attempts = rows.reduce((n, x) => n + x.s.attempts, 0);
        const correct = rows.reduce((n, x) => n + x.s.correct, 0);
        return {
            skillId: skill.id,
            students: rows.length,
            avgLevel: rows.length === 0 ? null : Math.round((rows.reduce((n, x) => n + x.s.level, 0) / rows.length) * 10) / 10,
            accuracy: attempts === 0 ? null : percent(correct, attempts),
            needsSupport: rows
                .filter(x => x.s.attempts >= MIN_EVIDENCE && (x.s.level <= 2 || percent(x.s.correct, x.s.attempts) < 60))
                .map(x => x.name),
        };
    });

const csvCell = (value: string | number | null): string => {
    const text = value === null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** One row per student: totals, then level and accuracy for every skill. */
export const classToCsv = (reports: StudentReport[], now: number = Date.now()): string => {
    const header = ['Name', 'Report date', 'Last active', 'Questions (7 days)', 'Questions (total)', 'Accuracy %'];
    for (const s of SKILLS) header.push(`${s.name} level`, `${s.name} %`);

    const date = (ts: number) => (ts ? dayKey(ts) : '');
    const rows = reports.map(r => {
        const o = summariseStudent(r, now);
        const row: (string | number | null)[] = [r.name, date(r.generatedAt), date(o.lastActive), o.last7, o.attempts, o.accuracy];
        for (const s of SKILLS) {
            const sk = r.skills[s.id];
            row.push(sk ? sk.level : null, sk ? percent(sk.correct, sk.attempts) : null);
        }
        return row;
    });

    return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\n');
};
