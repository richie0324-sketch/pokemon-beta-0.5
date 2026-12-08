import { gcd, randInt } from '../mathUtils';

export { randInt };

export const pickOne = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];

export const shuffle = <T>(arr: T[]): T[] => {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
};

/**
 * Formats an integer that is scaled by 10^places as a decimal string.
 * Working in scaled integers avoids floating point errors (0.1 + 0.2).
 * fmtDec(125, 2) -> "1.25"; fmtDec(50, 2) -> "0.5"; fmtDec(300, 2) -> "3"
 * keep = minimum number of decimal places to show (fmtDec(40, 1, 1) -> "4.0").
 */
export const fmtDec = (scaled: number, places: number, keep = 0): string => {
    const sign = scaled < 0 ? '-' : '';
    const abs = Math.abs(Math.round(scaled));
    const digits = abs.toString().padStart(places + 1, '0');
    const whole = digits.slice(0, digits.length - places);
    let frac = places > 0 ? digits.slice(digits.length - places) : '';
    while (frac.length > keep && frac.endsWith('0')) frac = frac.slice(0, -1);
    return frac.length > 0 ? `${sign}${whole}.${frac}` : `${sign}${whole}`;
};

/** Simplified fraction as "a/b", or a whole number when the denominator divides evenly. */
export const fmtFrac = (num: number, den: number): string => {
    if (num === 0) return '0';
    const g = gcd(Math.abs(num), Math.abs(den));
    const n = num / g;
    const d = den / g;
    return d === 1 ? `${n}` : `${n}/${d}`;
};

/** Simplified mixed number, e.g. fmtMixed(11, 4) -> "2 3/4". Proper fractions stay as they are. */
export const fmtMixed = (num: number, den: number): string => {
    const g = gcd(Math.abs(num), Math.abs(den));
    const n = num / g;
    const d = den / g;
    if (d === 1) return `${n}`;
    if (n < d) return `${n}/${d}`;
    const whole = Math.floor(n / d);
    return `${whole} ${n - whole * d}/${d}`;
};
