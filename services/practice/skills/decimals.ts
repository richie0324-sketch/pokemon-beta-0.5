import { RawItem, SkillDefinition, SkillLevel } from '../types';
import { fmtDec, pickOne, randInt, shuffle } from '../helpers';

// All arithmetic is done on scaled integers so answers are exact.

// ---------- Comparing ----------

const distinctSet = (make: () => number, size: number): number[] => {
    const set = new Set<number>();
    let guard = 0;
    while (set.size < size && guard++ < 200) set.add(make());
    return Array.from(set);
};

const compare = (level: SkillLevel): RawItem => {
    // Values are held in thousandths.
    if (level === 5) {
        const d = randInt(1, 8);
        const lo = d * 100;
        const hi = lo + 100;
        const correct = lo + pickOne([randInt(1, 9), randInt(1, 9) * 10 + pickOne([0, 5]), randInt(11, 99)]);
        const wrong = [hi + randInt(1, 9) * 10, lo - randInt(1, 9) * 10, d * 10 + 5, d * 1000 + 500, hi + randInt(1, 9)];
        return {
            question: `Which number lies between ${fmtDec(lo, 3)} and ${fmtDec(hi, 3)}?`,
            correct: fmtDec(correct, 3),
            distractors: wrong.filter(v => v > 0).map(v => fmtDec(v, 3)),
            explanation: `${fmtDec(correct, 3)} is more than ${fmtDec(lo, 3)} and less than ${fmtDec(hi, 3)}. Compare the tenths first, then the hundredths, then the thousandths.`,
        };
    }

    let values: number[];
    if (level === 1) {
        values = distinctSet(() => randInt(1, 99) * 100, 4);
    } else if (level === 2) {
        const whole = randInt(0, 9) * 1000;
        values = distinctSet(() => whole + randInt(1, 99) * 10, 4);
    } else if (level === 3) {
        values = distinctSet(() => pickOne([randInt(1, 9) * 100, randInt(11, 99) * 10, randInt(101, 999)]), 4);
    } else {
        const base = randInt(1, 8) * 100;
        values = distinctSet(
            () => base + pickOne([0, randInt(1, 9) * 10, randInt(1, 9), randInt(11, 99)]),
            4
        );
    }

    const wantLargest = level === 1 ? true : Math.random() < 0.5;
    const sorted = [...values].sort((a, b) => a - b);
    const answer = wantLargest ? sorted[sorted.length - 1] : sorted[0];
    const ordered = sorted.map(v => fmtDec(v, 3)).join(' < ');

    return {
        question: `Which number is the ${wantLargest ? 'largest' : 'smallest'}?`,
        correct: fmtDec(answer, 3),
        distractors: shuffle(values.filter(v => v !== answer)).map(v => fmtDec(v, 3)),
        explanation: `In order: ${ordered}. Compare the tenths first, then the hundredths, then the thousandths.`,
    };
};

// ---------- Adding and subtracting ----------

const addSub = (level: SkillLevel): RawItem => {
    // x and y are in thousandths.
    let x: number;
    let y: number;
    let subtract = Math.random() < 0.5;
    let misaligned: number | null = null; // the "ignored place value" wrong answer

    if (level === 1) {
        const a = randInt(1, 8);
        const b = randInt(1, 9 - a);
        x = (randInt(0, 3) * 10 + a) * 100;
        y = (randInt(0, 3) * 10 + b) * 100;
        if (subtract) x = x + y; // keeps the subtraction free of borrowing
    } else if (level === 2) {
        x = randInt(11, 99) * 100;
        y = randInt(11, 99) * 100;
    } else if (level === 3) {
        x = randInt(101, 999) * 10;
        y = randInt(101, 999) * 10;
    } else if (level === 4) {
        const tenths = randInt(11, 99);
        const hundredths = randInt(101, 899);
        if (Math.random() < 0.3) {
            // whole number minus a 2-decimal-place number
            x = randInt(Math.ceil(hundredths / 100) + 1, 12) * 1000;
            y = hundredths * 10;
            subtract = true;
        } else {
            x = tenths * 100;
            y = hundredths * 10;
            misaligned = subtract ? Math.abs(hundredths - tenths) * 10 : (hundredths + tenths) * 10;
        }
    } else {
        const thousandths = randInt(1001, 8999);
        if (Math.random() < 0.5) {
            x = randInt(Math.ceil(thousandths / 1000) + 1, 15) * 1000;
            y = thousandths;
            subtract = true;
        } else {
            x = randInt(101, 999) * 10;
            y = thousandths;
        }
    }

    if (subtract && x < y) [x, y] = [y, x];
    if (subtract && x === y) x += 1100;

    const answer = subtract ? x - y : x + y;
    const opposite = subtract ? x + y : Math.abs(x - y);
    const candidates = [misaligned, answer + 100, answer - 100, answer + 1000, answer - 1000, opposite, answer + 10, answer - 10, answer + 900]
        .filter((v): v is number => v !== null && v > 0 && v !== answer);

    const op = subtract ? '-' : '+';
    return {
        question: `${fmtDec(x, 3)} ${op} ${fmtDec(y, 3)} = ?`,
        correct: fmtDec(answer, 3),
        distractors: candidates.map(v => fmtDec(v, 3)),
        explanation: `Line up the decimal points, then ${subtract ? 'subtract' : 'add'} each column: ${fmtDec(x, 3)} ${op} ${fmtDec(y, 3)} = ${fmtDec(answer, 3)}.`,
    };
};

