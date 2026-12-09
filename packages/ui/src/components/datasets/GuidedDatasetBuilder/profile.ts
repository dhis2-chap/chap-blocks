import type { GuidedPeriodType, OrgUnitLevel, Reporting } from './types';

export type PeriodCoverage = {
    period: string;
    /** Organisation units with a value in this period. */
    reporting: number;
    /** Share of the level's organisation units with a value, 0–1. */
    fraction: number;
};

export type PeriodRun = { start: string; end: string; length: number };

export type LevelSummary = {
    level: OrgUnitLevel;
    orgUnitCount: number;
    /** Coverage by year. */
    coverage: PeriodCoverage[];
    /** The highest share of organisation units reporting in any one year. */
    bestFraction: number;
    yearsWithData: number;
};

export type PeriodTypeSummary = {
    periodType: GuidedPeriodType;
    coverage: PeriodCoverage[];
    span?: PeriodRun;
};

/** One entry per requested period, in order, including periods nobody reported in. */
export const toCoverage = (periods: string[], data: Reporting): PeriodCoverage[] => periods.map((period) => {
    const reporting = data.reporting[period]?.length ?? 0;
    const total = data.orgUnits.length;
    return { period, reporting, fraction: total ? Math.min(1, reporting / total) : 0 };
});

/** From the first to the last period with any value, or undefined when there is none. */
export const observedSpan = (coverage: PeriodCoverage[]): PeriodRun | undefined => {
    const first = coverage.findIndex(entry => entry.reporting > 0);
    if (first < 0) return undefined;
    const last = coverage.length - 1 - [...coverage].reverse().findIndex(entry => entry.reporting > 0);
    return { start: coverage[first].period, end: coverage[last].period, length: last - first + 1 };
};

export const isComplete = (entry: PeriodCoverage, threshold = 1) => entry.reporting > 0 && entry.fraction >= threshold;

/** Contiguous stretches of periods that pass `isPeriodOk`, in order. */
const runsWhere = (periods: string[], isPeriodOk: (index: number) => boolean): PeriodRun[] => {
    const runs: PeriodRun[] = [];
    let start = -1;
    periods.forEach((period, index) => {
        if (isPeriodOk(index)) {
            if (start < 0) start = index;
            if (index === periods.length - 1 || !isPeriodOk(index + 1)) {
                runs.push({ start: periods[start], end: period, length: index - start + 1 });
                start = -1;
            }
        }
    });
    return runs;
};

/** Stretches where at least `threshold` of the organisation units have a value. */
export const completeRuns = (coverage: PeriodCoverage[], threshold = 1): PeriodRun[] => (
    runsWhere(coverage.map(entry => entry.period), index => isComplete(coverage[index], threshold))
);

export const summarizeLevel = (level: OrgUnitLevel, years: string[], data: Reporting): LevelSummary => {
    const coverage = toCoverage(years, data);
    return {
        level,
        orgUnitCount: data.orgUnits.length,
        coverage,
        bestFraction: Math.max(0, ...coverage.map(entry => entry.fraction)),
        yearsWithData: coverage.filter(entry => entry.reporting > 0).length,
    };
};

/**
 * The most detailed level where most organisation units report. Data entered at a level is
 * aggregated to the levels above it, so coverage drops sharply below the level it is entered at.
 * Falls back to the best-covered level, and is undefined when no level has data.
 */
export const recommendLevel = (summaries: LevelSummary[], minCoverage = 0.8): number | undefined => {
    const withData = summaries.filter(summary => summary.bestFraction > 0);
    if (!withData.length) return undefined;
    const covered = withData.filter(summary => summary.bestFraction >= minCoverage);
    if (covered.length) return Math.max(...covered.map(summary => summary.level.level));
    return [...withData].sort((a, b) => b.bestFraction - a.bestFraction || b.level.level - a.level.level)[0].level.level;
};

/**
 * Weekly when the data has weekly values, since it can still be aggregated to months later;
 * otherwise monthly. DHIS2 does not split monthly values into weeks, so monthly data has no weekly values.
 */
export const recommendPeriodType = (summaries: PeriodTypeSummary[]): GuidedPeriodType | undefined => (
    (['WEEK', 'MONTH'] as const).find(periodType => summaries.some(summary => summary.periodType === periodType && summary.span))
);

/** Per covariate and period, the organisation units with a value. */
const toPeriodSets = (periods: string[], covariates: Reporting[]) => (
    covariates.map(covariate => periods.map(period => new Set(covariate.reporting[period] ?? [])))
);

