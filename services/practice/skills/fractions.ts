import { RawItem, SkillDefinition, SkillLevel } from '../types';
import { gcd } from '../../mathUtils';
import { fmtDec, fmtFrac, fmtMixed, pickOne, randInt, shuffle } from '../helpers';

type Frac = [number, number];

const lcm = (a: number, b: number) => (a * b) / gcd(a, b);

/** A random proper fraction in lowest terms with the given denominator. */
const properWithDen = (den: number): Frac => {
    let n = randInt(1, den - 1);
    let guard = 0;
    while (gcd(n, den) !== 1 && guard++ < 30) n = randInt(1, den - 1);
    return gcd(n, den) === 1 ? [n, den] : [1, den];
};

// ---------- Equivalent fractions and simplifying ----------

const equivalent = (level: SkillLevel): RawItem => {
    if (level === 1) {
        const den = pickOne([2, 3, 4, 5]);
        const k = randInt(2, 5);
        const correct = `${k}/${den * k}`;
        return {
            question: `Which fraction is equivalent to 1/${den}?`,
            correct,
            distractors: [`${k}/${den * k + 1}`, `${k + 1}/${den * k}`, `${k}/${den + k}`, `1/${den * k}`, `${den}/${k * den + den + 1}`],
            explanation: `Multiply the top and bottom of 1/${den} by ${k}: ${correct}.`,
        };
    }

    if (level === 2) {
        const [n, d] = properWithDen(pickOne([3, 4, 5, 6, 8]));
        const k = randInt(2, 6);
        const answer = n * k;
        return {
            question: `${n}/${d} = ?/${d * k}. What is the missing number?`,
            correct: `${answer}`,
            distractors: [n + k, n + (d * k - d), k, n * k + 1, n * k - 1, d * k - n]
                .filter(v => v > 0 && v !== answer)
                .map(String),
            explanation: `The denominator was multiplied by ${k}, so multiply the numerator by ${k} too: ${n} × ${k} = ${answer}.`,
        };
    }

    if (level === 3 || level === 4) {
        const [n, d] = properWithDen(level === 3 ? pickOne([2, 3, 4, 5]) : pickOne([3, 4, 5, 6, 7, 8, 9]));
        const k = level === 3 ? pickOne([2, 3, 4, 5]) : pickOne([4, 6, 8, 9, 12]);
        const [bigN, bigD] = [n * k, d * k];
        const correct = fmtFrac(n, d);
        // Partly simplified answers and common slips. Anything equal in value to the answer is
        // written in a different form on purpose, so only the fully simplified one is correct.
        const half = k % 2 === 0 ? `${bigN / 2}/${bigD / 2}` : `${bigN}/${bigD}`;
        return {
            question: `Simplify ${bigN}/${bigD} fully.`,
            correct,
            distractors: [half, `${n}/${d + 1}`, `${n + 1}/${d}`, `${d}/${n}`, `${n}/${d * 2}`, `${n + 1}/${d + 1}`].filter(
                v => v !== correct
            ),
            explanation: `Divide the top and bottom by ${k}: ${bigN}/${bigD} = ${correct}.`,
        };
    }

    // Level 5: improper fractions and mixed numbers
    const d = pickOne([2, 3, 4, 5, 6, 8]);
    const whole = randInt(1, 5);
    const [r] = properWithDen(d);
    const improper = whole * d + r;
    if (Math.random() < 0.5) {
        const correct = `${whole} ${r}/${d}`;
        return {
            question: `Write ${improper}/${d} as a mixed number.`,
            correct,
            distractors: [`${whole + 1} ${r}/${d}`, `${r} ${whole}/${d}`, `${whole} ${d - r}/${d}`, `${whole} ${r}/${improper}`, `${Math.max(1, whole - 1)} ${r}/${d}`].filter(
                v => v !== correct && !v.includes(' 0/')
            ),
            explanation: `${improper} ÷ ${d} = ${whole} remainder ${r}, so ${improper}/${d} = ${correct}.`,
        };
    }
    const correct = `${improper}/${d}`;
    return {
        question: `Write ${whole} ${r}/${d} as an improper fraction.`,
        correct,
        distractors: [`${whole * r + d}/${d}`, `${whole + r}/${d}`, `${improper}/${whole}`, `${whole * d}/${d}`, `${improper + 1}/${d}`, `${whole}${r}/${d}`],
        explanation: `${whole} × ${d} + ${r} = ${improper}, so ${whole} ${r}/${d} = ${correct}.`,
    };
};

