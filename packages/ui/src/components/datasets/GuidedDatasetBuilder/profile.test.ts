import { describe, expect, it } from 'vitest';
import {
    completeRuns,
    missingCovariates,
    observedSpan,
    recommendLevel,
    recommendPeriodType,
    suggestRange,
    summarizeLevel,
    toCoverage,
    unitsCompleteOver,
    type PeriodCoverage,
} from './profile';
import { getLookbackPeriods } from './periods';
import type { Reporting } from './types';

const periods = ['202401', '202402', '202403', '202404', '202405', '202406'];
const units = ['a', 'b', 'c', 'd'];

/** Reporting from one string per unit, one character per period: x has a value. */
const grid = (rows: Record<string, string>, ids = units, periodIds = periods): Reporting => ({
    orgUnits: ids.map(id => ({ id, name: id.toUpperCase() })),
    reporting: Object.fromEntries(periodIds.map((period, index) => [
        period,
        ids.filter(id => rows[id]?.[index] === 'x'),
    ])),
});

/** Coverage from one reporting count per period, out of the four units. */
const coverageOf = (reporting: number[]): PeriodCoverage[] => toCoverage(
    periods,
    { orgUnits: units.map(id => ({ id, name: id })), reporting: Object.fromEntries(periods.map((period, index) => [period, units.slice(0, reporting[index])])) },
);

describe('toCoverage', () => {
    it('includes periods nobody reported in', () => {
        expect(toCoverage(['2023', '2024'], { orgUnits: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], reporting: { 2024: ['a', 'b'] } })).toEqual([
            { period: '2023', reporting: 0, fraction: 0 },
            { period: '2024', reporting: 2, fraction: 1 },
        ]);
    });
});

describe('observedSpan', () => {
    it('runs from the first to the last period with any value, across gaps', () => {
        expect(observedSpan(coverageOf([0, 1, 0, 4, 2, 0]))).toEqual({ start: '202402', end: '202405', length: 4 });
        expect(observedSpan(coverageOf([0, 0, 0, 0, 0, 0]))).toBeUndefined();
    });
});

describe('completeRuns', () => {
    it('splits on periods where any unit is missing', () => {
        expect(completeRuns(coverageOf([4, 4, 3, 4, 4, 4]))).toEqual([
            { start: '202401', end: '202402', length: 2 },
            { start: '202404', end: '202406', length: 3 },
        ]);
    });

    it('accepts partial coverage above a threshold', () => {
        expect(completeRuns(coverageOf([4, 4, 3, 4, 0, 4]), 0.75)).toEqual([
            { start: '202401', end: '202404', length: 4 },
            { start: '202406', end: '202406', length: 1 },
        ]);
    });
});

describe('recommendLevel', () => {
    const level = (number: number, reporting: number, total: number) => {
        const ids = Array.from({ length: total }, (_, index) => `${number}-${index}`);
        return summarizeLevel(
            { level: number, name: `Level ${number}` },
            ['2023', '2024'],
            { orgUnits: ids.map(id => ({ id, name: id })), reporting: { 2024: ids.slice(0, reporting) } },
        );
    };

    it('picks the most detailed level most units report at', () => {
        expect(recommendLevel([level(1, 1, 1), level(2, 10, 10), level(3, 90, 100), level(4, 200, 1000)])).toBe(3);
    });

    it('falls back to the best-covered level, and to nothing without data', () => {
        expect(recommendLevel([level(2, 5, 10), level(3, 30, 100)])).toBe(2);
        expect(recommendLevel([level(2, 0, 10)])).toBeUndefined();
    });
});

describe('recommendPeriodType', () => {
    it('prefers weekly when there are weekly values', () => {
        const span = { start: '2024W1', end: '2024W9', length: 9 };
        expect(recommendPeriodType([{ periodType: 'MONTH', coverage: [], span }, { periodType: 'WEEK', coverage: [], span }])).toBe('WEEK');
        expect(recommendPeriodType([{ periodType: 'MONTH', coverage: [], span }, { periodType: 'WEEK', coverage: [] }])).toBe('MONTH');
        expect(recommendPeriodType([{ periodType: 'MONTH', coverage: [] }])).toBeUndefined();
    });
});

