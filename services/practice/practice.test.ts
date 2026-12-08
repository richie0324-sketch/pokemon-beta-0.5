import { describe, expect, it } from 'vitest';
import { generateSkillQuestion, SKILLS } from './skillRegistry';
import { SkillLevel } from './types';
import { fmtDec, fmtFrac, fmtMixed } from './helpers';
import { applyAttempt, chooseNext, newLearner, routeAfterTestlet, START_LEVEL, TESTLET_SIZE } from './adaptive';
import { buildReport, classToCsv, decodeMany, decodeReport, encodeReport, summariseClass, summariseStudent } from './report';
import { PracticeProfile } from './practiceStorage';

const LEVELS: SkillLevel[] = [1, 2, 3, 4, 5];
const RUNS = 400;

// ---- Independent answer checking: evaluate the question text and compare with the keyed answer ----

/** Parses "3", "0.25", "3/4", "2 3/4" or "37.5%" into a number. */
const toNumber = (text: string): number => {
    const t = text.trim();
    if (t.endsWith('%')) return Number(t.slice(0, -1)) / 100;
    const mixed = t.match(/^(\d+) (\d+)\/(\d+)$/);
    if (mixed) return Number(mixed[1]) + Number(mixed[2]) / Number(mixed[3]);
    const frac = t.match(/^(\d+)\/(\d+)$/);
    if (frac) return Number(frac[1]) / Number(frac[2]);
    return Number(t);
};

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const NUM = '(\\d+ \\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)';

/** Returns the expected numeric answer for question forms that can be evaluated, else null. */
const solve = (question: string, options: string[]): number | null => {
    let m = question.match(new RegExp(`^${NUM} ([×÷+\\-]) ${NUM} = \\?$`));
    if (m) {
        const [a, b] = [toNumber(m[1]), toNumber(m[3])];
        return m[2] === '×' ? a * b : m[2] === '÷' ? a / b : m[2] === '+' ? a + b : a - b;
    }
    m = question.match(new RegExp(`^\\? ([×÷]) ${NUM} = ${NUM}$`));
    if (m) return m[1] === '×' ? toNumber(m[3]) / toNumber(m[2]) : toNumber(m[3]) * toNumber(m[2]);
    m = question.match(new RegExp(`^${NUM} ([×÷]) \\? = ${NUM}$`));
    if (m) return m[2] === '×' ? toNumber(m[3]) / toNumber(m[1]) : toNumber(m[1]) / toNumber(m[3]);
    m = question.match(/^Which (?:number|fraction) is the (largest|smallest)\?$/);
    if (m) {
        const values = options.map(toNumber);
        return m[1] === 'largest' ? Math.max(...values) : Math.min(...values);
    }
    m = question.match(new RegExp(`^Which fraction is equivalent to ${NUM}\\?$`));
    if (m) return toNumber(m[1]);
    m = question.match(new RegExp(`^What is ${NUM} of (\\d+)\\?$`));
    if (m) return toNumber(m[1]) * Number(m[2]);
    m = question.match(new RegExp(`^${NUM} of a number is (\\d+)\\. What is the number\\?$`));
    if (m) return Number(m[2]) / toNumber(m[1]);
    m = question.match(/^(\d+)\/(\d+) = \?\/(\d+)\. What is the missing number\?$/);
    if (m) return (Number(m[1]) * Number(m[3])) / Number(m[2]);
    m = question.match(new RegExp(`^(?:Simplify|Write) ${NUM}%? (?:fully|as an? .+)\\.$`));
    if (m) return question.includes(`${m[1]}%`) ? toNumber(m[1]) / 100 : toNumber(m[1]);
    m = question.match(/^Round (\d+(?:\.\d+)?) to (the nearest whole number|(\d) decimal places?)\.$/);
    if (m) {
        const places = m[3] ? Number(m[3]) : 0;
        const digits = m[1].replace('.', '');
        const scale = (m[1].split('.')[1] ?? '').length;
        const unit = 10 ** (scale - places);
        return Math.floor((Number(digits) + unit / 2) / unit) / 10 ** places;
    }
    return null;
};