// ---------- Comparing fractions ----------

const compare = (level: SkillLevel): RawItem => {
    let fracs: Frac[] = [];
    const value = (f: Frac) => f[0] / f[1];
    const addDistinct = (f: Frac) => {
        if (!fracs.some(g => g[0] * f[1] === f[0] * g[1])) fracs.push(f);
    };

    let guard = 0;
    if (level === 1) {
        const d = pickOne([5, 6, 7, 8, 9, 10, 12]);
        while (fracs.length < 4 && guard++ < 100) addDistinct([randInt(1, d - 1), d]);
    } else if (level === 2) {
        const n = pickOne([1, 1, 2, 3]);
        while (fracs.length < 4 && guard++ < 100) addDistinct([n, randInt(n + 1, 12)]);
    } else if (level === 3) {
        const family = pickOne([[2, 4, 8], [3, 6, 12], [2, 5, 10], [2, 4, 12]]);
        while (fracs.length < 4 && guard++ < 100) addDistinct(properWithDen(pickOne(family)));
    } else {
        const dens = level === 4 ? [3, 4, 5, 6, 8] : [5, 6, 7, 8, 9, 10, 12];
        while (fracs.length < 4 && guard++ < 100) addDistinct(properWithDen(pickOne(dens)));
    }
    // Failsafe: top up with unit fractions if a pool was too small.
    for (let d = 2; fracs.length < 4; d++) addDistinct([1, d]);

    const wantLargest = level <= 2 ? true : Math.random() < 0.5;
    const sorted = [...fracs].sort((a, b) => value(a) - value(b));
    const answer = wantLargest ? sorted[3] : sorted[0];
    const show = (f: Frac) => `${f[0]}/${f[1]}`;

    const hint =
        level === 1
            ? 'The denominators are the same, so compare the numerators.'
            : level === 2
              ? 'The numerators are the same, so the smaller denominator gives the larger fraction.'
              : 'Rewrite the fractions with a common denominator, then compare the numerators.';

    return {
        question: `Which fraction is the ${wantLargest ? 'largest' : 'smallest'}?`,
        correct: show(answer),
        distractors: shuffle(fracs.filter(f => f !== answer)).map(show),
        explanation: `${hint} In order: ${sorted.map(show).join(' < ')}.`,
    };
};

// ---------- Adding and subtracting fractions ----------

const addSub = (level: SkillLevel): RawItem => {
    let a: Frac, b: Frac;
    let subtract = false;

    if (level === 1) {
        const d = pickOne([5, 7, 8, 9, 10, 11, 12]);
        const n1 = randInt(1, d - 2);
        const n2 = randInt(1, d - 1 - n1);
        [a, b] = [[n1, d], [n2, d]];
    } else if (level === 2) {
        const d = pickOne([4, 6, 8, 9, 10, 12]);
        const n1 = randInt(2, d - 1);
        const n2 = randInt(1, n1 - 1);
        [a, b] = [[n1, d], [n2, d]];
        subtract = true;
    } else if (level === 3) {
        const [d1, d2] = pickOne([[2, 4], [2, 6], [3, 6], [2, 8], [4, 8], [3, 9], [5, 10], [2, 10], [3, 12], [4, 12]]);
        a = properWithDen(d1);
        b = properWithDen(d2);
        subtract = Math.random() < 0.4;
    } else if (level === 4) {
        const [d1, d2] = pickOne([[2, 3], [3, 4], [2, 5], [3, 5], [4, 5], [2, 7], [3, 8], [4, 6], [5, 6]]);
        a = properWithDen(d1);
        b = properWithDen(d2);
        subtract = Math.random() < 0.5;
    } else {
        const [d1, d2] = pickOne([[2, 3], [3, 4], [4, 5], [2, 5], [3, 8], [4, 6], [5, 6], [6, 8]]);
        const f1 = properWithDen(d1);
        const f2 = properWithDen(d2);
        a = [f1[0] + d1 * randInt(1, 2), d1]; // mixed number, held as an improper fraction
        b = f2;
        subtract = Math.random() < 0.5;
    }

    if (subtract && a[0] * b[1] <= b[0] * a[1]) [a, b] = [b, a];
    if (subtract && a[0] * b[1] === b[0] * a[1]) subtract = false;

    const common = lcm(a[1], b[1]);
    const ta = a[0] * (common / a[1]);
    const tb = b[0] * (common / b[1]);
    const top = subtract ? ta - tb : ta + tb;
    const show = (f: Frac) => (level === 5 ? fmtMixed(f[0], f[1]) : `${f[0]}/${f[1]}`);
    const finish = (n: number, d: number) => (n >= d ? fmtMixed(n, d) : fmtFrac(n, d));
    const correct = finish(top, common);

    const naiveTop = subtract ? Math.abs(a[0] - b[0]) : a[0] + b[0];
    const naiveBottom = subtract ? Math.abs(a[1] - b[1]) || a[1] : a[1] + b[1];
    const candidates = [
        finish(naiveTop || 1, naiveBottom), // operated on tops and bottoms separately
        finish(naiveTop || 1, common),
        finish(subtract ? ta + tb : Math.abs(ta - tb) || 1, common), // wrong operation
        finish(top + 1, common),
        finish(Math.max(1, top - 1), common),
        finish(top, common + 1),
        finish(top + common, common),
    ];

    const op = subtract ? '-' : '+';
    const working =
        a[1] === b[1]
            ? `The denominators are the same, so ${subtract ? 'subtract' : 'add'} the numerators`
            : `Use the common denominator ${common}: ${ta}/${common} ${op} ${tb}/${common}`;
    return {
        question: `${show(a)} ${op} ${show(b)} = ?`,
        correct,
        distractors: candidates,
        explanation: `${working} = ${top}/${common}${`${top}/${common}` === correct ? '' : ` = ${correct}`}.`,
    };
};

