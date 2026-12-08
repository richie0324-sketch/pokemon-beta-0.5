import { MathQuestion } from '../../types';
import { RawItem, SkillDefinition, SkillLevel, Strand, STRAND_NAMES } from './types';
import { shuffle } from './helpers';
import { TIMES_TABLE_SKILLS } from './skills/timesTables';
import { DECIMAL_SKILLS } from './skills/decimals';
import { FRACTION_SKILLS } from './skills/fractions';

export const SKILLS: SkillDefinition[] = [...TIMES_TABLE_SKILLS, ...DECIMAL_SKILLS, ...FRACTION_SKILLS];

const SKILL_MAP: Record<string, SkillDefinition> = Object.fromEntries(SKILLS.map(s => [s.id, s]));

export const getSkill = (id: string): SkillDefinition | undefined => SKILL_MAP[id];

export const getSkillsForStrands = (strands: Strand[]): SkillDefinition[] =>
    SKILLS.filter(s => strands.includes(s.strand));

/** Turns a raw item into a four-option multiple-choice question, or null if it cannot. */
const toQuestion = (raw: RawItem, skill: SkillDefinition, level: SkillLevel): MathQuestion | null => {
    const wrong: string[] = [];
    for (const d of raw.distractors) {
        if (d && d !== raw.correct && !wrong.includes(d)) wrong.push(d);
        if (wrong.length === 3) break;
    }
    if (wrong.length < 3) return null;

    const options = shuffle([raw.correct, ...wrong]);
    return {
        question: raw.question,
        options,
        correctIndex: options.indexOf(raw.correct),
        explanation: raw.explanation,
        topic: STRAND_NAMES[skill.strand],
        difficulty: `Level ${level}`,
    };
};

/** Generates one multiple-choice question for a skill at a level. Always returns four options. */
export const generateSkillQuestion = (skillId: string, level: SkillLevel): MathQuestion => {
    const skill = getSkill(skillId) ?? SKILLS[0];
    for (let attempt = 0; attempt < 25; attempt++) {
        const q = toQuestion(skill.generate(level), skill, level);
        if (q) return q;
    }
    // Should be unreachable: the test suite checks every skill and level produces valid items.
    // If it ever happens mid-lesson, a plain times-table question is better than a crash.
    console.error(`Could not build a question for ${skill.id} level ${level}`);
    const a = 2 + Math.floor(Math.random() * 8);
    const b = 2 + Math.floor(Math.random() * 8);
    const options = shuffle([a * b, a * b + a, a * b - b, a * b + 1].map(String));
    return {
        question: `${a} × ${b} = ?`,
        options,
        correctIndex: options.indexOf(`${a * b}`),
        explanation: `${a} × ${b} = ${a * b}.`,
        topic: STRAND_NAMES.times_tables,
        difficulty: `Level ${level}`,
    };
};