// ---------- Multiplying and dividing by 10, 100, 1000 ----------

const P10 = 8; // working scale for power-of-ten shifts

const powersOfTen = (level: SkillLevel): RawItem => {
    let digits = randInt(11, 999);
    if (digits % 10 === 0) digits += randInt(1, 9);
    let places = randInt(1, 2);

    // shift > 0 multiplies, shift < 0 divides
    let shift: number;
    if (level === 1) shift = 1;
    else if (level === 2) shift = pickOne([2, -1]);
    else if (level === 3) shift = pickOne([3, -2]);
    else {
        shift = pickOne([-3, -2, -3, 3]);
        if (shift < 0 && Math.random() < 0.6) places = 0; // whole number divided
    }

    const valueAt = (s: number) => digits * Math.pow(10, P10 - places + s);
    const show = (s: number) => fmtDec(valueAt(s), P10);
    const power = Math.pow(10, Math.abs(shift));
    const op = shift > 0 ? '×' : '÷';
    const direction = shift > 0 ? 'right' : 'left';
    const moves = Math.abs(shift);
    const rule = `${op === '×' ? 'Multiplying' : 'Dividing'} by ${power} moves every digit ${moves} place${moves > 1 ? 's' : ''} to the ${direction === 'right' ? 'left' : 'right'}`;

    if (level === 5) {
        return {
            question: `${show(0)} ${op} ? = ${show(shift)}`,
            correct: `${power}`,
            distractors: ['10', '100', '1000', '10000'].filter(v => v !== `${power}`),
            explanation: `${rule}: ${show(0)} ${op} ${power} = ${show(shift)}.`,
        };
    }

    const wrongShifts = [shift + 1, shift - 1, -shift, shift + 2, shift - 2, 0].filter(
        s => s !== shift && s >= -4 && s <= 4
    );
    return {
        question: `${show(0)} ${op} ${power} = ?`,
        correct: show(shift),
        distractors: wrongShifts.map(show),
        explanation: `${rule}: ${show(0)} ${op} ${power} = ${show(shift)}.`,
    };
};

// ---------- Multiplying decimals ----------

const multiply = (level: SkillLevel): RawItem => {
    // a has pa decimal places, b has pb decimal places
    let a: number, pa: number, b: number, pb: number;

    if (level === 1) {
        [a, pa, b, pb] = [randInt(1, 9), 1, randInt(2, 9), 0];
    } else if (level === 2) {
        [a, pa, b, pb] = [randInt(11, 49), 1, randInt(2, 6), 0];
    } else if (level === 3) {
        [a, pa, b, pb] = [randInt(2, 9), 1, randInt(2, 9), 1];
    } else if (level === 4) {
        [a, pa, b, pb] = [randInt(11, 35), 1, randInt(2, 9), 1];
    } else {
        const kind = randInt(1, 3);
        if (kind === 1) [a, pa, b, pb] = [randInt(2, 9), 2, randInt(2, 9), 0];
        else if (kind === 2) [a, pa, b, pb] = [randInt(11, 25), 1, randInt(11, 25), 1];
        else [a, pa, b, pb] = [randInt(2, 9), 2, randInt(2, 9), 1];
    }
    if (a % 10 === 0) a += 1;
    if (b % 10 === 0) b += 1;

    const product = a * b;
    const places = pa + pb;
    const answer = fmtDec(product, places);
    const sum = a * Math.pow(10, places - pa) + b * Math.pow(10, places - pb);
    const candidates = [
        fmtDec(product, places - 1 >= 0 ? places - 1 : 0),
        fmtDec(product, places + 1),
        fmtDec(sum, places), // added instead of multiplied
        fmtDec(product + a, places),
        fmtDec(Math.max(1, product - a), places),
        fmtDec(product, places + 2),
    ];

    return {
        question: `${fmtDec(a, pa)} × ${fmtDec(b, pb)} = ?`,
        correct: answer,
        distractors: candidates,
        explanation: `Ignore the decimal points: ${a} × ${b} = ${product}. The question has ${places} decimal place${places === 1 ? '' : 's'} in total, so the answer is ${answer}.`,
    };
};