/** Organisation units with a value for every covariate in every period from `start` to `end`. */
export const unitsCompleteOver = (
    periods: string[],
    orgUnitIds: string[],
    covariates: Reporting[],
    start: string,
    end: string,
): string[] => {
    const from = periods.indexOf(start);
    const to = periods.indexOf(end);
    if (from < 0 || to < from) return [];
    const sets = toPeriodSets(periods.slice(from, to + 1), covariates);
    return orgUnitIds.filter(id => sets.every(byPeriod => byPeriod.every(units => units.has(id))));
};

/** Indexes of the covariates an organisation unit lacks a value for somewhere from `start` to `end`. */
export const missingCovariates = (
    periods: string[],
    orgUnitId: string,
    covariates: Reporting[],
    start: string,
    end: string,
): number[] => {
    const range = periods.slice(periods.indexOf(start), periods.indexOf(end) + 1);
    return covariates.flatMap((covariate, index) => (
        range.every(period => covariate.reporting[period]?.includes(orgUnitId)) ? [] : [index]
    ));
};

export type RangeSuggestion = PeriodRun & {
    /** From the first to the last observation of the target. */
    targetSpan: PeriodRun;
    /** Organisation units with a value for every covariate in every period of the range. */
    orgUnitIds: string[];
};

export type SuggestRangeOptions = {
    /** Leave out no organisation unit: only ranges where all of them are complete. */
    keepAllOrgUnits?: boolean;
    /** The fewest periods a range may have, e.g. what an evaluation needs. */
    minLength?: number;
};

/** The number of sorted values at or below `value`. */
const countAtOrBelow = (sorted: number[], value: number) => {
    let low = 0;
    let high = sorted.length;
    while (low < high) {
        const middle = (low + high) >> 1;
        if (sorted[middle] <= value) low = middle + 1;
        else high = middle;
    }
    return low;
};

/**
 * The range, between the target's first and last observation, with the most organisation-unit
 * periods: units complete for every covariate over the whole range, times its length. Units that
 * would cut the range short are left out. Ties go to the most recent range.
 *
 * For each end period, every unit's unbroken complete run gives the earliest start it covers; with
 * those starts sorted, each candidate start is scored in one pass. O(periods × units × log units).
 */
export const suggestRange = (
    periods: string[],
    target: Reporting,
    covariates: Reporting[],
    { keepAllOrgUnits = false, minLength = 1 }: SuggestRangeOptions = {},
): RangeSuggestion | undefined => {
    const targetSpan = observedSpan(toCoverage(periods, target));
    if (!targetSpan) return undefined;
    const first = periods.indexOf(targetSpan.start);
    const last = periods.indexOf(targetSpan.end);
    const orgUnitIds = target.orgUnits.map(orgUnit => orgUnit.id);
    const sets = toPeriodSets(periods, covariates);
    const runStarts = new Map<string, number>();
    let best: { start: number; end: number; area: number } | undefined;

    for (let end = first; end <= last; end += 1) {
        const starts: number[] = [];
        orgUnitIds.forEach((id) => {
            if (!sets.every(byPeriod => byPeriod[end].has(id))) {
                runStarts.delete(id);
                return;
            }
            if (!runStarts.has(id)) runStarts.set(id, end);
            starts.push(runStarts.get(id)!);
        });
        const latestStart = end - Math.max(1, minLength) + 1;
        if (!starts.length || latestStart < first) continue;
        starts.sort((a, b) => a - b);
        // A unit count holds from one unit's start to the next, so only those starts (and the latest allowed) can win.
        const candidates = new Set([...starts.filter(start => start <= latestStart), latestStart]);
        candidates.forEach((start) => {
            const count = countAtOrBelow(starts, start);
            if (!count || (keepAllOrgUnits && count < orgUnitIds.length)) return;
            const area = count * (end - start + 1);
            if (!best || area > best.area || (area === best.area && end > best.end)) best = { start, end, area };
        });
    }

    if (!best) return undefined;
    const start = periods[best.start];
    const end = periods[best.end];
    return {
        start,
        end,
        length: best.end - best.start + 1,
        targetSpan,
        orgUnitIds: unitsCompleteOver(periods, orgUnitIds, covariates, start, end),
    };
};

/** Population and similar yearly, slowly changing values are not checked for completeness. */
export const isStaticCovariateName = (name: string) => /^population$/i.test(name.trim());
