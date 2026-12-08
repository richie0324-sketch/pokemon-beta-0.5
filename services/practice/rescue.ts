import { PracticeStorage } from './practiceStorage';
import { generateSkillQuestion, getSkill, getSkillsForStrands } from './skillRegistry';
import { SkillLevel } from './types';

/**
 * Rescue lessons for basic-skills mode. When the team is knocked out, the student
 * reads a short reminder for the skill they are finding hardest and answers one
 * question on it, a level easier than their current one. These answers are not
 * added to the practice record: the reminder is on screen, so they are not evidence.
 */

export interface BasicsRescueLesson {
    title: string;
    content: string;
    question: string;
    options: string[];
    correctIndex: number;
    explanation: string;
}

/** One short reminder per skill, written for a student to read in under a minute. */
export const SKILL_TIPS: Record<string, string> = {
    tt_mult:
        'If you forget a fact, build it from one you know. 7 × 8 is 7 × 4 doubled: 28, then 56. For × 9, do × 10 and take one group away: 9 × 6 = 60 − 6 = 54.',
    tt_div:
        'Division undoes multiplication. For 56 ÷ 7, ask "7 times what makes 56?" 7 × 8 = 56, so the answer is 8. Check by multiplying back.',
    dec_compare:
        'Compare decimals one place at a time, from the left. Write extra zeros so they are the same length: 0.5 is 0.50, which is larger than 0.45. A longer decimal is not always bigger.',
    dec_addsub:
        'Line up the decimal points before adding or subtracting, and fill the gaps with zeros. 3.4 + 1.25 becomes 3.40 + 1.25 = 4.65.',
    dec_pow10:
        'Multiplying by 10, 100 or 1000 moves each digit 1, 2 or 3 places to the left, so the number gets bigger. Dividing moves the digits to the right. 3.7 × 100 = 370 and 3.7 ÷ 100 = 0.037.',
    dec_mult:
        'Multiply as if there were no decimal points, then count the decimal places in the question and put that many in the answer. 0.3 × 0.4: 3 × 4 = 12, two places in total, so 0.12.',
    dec_round:
        'Find the place you are rounding to and look at the digit just after it. If it is 5 or more, round up. If it is 4 or less, keep the digit. 3.46 to one decimal place is 3.5.',
    fr_equiv:
        'Multiply or divide the top and bottom by the same number and the fraction keeps its value. 2/3 = 4/6 = 6/9. To simplify, divide both by their largest common factor: 6/8 = 3/4.',
    fr_compare:
        'With the same denominator, the bigger numerator is the bigger fraction. With the same numerator, the smaller denominator is bigger: 1/3 is more than 1/5. Otherwise change both to a common denominator first.',
    fr_addsub:
        'You can only add or subtract fractions with the same denominator. Change them to a common denominator, then add the numerators and keep the denominator: 1/2 + 1/4 = 2/4 + 1/4 = 3/4.',
    fr_of:
        'To find a fraction of an amount, divide by the denominator, then multiply by the numerator. 3/4 of 20: 20 ÷ 4 = 5, then 5 × 3 = 15.',
    fr_convert:
        'A fraction is a division: 3/4 = 3 ÷ 4 = 0.75. Multiply a decimal by 100 for the percentage: 0.75 = 75%. Worth knowing by heart: 1/2 = 0.5, 1/4 = 0.25, 1/5 = 0.2, 1/10 = 0.1.',
};

/** Fewest attempts before a skill's accuracy is trusted as a sign of difficulty. */
const MIN_ATTEMPTS = 3;

/** The enabled skill the student is finding hardest, or one in progress, or any enabled skill. */
export const pickRescueSkill = (profileKey: string, rand: () => number = Math.random): { skillId: string; level: SkillLevel } => {
    const enabled = getSkillsForStrands(PracticeStorage.getSettings().strands).filter(s => SKILL_TIPS[s.id]);
    const pool = enabled.length > 0 ? enabled : getSkillsForStrands(['times_tables']);
    const learner = PracticeStorage.getProfile(profileKey)?.learner;

    let weakest: { skillId: string; level: SkillLevel; accuracy: number } | null = null;
    for (const skill of pool) {
        const progress = learner?.skills[skill.id];
        if (!progress || progress.attempts < MIN_ATTEMPTS) continue;
        const accuracy = progress.correct / progress.attempts;
        if (!weakest || accuracy < weakest.accuracy) {
            weakest = { skillId: skill.id, level: progress.level, accuracy };
        }
    }

    const chosen = weakest
        ?? (() => {
            const skill = pool[Math.floor(rand() * pool.length)];
            return { skillId: skill.id, level: learner?.skills[skill.id]?.level ?? (2 as SkillLevel) };
        })();

    // One level easier than where the student is working, so the rescue is within reach
    const level = Math.max(1, chosen.level - 1) as SkillLevel;
    return { skillId: chosen.skillId, level };
};

export const getBasicsRescueLesson = (profileKey: string): BasicsRescueLesson => {
    const { skillId, level } = pickRescueSkill(profileKey);
    const q = generateSkillQuestion(skillId, level);
    return {
        title: getSkill(skillId)?.name ?? 'Basic skills',
        content: SKILL_TIPS[skillId] ?? 'Take your time and check each step.',
        question: q.question,
        options: q.options,
        correctIndex: q.correctIndex,
        explanation: q.explanation,
    };
};