describe('question generators', () => {
    for (const skill of SKILLS) {
        for (const level of LEVELS) {
            it(`${skill.id} level ${level} gives valid, correctly keyed questions`, () => {
                let solved = 0;
                for (let i = 0; i < RUNS; i++) {
                    const q = generateSkillQuestion(skill.id, level);
                    const where = `${q.question} -> ${JSON.stringify(q.options)}`;

                    expect(q.options, where).toHaveLength(4);
                    expect(new Set(q.options).size, where).toBe(4);
                    expect(q.correctIndex, where).toBeGreaterThanOrEqual(0);
                    expect(q.correctIndex, where).toBeLessThan(4);
                    for (const text of [q.question, q.explanation, ...q.options]) {
                        expect(text, where).not.toMatch(/NaN|undefined|Infinity|null/);
                        expect(text.trim().length, where).toBeGreaterThan(0);
                    }

                    const keyed = q.options[q.correctIndex];
                    const expected = solve(q.question, q.options);
                    if (expected !== null) {
                        solved++;
                        expect(close(toNumber(keyed), expected), `${where} keyed ${keyed}, expected ${expected}`).toBe(true);
                        // Only "simplify" allows an option equal in value to the answer (the unsimplified form).
                        if (!q.question.startsWith('Simplify')) {
                            const sameValue = q.options.filter(o => close(toNumber(o), expected)).length;
                            expect(sameValue, `${where} has more than one correct option`).toBe(1);
                        }
                    }
                }
                // Every skill except "lies between" has a checkable form; make sure the checker is not silently skipping.
                if (!(skill.id === 'dec_compare' && level === 5)) expect(solved).toBe(RUNS);
            });
        }
    }

    it('keys "lies between" questions to the only option inside the range', () => {
        for (let i = 0; i < RUNS; i++) {
            const q = generateSkillQuestion('dec_compare', 5);
            const m = q.question.match(/between (\S+) and (\S+)\?$/)!;
            const inside = q.options.filter(o => Number(o) > Number(m[1]) && Number(o) < Number(m[2]));
            expect(inside, q.question + JSON.stringify(q.options)).toEqual([q.options[q.correctIndex]]);
        }
    });

    it('writes simplified answers in lowest terms', () => {
        for (let i = 0; i < RUNS; i++) {
            const q = generateSkillQuestion('fr_equiv', i % 2 === 0 ? 3 : 4);
            const [n, d] = q.options[q.correctIndex].split('/').map(Number);
            const g = (a: number, b: number): number => (b === 0 ? a : g(b, a % b));
            expect(g(n, d), q.question).toBe(1);
        }
    });
});

describe('formatting helpers', () => {
    it('formats scaled decimals exactly', () => {
        expect(fmtDec(125, 2)).toBe('1.25');
        expect(fmtDec(50, 2)).toBe('0.5');
        expect(fmtDec(300, 2)).toBe('3');
        expect(fmtDec(40, 1, 1)).toBe('4.0');
        expect(fmtDec(5, 3)).toBe('0.005');
        expect(fmtDec(3, 0)).toBe('3');
    });
    it('formats fractions and mixed numbers', () => {
        expect(fmtFrac(6, 8)).toBe('3/4');
        expect(fmtFrac(8, 4)).toBe('2');
        expect(fmtMixed(11, 4)).toBe('2 3/4');
        expect(fmtMixed(3, 4)).toBe('3/4');
        expect(fmtMixed(12, 8)).toBe('1 1/2');
    });
});

describe('adaptive routing', () => {
    it('routes on block results', () => {
        expect(routeAfterTestlet(2, 5, false)).toBe(3);
        expect(routeAfterTestlet(2, 4, false)).toBe(3);
        expect(routeAfterTestlet(2, 3, false)).toBe(2);
        expect(routeAfterTestlet(2, 2, false)).toBe(1);
        expect(routeAfterTestlet(1, 0, false)).toBe(1);
        expect(routeAfterTestlet(5, 5, false)).toBe(5);
        expect(routeAfterTestlet(2, 5, true)).toBe(4); // perfect first block skips a level
        expect(routeAfterTestlet(2, 4, true)).toBe(3);
    });

    const answer = (state: ReturnType<typeof newLearner>, skillId: string, results: boolean[]) => {
        let s = state;
        let last: ReturnType<typeof applyAttempt> | null = null;
        for (const r of results) {
            last = applyAttempt(s, skillId, r, 3000, 1000);
            s = last.state;
        }
        return { state: s, last: last! };
    };

    it('keeps one skill for a whole block, then changes level and moves on', () => {
        const skills = ['a', 'b', 'c'];
        let state = newLearner();
        const first = chooseNext(state, skills, () => 0);
        expect(first.level).toBe(START_LEVEL);

        const mid = answer(state, first.skillId, [true, true, true]);
        expect(mid.last.change).toBeNull();
        expect(chooseNext(mid.state, skills).skillId).toBe(first.skillId);

        const done = answer(mid.state, first.skillId, [true, false]);
        expect(done.last.change).toBe('up');
        expect(done.state.skills[first.skillId].level).toBe(3);
        expect(done.state.skills[first.skillId].testletCount).toBe(0);
        state = done.state;
        for (let i = 0; i < 50; i++) expect(chooseNext(state, skills).skillId).not.toBe(first.skillId);
    });

    it('moves down after a weak block and never leaves levels 1 to 5', () => {
        let state = newLearner();
        for (let block = 0; block < 6; block++) state = answer(state, 'a', Array(TESTLET_SIZE).fill(false)).state;
        expect(state.skills.a.level).toBe(1);
        for (let block = 0; block < 10; block++) state = answer(state, 'a', Array(TESTLET_SIZE).fill(true)).state;
        expect(state.skills.a.level).toBe(5);
        expect(state.skills.a.attempts).toBe(16 * TESTLET_SIZE);
    });

    it('still works when only one skill is enabled', () => {
        const state = answer(newLearner(), 'a', Array(TESTLET_SIZE).fill(true)).state;
        expect(chooseNext(state, ['a']).skillId).toBe('a');
    });

    it('favours weaker skills when starting a block', () => {
        let state = newLearner();
        for (let block = 0; block < 4; block++) state = answer(state, 'strong', Array(TESTLET_SIZE).fill(true)).state;
        state = answer(state, 'weak', Array(TESTLET_SIZE).fill(false)).state;
        state = { ...state, lastSkillId: null };
        let weak = 0;
        for (let i = 0; i < 2000; i++) if (chooseNext(state, ['strong', 'weak']).skillId === 'weak') weak++;
        expect(weak).toBeGreaterThan(1400); // weights 5 : 1
    });
});