describe('suggestRange', () => {
    const target = grid({ a: '.xxxx.', b: '..x...' });

    it('stays within the target observations, with all units when every covariate is complete', () => {
        const suggestion = suggestRange(periods, target, [grid({ a: 'xxxxxx', b: 'xxxxxx', c: 'xxxxxx', d: 'xxxxxx' })]);
        expect(suggestion).toMatchObject({ start: '202402', end: '202405', length: 4, orgUnitIds: units });
        expect(suggestion?.targetSpan).toEqual({ start: '202402', end: '202405', length: 4 });
    });

    it('leaves out a unit that would cut the range short', () => {
        // d misses one period: three units over four periods (12) beat four units over two (8).
        const covariate = grid({ a: 'xxxxxx', b: 'xxxxxx', c: 'xxxxxx', d: 'xx.xxx' });
        expect(suggestRange(periods, target, [covariate])).toMatchObject({ start: '202402', end: '202405', orgUnitIds: ['a', 'b', 'c'] });
        expect(suggestRange(periods, target, [covariate], { keepAllOrgUnits: true })).toMatchObject({ start: '202404', end: '202405', orgUnitIds: units });
    });

    it('keeps more units over a shorter range when that covers more', () => {
        // Only a covers all four periods (4); every unit covers the last three (12).
        const covariate = grid({ a: 'xxxxxx', b: 'x..xxx', c: 'x..xxx', d: 'x..xxx' });
        expect(suggestRange(periods, target, [covariate])).toMatchObject({ start: '202404', end: '202405', orgUnitIds: units });
    });

    it('needs every covariate, and respects a minimum length', () => {
        const rain = grid({ a: 'xxxxxx', b: 'xxxxxx', c: 'xxxxxx', d: 'xxxxxx' });
        const temperature = grid({ a: 'xxxxxx', b: 'xxx...', c: 'xxx...', d: 'xxx...' });
        expect(suggestRange(periods, target, [rain, temperature])).toMatchObject({ start: '202402', end: '202403', orgUnitIds: units });
        expect(suggestRange(periods, target, [rain, temperature], { minLength: 3 })).toMatchObject({ start: '202402', end: '202405', orgUnitIds: ['a'] });
        expect(suggestRange(periods, target, [rain, temperature], { minLength: 5 })).toBeUndefined();
    });

    it('uses the whole target span and every unit without covariates', () => {
        expect(suggestRange(periods, target, [])).toMatchObject({ start: '202402', end: '202405', orgUnitIds: units });
        expect(suggestRange(periods, grid({}), [])).toBeUndefined();
    });

    it('finds the same best area as trying every range', () => {
        let seed = 7;
        const random = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const ids = Array.from({ length: 12 }, (_, index) => `u${index}`);
        const periodIds = Array.from({ length: 30 }, (_, index) => `p${index}`);
        for (let trial = 0; trial < 40; trial += 1) {
            const randomGrid = (density: number) => grid(
                Object.fromEntries(ids.map(id => [id, periodIds.map(() => (random() < density ? 'x' : '.')).join('')])),
                ids,
                periodIds,
            );
            const targetGrid = randomGrid(0.3);
            const covariates = [randomGrid(0.9), randomGrid(0.85)];
            const span = observedSpan(toCoverage(periodIds, targetGrid))!;
            const [first, last] = [periodIds.indexOf(span.start), periodIds.indexOf(span.end)];
            let bestArea = 0;
            for (let start = first; start <= last; start += 1) {
                for (let end = start; end <= last; end += 1) {
                    const count = unitsCompleteOver(periodIds, ids, covariates, periodIds[start], periodIds[end]).length;
                    bestArea = Math.max(bestArea, count * (end - start + 1));
                }
            }
            const suggestion = suggestRange(periodIds, targetGrid, covariates);
            expect((suggestion?.orgUnitIds.length ?? 0) * (suggestion?.length ?? 0)).toBe(bestArea);
        }
    });
});

describe('missingCovariates', () => {
    it('names the covariates a unit lacks somewhere in the range', () => {
        const rain = grid({ d: 'xxxxxx' });
        const temperature = grid({ d: 'xx.xxx' });
        expect(missingCovariates(periods, 'd', [rain, temperature], '202401', '202406')).toEqual([1]);
        expect(missingCovariates(periods, 'd', [rain, temperature], '202404', '202406')).toEqual([]);
    });
});

describe('getLookbackPeriods', () => {
    const settings = { calendar: 'gregory' as const, today: '2026-03-15' };

    it('runs from the start of the first year to the last completed period', () => {
        expect(getLookbackPeriods('YEAR', 2, settings)).toEqual(['2024', '2025']);
        const months = getLookbackPeriods('MONTH', 1, settings);
        expect(months[0]).toBe('202501');
        expect(months.at(-1)).toBe('202602');
        expect(months).toHaveLength(14);
    });

    it('generates weekly ids', () => {
        const weeks = getLookbackPeriods('WEEK', 1, settings);
        expect(weeks.at(-1)).toBe('2026W10');
        expect(weeks.every(week => /^\d{4}W\d{1,2}$/.test(week))).toBe(true);
    });
});