// ---------- Rounding ----------

const roundTo = (value: number, fromPlaces: number, toPlaces: number): number => {
    const unit = Math.pow(10, fromPlaces - toPlaces);
    return Math.floor((value + unit / 2) / unit);
};

const describePlaces = (p: number) =>
    p === 0 ? 'the nearest whole number' : `${p} decimal place${p === 1 ? '' : 's'}`;

const rounding = (level: SkillLevel): RawItem => {
    let from: number, to: number, value: number;

    if (level === 1) {
        [from, to] = [1, 0];
        value = randInt(11, 999);
    } else if (level === 2) {
        [from, to] = [2, 1];
        value = randInt(101, 9999);
    } else if (level === 3) {
        [from, to] = [3, 2];
        value = randInt(1001, 9999);
    } else if (level === 4) {
        // Rounding that carries into the next place, e.g. 3.96 -> 4.0
        [from, to] = pickOne([[2, 1], [3, 2], [1, 0]] as [number, number][]);
        const head = randInt(1, 99);
        value = (head * 10 + 9) * 10 + randInt(5, 9);
        if (from === 1) value = randInt(1, 9) * 100 + 90 + randInt(5, 9);
    } else {
        [from, to] = pickOne([[3, 1], [3, 0], [2, 0]] as [number, number][]);
        value = randInt(1001, 9999);
    }
    if (value % 10 === 0) value += randInt(1, 9);

    const unit = Math.pow(10, from - to);
    const rounded = roundTo(value, from, to);
    const down = Math.floor(value / unit);
    const up = down + 1;
    const answer = fmtDec(rounded, to, to);
    const decider = Math.floor((value % unit) / (unit / 10));

    const candidates = [
        fmtDec(rounded === down ? up : down, to, to),
        to + 1 <= from ? fmtDec(roundTo(value, from, to + 1), to + 1, to + 1) : '',
        to >= 1 ? fmtDec(roundTo(value, from, to - 1), to - 1, to - 1) : '',
        fmtDec(rounded + 1, to, to),
        fmtDec(Math.max(0, rounded - 1), to, to),
        fmtDec(rounded + 10, to, to),
        // "4" and "4.0" are the same value, so never offer both
    ].filter(v => v !== '' && Number(v) !== Number(answer));

    return {
        question: `Round ${fmtDec(value, from)} to ${describePlaces(to)}.`,
        correct: answer,
        distractors: candidates,
        explanation: `Look at the next digit, which is ${decider}. ${decider >= 5 ? '5 or more, so round up' : 'Less than 5, so round down'}: ${answer}.`,
    };
};

export const DECIMAL_SKILLS: SkillDefinition[] = [
    {
        id: 'dec_compare',
        strand: 'decimals',
        name: 'Comparing decimals',
        levels: ['Tenths', 'Hundredths', 'Mixed lengths', 'Close values', 'Finding a number between two decimals'],
        generate: compare,
    },
    {
        id: 'dec_addsub',
        strand: 'decimals',
        name: 'Adding and subtracting decimals',
        levels: ['Tenths, no regrouping', 'Tenths with regrouping', 'Hundredths', 'Different numbers of places', 'Thousandths and whole numbers'],
        generate: addSub,
    },
    {
        id: 'dec_pow10',
        strand: 'decimals',
        name: 'Multiplying and dividing by 10, 100, 1000',
        levels: ['×10', '×100 and ÷10', '×1000 and ÷100', '÷1000 and whole numbers', 'Finding the missing power of ten'],
        generate: powersOfTen,
    },
    {
        id: 'dec_mult',
        strand: 'decimals',
        name: 'Multiplying decimals',
        levels: ['Tenths × whole number', 'Decimal × whole number', 'Tenths × tenths', 'Decimal × tenths', 'Hundredths and two decimals'],
        generate: multiply,
    },
    {
        id: 'dec_round',
        strand: 'decimals',
        name: 'Rounding decimals',
        levels: ['To the nearest whole number', 'To 1 decimal place', 'To 2 decimal places', 'Rounding that carries over', 'Rounding across two places'],
        generate: rounding,
    },
];