// ---------- Fraction of a quantity ----------

const fractionOf = (level: SkillLevel): RawItem => {
    let n: number, d: number, part: number;

    if (level === 1) {
        [n, d, part] = [1, pickOne([2, 3, 4, 5, 10]), randInt(2, 10)];
    } else if (level === 2) {
        [n, d, part] = [1, pickOne([6, 7, 8, 9, 12]), randInt(3, 12)];
    } else if (level === 3) {
        [n, d] = properWithDen(pickOne([3, 4, 5]));
        if (n === 1) n = d - 1;
        part = randInt(2, 10);
    } else {
        [n, d] = properWithDen(pickOne([5, 6, 7, 8, 9, 12]));
        if (n === 1) n = d - 1;
        part = randInt(3, 12);
    }
    const total = d * part;
    const answer = n * part;

    if (level === 5) {
        return {
            question: `${n}/${d} of a number is ${answer}. What is the number?`,
            correct: `${total}`,
            distractors: [answer * n, part, answer * d, total + d, total - d, answer + d]
                .filter(v => v > 0 && v !== total)
                .map(String),
            explanation: `${n} parts make ${answer}, so 1 part is ${part}. The whole is ${d} parts: ${d} × ${part} = ${total}.`,
        };
    }

    return {
        question: `What is ${n}/${d} of ${total}?`,
        correct: `${answer}`,
        distractors: [part, total * n, total - d, total - answer, answer + n, answer + 1, answer - 1, total / n]
            .filter(v => v > 0 && v !== answer && Number.isInteger(v))
            .map(String),
        explanation:
            n === 1
                ? `${total} ÷ ${d} = ${answer}.`
                : `${total} ÷ ${d} = ${part}, then ${part} × ${n} = ${answer}.`,
    };
};

// ---------- Fractions, decimals and percentages ----------