describe('reports', () => {
    const profile = (name: string, id: string): PracticeProfile => {
        let learner = newLearner();
        for (let i = 0; i < 10; i++) learner = applyAttempt(learner, 'tt_mult', i < 9, 2000, 5000).state;
        for (let i = 0; i < 5; i++) learner = applyAttempt(learner, 'fr_addsub', i < 1, 9000, 6000).state;
        return {
            studentId: id,
            name,
            learner,
            chapters: { linear: { attempts: 4, correct: 2, totalMs: 40000, lastAt: 7000 } },
            daily: {},
            attempts: [],
        };
    };

    it('survives a round trip through a report code, including non-ASCII names', () => {
        const report = buildReport(profile('Zoë 李', 's1'), 10000);
        const code = encodeReport(report);
        expect(code.startsWith('MMR1.')).toBe(true);
        expect(decodeReport(code)).toEqual(report);
        expect(decodeReport('MMR1.not-base64!')).toBeNull();
        expect(decodeReport('hello')).toBeNull();
        expect(decodeReport('MMR1.' + btoa('{"v":2}'))).toBeNull();
    });

    it('reads many pasted codes and counts unreadable ones', () => {
        const a = encodeReport(buildReport(profile('Ann', 's1'), 10000));
        const b = encodeReport(buildReport(profile('Ben', 's2'), 10000));
        const result = decodeMany(`Here you go:\n${a}\n\n${b} MMR1.broken`);
        expect(result.reports.map(r => r.name)).toEqual(['Ann', 'Ben']);
        expect(result.failed).toBe(1);
    });

    it('summarises a student and flags weak skills', () => {
        const overview = summariseStudent(buildReport(profile('Ann', 's1'), 10000), 10000);
        expect(overview.attempts).toBe(19);
        expect(overview.accuracy).toBe(Math.round((12 / 19) * 100));
        expect(overview.needsSupport).toEqual(['fr_addsub']);
        expect(overview.strandLevel.times_tables).toBe(5); // 5/5 first block: 2 -> 4, then 4/5: 4 -> 5
        expect(overview.strandLevel.decimals).toBeNull();
    });

    it('summarises a class and exports CSV', () => {
        const reports = [buildReport(profile('Ann', 's1'), 10000), buildReport(profile('Ben, Jr', 's2'), 10000)];
        const fr = summariseClass(reports).find(s => s.skillId === 'fr_addsub')!;
        expect(fr.students).toBe(2);
        expect(fr.needsSupport).toEqual(['Ann', 'Ben, Jr']);
        const csv = classToCsv(reports, 10000).split('\n');
        expect(csv).toHaveLength(3);
        // Some skill names contain commas, so count cells with quoted commas removed
        const cells = (line: string) => line.replace(/"[^"]*"/g, 'x').split(',').length;
        expect(cells(csv[0])).toBe(6 + SKILLS.length * 2);
        expect(cells(csv[1])).toBe(cells(csv[0]));
        expect(cells(csv[2])).toBe(cells(csv[0]));
        expect(csv[2].startsWith('"Ben, Jr",')).toBe(true);
    });
});

// --- Rescue lessons (basic-skills mode) ---
import { SKILL_TIPS, getBasicsRescueLesson, pickRescueSkill } from './rescue';
import { SKILLS as ALL_SKILLS_FOR_TIPS } from './skillRegistry';

describe('rescue lessons', () => {
    it('has a tip for every skill', () => {
        for (const skill of ALL_SKILLS_FOR_TIPS) {
            expect(SKILL_TIPS[skill.id], skill.id).toBeTruthy();
        }
    });

    it('builds a four-option lesson one level below the starting level for a new student', () => {
        const picked = pickRescueSkill('nobody');
        expect(picked.level).toBe(1);
        for (let i = 0; i < 50; i++) {
            const lesson = getBasicsRescueLesson('nobody');
            expect(lesson.options).toHaveLength(4);
            expect(new Set(lesson.options).size).toBe(4);
            expect(lesson.correctIndex).toBeGreaterThanOrEqual(0);
            expect(lesson.correctIndex).toBeLessThan(4);
            expect(lesson.content.length).toBeGreaterThan(20);
        }
    });
});
