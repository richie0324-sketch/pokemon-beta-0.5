import { RawItem, SkillDefinition, SkillLevel } from '../types';
import { pickOne, randInt } from '../helpers';

// Which tables each level draws from.
const TABLES: Record<SkillLevel, number[]> = {
    1: [2, 5, 10],
    2: [3, 4],
    3: [6, 7, 8, 9],
    4: [6, 7, 8, 9, 11, 12],
    5: [6, 7, 8, 9, 11, 12],
};

const pickFact = (level: SkillLevel): [number, number] => {
    const a = pickOne(TABLES[level]);
    const b = level === 1 ? randInt(1, 10) : level <= 3 ? randInt(2, 10) : randInt(3, 12);
    return [a, b];
};

const productDistractors = (a: number, b: number): string[] => {
    const p = a * b;
    return [a * (b + 1), a * (b - 1), (a + 1) * b, (a - 1) * b, p + 10, p - 10, a + b, p + 1, p - 1, p + 2]
        .filter(v => v > 0 && v !== p)
        .map(String);
};

const factorDistractors = (answer: number, other: number): string[] =>
    [answer + 1, answer - 1, answer + 2, answer - 2, other, answer + 3, answer + 10]
        .filter(v => v > 0 && v !== answer)
        .map(String);

const multiplication = (level: SkillLevel): RawItem => {
    const [a, b] = pickFact(level);
    const [x, y] = Math.random() < 0.5 ? [a, b] : [b, a];

    if (level === 5) {
        if (Math.random() < 0.5) {
            // Missing factor
            const p = x * y;
            return {
                question: `? × ${y} = ${p}`,
                correct: `${x}`,
                distractors: factorDistractors(x, y),
                explanation: `${x} × ${y} = ${p}, so the missing number is ${x}.`,
            };
        }
        // Multiples of ten
        const bigX = x * 10;
        const bigY = Math.random() < 0.5 ? y * 10 : y;
        const p = bigX * bigY;
        return {
            question: `${bigX} × ${bigY} = ?`,
            correct: `${p}`,
            distractors: [p / 10, p * 10, bigX * (bigY + (bigY >= 10 ? 10 : 1)), (bigX + 10) * bigY, p + 100]
                .filter(v => v > 0 && v !== p && Number.isInteger(v))
                .map(String),
            explanation: `Work out ${x} × ${y} = ${x * y}, then put back the zeros: ${bigX} × ${bigY} = ${p}.`,
        };
    }

    return {
        question: `${x} × ${y} = ?`,
        correct: `${x * y}`,
        distractors: productDistractors(x, y),
        explanation: `${x} × ${y} = ${x * y}.`,
    };
};

const division = (level: SkillLevel): RawItem => {
    const [a, b] = pickFact(level);
    const p = a * b;

    if (level === 5) {
        if (Math.random() < 0.5) {
            // Missing dividend
            return {
                question: `? ÷ ${a} = ${b}`,
                correct: `${p}`,
                distractors: productDistractors(a, b),
                explanation: `${b} × ${a} = ${p}, so ${p} ÷ ${a} = ${b}.`,
            };
        }
        // Dividing a multiple of ten
        const big = p * 10;
        const ans = b * 10;
        return {
            question: `${big} ÷ ${a} = ?`,
            correct: `${ans}`,
            distractors: [b, ans + 10, ans - 10, b * 100, ans + a]
                .filter(v => v > 0 && v !== ans)
                .map(String),
            explanation: `${p} ÷ ${a} = ${b}, so ${big} ÷ ${a} = ${ans}.`,
        };
    }

    return {
        question: `${p} ÷ ${a} = ?`,
        correct: `${b}`,
        distractors: factorDistractors(b, a),
        explanation: `${a} × ${b} = ${p}, so ${p} ÷ ${a} = ${b}.`,
    };
};

export const TIMES_TABLE_SKILLS: SkillDefinition[] = [
    {
        id: 'tt_mult',
        strand: 'times_tables',
        name: 'Multiplication facts',
        levels: ['×2, ×5, ×10', '×3, ×4', '×6 to ×9', 'Mixed to ×12', 'Missing factors and multiples of ten'],
        generate: multiplication,
    },
    {
        id: 'tt_div',
        strand: 'times_tables',
        name: 'Division facts',
        levels: ['÷2, ÷5, ÷10', '÷3, ÷4', '÷6 to ÷9', 'Mixed to ÷12', 'Missing numbers and multiples of ten'],
        generate: division,
    },
];