const convert = (level: SkillLevel): RawItem => {
    // Each fraction is chosen so that its decimal form is exact in thousandths.
    const pools: Record<SkillLevel, Frac[]> = {
        1: [[1, 2], [1, 4], [3, 4], [1, 10], [3, 10], [7, 10], [9, 10]],
        2: [[1, 5], [2, 5], [3, 5], [4, 5], [1, 4], [3, 4], [3, 10], [7, 10], [1, 2]],
        3: [[1, 5], [2, 5], [3, 5], [4, 5], [1, 4], [3, 4], [1, 10], [9, 10], [1, 20], [3, 20], [1, 25]],
        4: [[7, 20], [9, 20], [11, 20], [3, 25], [1, 8], [3, 8], [5, 8], [7, 8], [13, 50]],
        5: [[1, 8], [3, 8], [1, 20], [1, 40], [3, 40], [1, 25], [5, 4], [3, 2], [9, 4], [7, 5]],
    };
    const [n, d] = pickOne(pools[level]);
    const thousandths = (n * 1000) / d;
    const dec = fmtDec(thousandths, 3);
    const pct = `${fmtDec(thousandths, 1)}%`;
    const frac = level === 5 && n > d ? fmtMixed(n, d) : `${n}/${d}`;

    const decimalSlips = [
        fmtDec(n * 100 + d * 10, 3), // 1/4 -> 0.14
        fmtDec(n * 1000 + d * 100, 3), // 1/4 -> 1.4
        fmtDec(d * 100, 3), // 1/4 -> 0.4
        fmtDec(thousandths * 10, 3),
        fmtDec(thousandths, 4),
        fmtDec(thousandths + 100, 3),
        fmtDec(Math.abs(1000 - thousandths) || 500, 3),
    ];
    const fractionSlips = [`${d}/${n}`, `${n}/${d * 10}`, `1/${n * d + 1}`, `${n + 1}/${d}`, `${n}/${d + 1}`, `${n}/100`, `${d}/100`].filter(
        v => !v.endsWith('/1')
    );
    const percentSlips = [
        `${n}${d}%`, // 1/4 -> 14%
        `${d}%`,
        `${fmtDec(thousandths, 2)}%`,
        `${fmtDec(thousandths, 0)}%`,
        `${fmtDec(thousandths + 100, 1)}%`,
        `${fmtDec(Math.abs(1000 - thousandths) || 500, 1)}%`,
    ];

    type Form = 'f2d' | 'd2f' | 'f2p' | 'p2f' | 'd2p';
    const forms: Record<SkillLevel, Form[]> = {
        1: ['f2d'],
        2: ['d2f', 'f2d'],
        3: ['f2p', 'd2p'],
        4: ['p2f', 'f2d', 'f2p'],
        5: ['d2f', 'p2f', 'f2d'],
    };
    const form = pickOne(forms[level]);
    const steps = `${n} ÷ ${d} = ${dec}`;

    switch (form) {
        case 'f2d':
            return { question: `Write ${frac} as a decimal.`, correct: dec, distractors: decimalSlips, explanation: `${steps}.` };
        case 'd2f':
            return {
                question: `Write ${dec} as a fraction in simplest form.`,
                correct: frac,
                distractors: fractionSlips,
                explanation: `${dec} = ${thousandths}/1000, which simplifies to ${frac}.`,
            };
        case 'f2p':
            return {
                question: `Write ${frac} as a percentage.`,
                correct: pct,
                distractors: percentSlips,
                explanation: `${steps}, and ${dec} × 100 = ${pct}.`,
            };
        case 'd2p':
            return {
                question: `Write ${dec} as a percentage.`,
                correct: pct,
                distractors: percentSlips,
                explanation: `Multiply by 100: ${dec} × 100 = ${pct}.`,
            };
        case 'p2f':
        default:
            return {
                question: `Write ${pct} as a fraction in simplest form.`,
                correct: frac,
                distractors: fractionSlips,
                explanation: `${pct} = ${fmtDec(thousandths, 1)}/100, which simplifies to ${frac}.`,
            };
    }
};

export const FRACTION_SKILLS: SkillDefinition[] = [
    {
        id: 'fr_equiv',
        strand: 'fractions',
        name: 'Equivalent fractions and simplifying',
        levels: ['Equivalent to a unit fraction', 'Missing numerator', 'Simplifying', 'Simplifying larger fractions', 'Improper fractions and mixed numbers'],
        generate: equivalent,
    },
    {
        id: 'fr_compare',
        strand: 'fractions',
        name: 'Comparing fractions',
        levels: ['Same denominator', 'Same numerator', 'Related denominators', 'Different denominators', 'Larger denominators'],
        generate: compare,
    },
    {
        id: 'fr_addsub',
        strand: 'fractions',
        name: 'Adding and subtracting fractions',
        levels: ['Adding, same denominator', 'Subtracting, same denominator', 'Related denominators', 'Different denominators', 'Mixed numbers'],
        generate: addSub,
    },
    {
        id: 'fr_of',
        strand: 'fractions',
        name: 'Fraction of a quantity',
        levels: ['Unit fractions', 'Unit fractions, larger tables', 'Non-unit fractions', 'Larger denominators', 'Finding the whole'],
        generate: fractionOf,
    },
    {
        id: 'fr_convert',
        strand: 'fractions',
        name: 'Fractions, decimals and percentages',
        levels: ['Common fractions to decimals', 'Decimals to fractions', 'To percentages', 'Twentieths, eighths and percentages', 'Small fractions and values above 1'],
        generate: convert,
    },
];
