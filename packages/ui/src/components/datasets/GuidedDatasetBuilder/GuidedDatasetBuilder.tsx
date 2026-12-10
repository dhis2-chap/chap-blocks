import { useMemo, useState, type ReactNode } from 'react';
import i18n from '@dhis2/d2-i18n';
import {
    Button,
    ButtonStrip,
    Checkbox,
    CircularLoader,
    IconAdd16,
    IconDelete16,
    InputField,
    NoticeBox,
    Tag,
} from '@dhis2/ui';
import { comparePeriodIds, DEFAULT_DHIS2_CALENDAR, type Dhis2Calendar } from '@chap-blocks/core';
import { PeriodRangeField } from '../../../ui/PeriodPicker/PeriodRangeField';
import { getPeriodNameFromId } from '../../../utils/Time';
import { CoverageStrip } from './CoverageStrip';
import { DataItemPicker } from './DataItemPicker';
import { getLookbackPeriods } from './periods';
import {
    completeRuns,
    isStaticCovariateName,
    missingCovariates,
    observedSpan,
    recommendLevel,
    recommendPeriodType,
    suggestRange,
    summarizeLevel,
    toCoverage,
    unitsCompleteOver,
    type LevelSummary,
    type PeriodCoverage,
    type PeriodRun,
    type PeriodTypeSummary,
} from './profile';
import type {
    DataItem,
    GuidedDatasetSource,
    GuidedDatasetDefinition,
    GuidedPeriodType,
    OrgUnitLevel,
    Reporting,
} from './types';
import { useKeyedRequests, type RequestState } from './useKeyedRequests';
import styles from './GuidedDatasetBuilder.module.css';

export type GuidedDatasetBuilderProps = {
    source: GuidedDatasetSource;
    calendar?: Dhis2Calendar;
    locale?: string;
    timeZone?: string;
    /** Today as YYYY-MM-DD in the calendar; for reproducible demos and tests. */
    today?: string;
    /** How many years back to look for data. */
    lookbackYears?: number;
    /** The fewest periods a suggested range may have, per period type: e.g. what an evaluation needs. */
    minPeriods?: Partial<Record<GuidedPeriodType, number>>;
    /** Covariates that are not checked for completeness. Defaults to `population`. */
    isStaticCovariate?: (name: string) => boolean;
    /** Column names offered as one-click covariates, e.g. the ones configured models read. */
    suggestedCovariateNames?: string[];
    defaultTargetName?: string;
    submitLabel?: string;
    isSubmitting?: boolean;
    disabled?: boolean;
    onSubmit: (definition: GuidedDatasetDefinition) => void;
};

type Step = 'target' | 'orgUnits' | 'covariates' | 'review';
type CovariateRow = { key: number; name: string; dataItem?: DataItem };
type TargetProfile = { levels: LevelSummary[]; periodTypes: PeriodTypeSummary[] };

const STEPS: { id: Step; label: string }[] = [
    { id: 'target', label: i18n.t('Target') },
    { id: 'orgUnits', label: i18n.t('Org units and periods') },
    { id: 'covariates', label: i18n.t('Covariates') },
    { id: 'review', label: i18n.t('Period range') },
];

const LEFT_OUT_SHOWN = 12;
const PERIOD_TYPE_LABELS: Record<GuidedPeriodType, string> = { WEEK: i18n.t('Weekly'), MONTH: i18n.t('Monthly') };
const DHIS2_PERIOD_TYPES = { WEEK: 'WEEKLY', MONTH: 'MONTHLY' } as const;

const percent = (fraction: number) => fraction.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0 });
const periodName = (period: string) => getPeriodNameFromId(period, 'short');
const describeRun = (run: PeriodRun) => i18n.t('{{start}} to {{end}}', { start: periodName(run.start), end: periodName(run.end) });
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const RequestFailure = ({ title, error, onRetry }: { title: string; error: unknown; onRetry: () => void }) => (
    <NoticeBox error title={title}>
        {errorMessage(error)}
        <ButtonStrip className={styles.noticeActions}>
            <Button small onClick={onRetry}>{i18n.t('Try again')}</Button>
        </ButtonStrip>
    </NoticeBox>
);

const Loading = ({ children }: { children: ReactNode }) => (
    <div className={styles.loading}><CircularLoader small /><span>{children}</span></div>
);

/** What a covariate's coverage says, in one sentence. */
const describeCompleteness = (coverage: PeriodCoverage[], targetSpan: PeriodRun | undefined) => {
    const runs = completeRuns(coverage);
    if (!runs.length) {
        if (!observedSpan(coverage)) return i18n.t('No values for these org units and periods.');
        const best = coverage.reduce((most, entry) => (entry.reporting > most.reporting ? entry : most));
        return i18n.t('Never complete: at most {{reporting}} org units ({{share}}) have a value in any one period.', {
            reporting: best.reporting,
            share: percent(best.fraction),
        });
    }
    const longest = runs.reduce((best, run) => (run.length >= best.length ? run : best));
    const covers = !!targetSpan && runs.some(run => (
        coverage.findIndex(entry => entry.period === run.start) <= coverage.findIndex(entry => entry.period === targetSpan.start)
        && coverage.findIndex(entry => entry.period === run.end) >= coverage.findIndex(entry => entry.period === targetSpan.end)
    ));
    const range = runs.length === 1
        ? i18n.t('Complete from {{range}}.', { range: describeRun(longest) })
        : i18n.t('Complete in {{count}} stretches; the longest is {{range}}.', { count: runs.length, range: describeRun(longest) });
    return covers ? `${range} ${i18n.t('Covers every target observation.')}` : range;
};

/** How many org units a covariate is complete for over the target's observations. */
const describeUnitCompleteness = (periods: string[], data: Reporting, targetSpan: PeriodRun | undefined) => {
    if (!targetSpan) return undefined;
    const complete = unitsCompleteOver(periods, data.orgUnits.map(orgUnit => orgUnit.id), [data], targetSpan.start, targetSpan.end).length;
    return i18n.t('{{complete}} of {{total}} org units have a value in every period the target has values.', {
        complete,
        total: data.orgUnits.length,
    });
};

/**
 * A guided way to define a dataset from DHIS2: choose the target, then a level and period type
 * informed by where the target has data, then covariates with their completeness, and finally a
 * period range suggested from where the target and every covariate overlap.
 */
export const GuidedDatasetBuilder = ({
    source,
    calendar = DEFAULT_DHIS2_CALENDAR,
    locale,
    timeZone,
    today,
    lookbackYears = 10,
    minPeriods = {},
    isStaticCovariate = isStaticCovariateName,
    suggestedCovariateNames = [],
    defaultTargetName = 'disease_cases',
    submitLabel = i18n.t('Create dataset'),
    isSubmitting,
    disabled,
    onSubmit,
}: GuidedDatasetBuilderProps) => {
    const { read, retry } = useKeyedRequests();
    const [step, setStep] = useState<Step>('target');
    const [targetName, setTargetName] = useState(defaultTargetName);
    const [targetItem, setTargetItem] = useState<DataItem>();
    const [chosenLevel, setChosenLevel] = useState<number>();
    const [chosenPeriodType, setChosenPeriodType] = useState<GuidedPeriodType>();
    const [covariates, setCovariates] = useState<CovariateRow[]>([]);
    const [nextKey, setNextKey] = useState(1);
    const [name, setName] = useState('');
    const [rangeOverride, setRangeOverride] = useState<{ from?: string; to?: string }>({});
    const [leaveOutOrgUnits, setLeaveOutOrgUnits] = useState(true);

    const periods = useMemo(() => {
        const settings = { calendar, locale, timeZone, today };
        return {
            YEAR: getLookbackPeriods('YEAR', lookbackYears, settings),
            MONTH: getLookbackPeriods('MONTH', lookbackYears, settings),
            WEEK: getLookbackPeriods('WEEK', lookbackYears, settings),
        };
    }, [calendar, locale, timeZone, today, lookbackYears]);

    const levelsRequest = { key: 'levels', load: () => source.getOrgUnitLevels() };
    const levels = read<OrgUnitLevel[]>(levelsRequest);

    const profileRequest = targetItem && levels?.status === 'success' && levels.data.length
        ? {
                key: `profile:${targetItem.id}`,
                load: async (): Promise<TargetProfile> => {
                    const count = (level: number, periodIds: string[]) => source.getReporting({ dataItemId: targetItem.id, level, periods: periodIds });
                    const [levelSummaries, periodTypes] = await Promise.all([
                        Promise.all(levels.data.map(async level => summarizeLevel(level, periods.YEAR, await count(level.level, periods.YEAR)))),
                        // The top level aggregates everything below it, so it shows every period type the data has.
                        Promise.all((['MONTH', 'WEEK'] as const).map(async (periodType) => {
                            const coverage = toCoverage(periods[periodType], await count(levels.data[0].level, periods[periodType]));
                            return { periodType, coverage, span: observedSpan(coverage) };
                        })),
                    ]);
                    return { levels: levelSummaries, periodTypes };
                },
            }
        : undefined;
    const profile = read<TargetProfile>(profileRequest);

    const level = chosenLevel ?? (profile?.data && recommendLevel(profile.data.levels));
    const periodType = chosenPeriodType ?? (profile?.data && recommendPeriodType(profile.data.periodTypes));
    const levelSummary = profile?.data?.levels.find(summary => summary.level.level === level);

    const reportingRequest = (item: DataItem | undefined) => (item && level !== undefined && periodType
        ? {
                key: `reporting:${item.id}:${level}:${periodType}`,
                load: () => source.getReporting({ dataItemId: item.id, level, periods: periods[periodType] }),
            }
        : undefined);
    const levelPeriods = periodType ? periods[periodType] : [];
    const targetReporting = read<Reporting>(reportingRequest(targetItem));
    const targetCoverage = targetReporting?.data && toCoverage(levelPeriods, targetReporting.data);
    const targetSpan = targetCoverage && observedSpan(targetCoverage);
    const allOrgUnits = targetReporting?.data?.orgUnits ?? [];

    const checkedCovariates = covariates.filter(row => row.dataItem && !isStaticCovariate(row.name));
    const covariateReporting = new Map<number, RequestState<Reporting> | undefined>(
        checkedCovariates.map(row => [row.key, read<Reporting>(reportingRequest(row.dataItem))]),
    );
    const checkedReporting = checkedCovariates.map(row => covariateReporting.get(row.key)?.data);
    const isCoverageReady = !!targetReporting?.data && checkedReporting.every(Boolean);
    const minLength = periodType ? minPeriods[periodType] ?? 1 : 1;
    const suggestion = useMemo(
        () => (isCoverageReady
            ? suggestRange(levelPeriods, targetReporting!.data!, checkedReporting as Reporting[], { keepAllOrgUnits: !leaveOutOrgUnits, minLength })
            : undefined),
        // The request cache keeps one object per response, so their identities say when the data changed.
        [isCoverageReady, levelPeriods, targetReporting?.data, ...checkedReporting, leaveOutOrgUnits, minLength],
    );
    const fromPeriodId = rangeOverride.from ?? suggestion?.start;
    const toPeriodId = rangeOverride.to ?? suggestion?.end;
    const isRangeReversed = !!fromPeriodId && !!toPeriodId && comparePeriodIds({ a: fromPeriodId, b: toPeriodId, calendar, locale }) > 0;
    const isCustomRange = !!rangeOverride.from || !!rangeOverride.to;
    // A range picked by hand keeps the units complete over it; otherwise the suggestion's units.
    const includedIds = useMemo(() => {
        if (!leaveOutOrgUnits) return allOrgUnits.map(orgUnit => orgUnit.id);
        if (!isCustomRange) return suggestion?.orgUnitIds ?? [];
        if (!isCoverageReady || !fromPeriodId || !toPeriodId || isRangeReversed) return [];
        return unitsCompleteOver(levelPeriods, allOrgUnits.map(orgUnit => orgUnit.id), checkedReporting as Reporting[], fromPeriodId, toPeriodId);
    }, [leaveOutOrgUnits, isCustomRange, suggestion, isCoverageReady, fromPeriodId, toPeriodId, isRangeReversed, allOrgUnits, ...checkedReporting]);
    const includedOrgUnits = allOrgUnits.filter(orgUnit => includedIds.includes(orgUnit.id));
    const leftOutOrgUnits = allOrgUnits.filter(orgUnit => !includedIds.includes(orgUnit.id));
    const rangeLength = fromPeriodId && toPeriodId && !isRangeReversed
        ? levelPeriods.indexOf(toPeriodId) - levelPeriods.indexOf(fromPeriodId) + 1
        : undefined;

    const columnNames = [targetName, ...covariates.map(row => row.name)].map(column => column.trim());
    const duplicateNames = new Set(columnNames.filter((column, index) => column && columnNames.indexOf(column) !== index));
    const isTargetValid = !!targetItem && !!targetName.trim();
    const isOrgUnitsValid = isTargetValid && level !== undefined && !!periodType && !!targetSpan;
    const isCovariatesValid = isOrgUnitsValid && !duplicateNames.size
        && covariates.every(row => row.name.trim() && row.dataItem);
    const canSubmit = isCovariatesValid && !!name.trim() && !!fromPeriodId && !!toPeriodId && !isRangeReversed && includedOrgUnits.length > 0;
    const canEnter: Record<Step, boolean> = {
        target: true,
        orgUnits: isTargetValid,
        covariates: isOrgUnitsValid,
        review: isCovariatesValid,
    };
    const stepIndex = STEPS.findIndex(entry => entry.id === step);
    const nextStep = STEPS[stepIndex + 1]?.id;

    const changeTarget = (item: DataItem | undefined) => {
        setTargetItem(item);
        setChosenLevel(undefined);
        setChosenPeriodType(undefined);
        setRangeOverride({});
    };
    const addCovariate = (covariateName = '') => {
        setCovariates(rows => [...rows, { key: nextKey, name: covariateName }]);
        setNextKey(key => key + 1);
    };
    const updateCovariate = (key: number, change: Partial<CovariateRow>) => {
        setCovariates(rows => rows.map(row => (row.key === key ? { ...row, ...change } : row)));
        setRangeOverride({});
    };
    const submit = () => {
        if (!canSubmit || !levelSummary) return;
        onSubmit({
            name: name.trim(),
            periodType: periodType!,
            orgUnitLevel: levelSummary.level,
            orgUnits: includedOrgUnits,
            isWholeLevel: includedOrgUnits.length === allOrgUnits.length,
            fromPeriodId: fromPeriodId!,
            toPeriodId: toPeriodId!,
            target: { name: targetName.trim(), dataItem: targetItem! },
            covariates: covariates.map(row => ({ name: row.name.trim(), dataItem: row.dataItem! })),
        });
    };

    const renderTargetStep = () => (
        <section className={styles.step}>
            <p className={styles.lead}>
                {i18n.t('Choose the data models should predict. The next step shows where and how often it is reported.')}
            </p>
            <DataItemPicker label={i18n.t('Target data item')} value={targetItem} search={source.searchDataItems} onChange={changeTarget} disabled={disabled} />
            <InputField
                label={i18n.t('Column name')}
                helpText={i18n.t('The name models read this column by.')}
                value={targetName}
                disabled={disabled}
                error={duplicateNames.has(targetName.trim())}
                validationText={duplicateNames.has(targetName.trim()) ? i18n.t('Another column has this name') : undefined}
                onChange={({ value }) => setTargetName(value ?? '')}
            />
        </section>
    );

    const renderOrgUnitsStep = () => {
        if (levels?.status === 'error') {
            return <RequestFailure title={i18n.t('Could not load org unit levels')} error={levels.error} onRetry={() => retry(levelsRequest.key)} />;
        }
        if (profile?.status === 'error') {
            return <RequestFailure title={i18n.t('Could not profile the target')} error={profile.error} onRetry={() => retry(profileRequest!.key)} />;
        }
        if (!profile?.data) {
            return <Loading>{i18n.t('Looking at where and when {{item}} is reported…', { item: targetItem?.displayName })}</Loading>;
        }
        const recommendedLevel = recommendLevel(profile.data.levels);
        const recommendedPeriodType = recommendPeriodType(profile.data.periodTypes);
        if (recommendedLevel === undefined || !recommendedPeriodType) {
            return (
                <NoticeBox warning title={i18n.t('No values found')}>
                    {i18n.t('{{item}} has no values in the last {{years}} years for the org units you can see. Choose another target.', {
                        item: targetItem?.displayName,
                        years: lookbackYears,
                    })}
                </NoticeBox>
            );
        }
        return (
            <section className={styles.step}>
                <div className={styles.group}>
                    <h3 className={styles.heading}>{i18n.t('Org unit level')}</h3>
                    <p className={styles.help}>
                        {i18n.t('The dataset has every org unit at one level. Values entered at a level are summed into the levels above, so pick the most detailed level where most org units report.')}
                    </p>
                    <table className={styles.levels}>
                        <thead>
                            <tr>
                                <th scope="col">{i18n.t('Level')}</th>
                                <th scope="col" className={styles.numeric}>{i18n.t('Org units')}</th>
                                <th scope="col" className={styles.numeric}>{i18n.t('Reporting')}</th>
                                <th scope="col">{i18n.t('Share reporting by year')}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {profile.data.levels.map(summary => (
                                <tr key={summary.level.level} className={summary.level.level === level ? styles.selectedRow : undefined}>
                                    <td>
                                        <label className={styles.choice}>
                                            <input
                                                type="radio"
                                                name="dataset-builder-level"
                                                checked={summary.level.level === level}
                                                disabled={disabled || summary.bestFraction === 0}
                                                onChange={() => {
                                                    setChosenLevel(summary.level.level);
                                                    setRangeOverride({});
                                                }}
                                            />
                                            <span>{summary.level.name}</span>
                                            {summary.level.level === recommendedLevel && <Tag positive>{i18n.t('Recommended')}</Tag>}
                                        </label>
                                    </td>
                                    <td className={styles.numeric}>{summary.orgUnitCount.toLocaleString()}</td>
                                    <td className={styles.numeric}>
                                        {summary.bestFraction ? percent(summary.bestFraction) : i18n.t('No data')}
                                    </td>
                                    <td className={styles.sparkCell}><CoverageStrip compact coverage={summary.coverage} /></td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p className={styles.help}>{i18n.t('Reporting: the share of org units with any value in their best year.')}</p>
                </div>

                <div className={styles.group}>
                    <h3 className={styles.heading}>{i18n.t('Period type')}</h3>
                    <div className={styles.periodTypes}>
                        {profile.data.periodTypes.map(summary => (
                            <label key={summary.periodType} className={summary.periodType === periodType ? `${styles.periodType} ${styles.selected}` : styles.periodType}>
                                <span className={styles.choice}>
                                    <input
                                        type="radio"
                                        name="dataset-builder-period-type"
                                        checked={summary.periodType === periodType}
                                        disabled={disabled || !summary.span}
                                        onChange={() => {
                                            setChosenPeriodType(summary.periodType);
                                            setRangeOverride({});
                                        }}
                                    />
                                    <strong>{PERIOD_TYPE_LABELS[summary.periodType]}</strong>
                                    {summary.periodType === recommendedPeriodType && <Tag positive>{i18n.t('Recommended')}</Tag>}
                                </span>
                                <span className={styles.help}>
                                    {summary.span
                                        ? i18n.t('Values from {{range}}', { range: describeRun(summary.span) })
                                        : summary.periodType === 'WEEK'
                                            ? i18n.t('No weekly values. Data reported monthly cannot be split into weeks.')
                                            : i18n.t('No monthly values')}
                                </span>
                            </label>
                        ))}
                    </div>
                </div>

                <div className={styles.group}>
                    <h3 className={styles.heading}>
                        {i18n.t('Coverage over time')}
                    </h3>
                    {levelSummary && periodType && (
                        <p className={styles.help}>
                            {i18n.t('Share of the {{count}} org units at {{level}} with a value, per {{period}}. Dark bars are complete.', {
                                count: levelSummary.orgUnitCount,
                                level: levelSummary.level.name,
                                period: periodType === 'WEEK' ? i18n.t('week') : i18n.t('month'),
                            })}
                        </p>
                    )}
                    {targetReporting?.status === 'error' && (
                        <RequestFailure title={i18n.t('Could not load coverage')} error={targetReporting.error} onRetry={() => retry(reportingRequest(targetItem)!.key)} />
                    )}
                    {targetReporting?.status === 'loading' && <Loading>{i18n.t('Loading coverage…')}</Loading>}
                    {targetCoverage && <CoverageStrip coverage={targetCoverage} />}
                    {targetCoverage && !targetSpan && (
                        <NoticeBox warning title={i18n.t('No values at this level and period type')}>
                            {i18n.t('Choose another level or period type.')}
                        </NoticeBox>
                    )}
                </div>
            </section>
        );
    };

    const renderCovariate = (row: CovariateRow) => {
        const nameError = !row.name.trim() ? i18n.t('Give the column a name') : duplicateNames.has(row.name.trim()) ? i18n.t('Another column has this name') : undefined;
        const reporting = covariateReporting.get(row.key);
        const coverage = reporting?.data && toCoverage(levelPeriods, reporting.data);
        return (
            <li key={row.key} className={styles.covariate}>
                <div className={styles.covariateFields}>
                    <InputField
                        label={i18n.t('Column name')}
                        value={row.name}
                        disabled={disabled}
                        error={!!nameError && !!row.dataItem}
                        validationText={row.dataItem ? nameError : undefined}
                        onChange={({ value }) => updateCovariate(row.key, { name: value ?? '' })}
                    />
                    <DataItemPicker
                        label={i18n.t('Data item')}
                        value={row.dataItem}
                        search={source.searchDataItems}
                        disabled={disabled}
                        onChange={dataItem => updateCovariate(row.key, { dataItem })}
                    />
                    <Button
                        small
                        secondary
                        icon={<IconDelete16 />}
                        disabled={disabled}
                        onClick={() => {
                            setCovariates(rows => rows.filter(other => other.key !== row.key));
                            setRangeOverride({});
                        }}
                    >
                        {i18n.t('Remove')}
                    </Button>
                </div>
                {row.dataItem && isStaticCovariate(row.name) && (
                    <p className={styles.help}>{i18n.t('Not checked for completeness: population is usually reported once a year.')}</p>
                )}
                {reporting?.status === 'loading' && <Loading>{i18n.t('Checking completeness…')}</Loading>}
                {reporting?.status === 'error' && (
                    <RequestFailure title={i18n.t('Could not check completeness')} error={reporting.error} onRetry={() => retry(reportingRequest(row.dataItem)!.key)} />
                )}
                {coverage && reporting?.data && (
                    <div className={styles.completeness}>
                        <CoverageStrip coverage={coverage} highlight={targetSpan} />
                        <p className={styles.help}>
                            {describeCompleteness(coverage, targetSpan)}
                            {' '}
                            {describeUnitCompleteness(levelPeriods, reporting.data, targetSpan)}
                        </p>
                    </div>
                )}
            </li>
        );
    };

    const renderCovariatesStep = () => {
        const unused = suggestedCovariateNames.filter(suggested => !columnNames.includes(suggested));
        return (
            <section className={styles.step}>
                <p className={styles.lead}>
                    {i18n.t('Add the data models use to explain the target. Each covariate shows the periods where every org unit has a value; the dark line under it marks where the target has values.')}
                </p>
                {covariates.length > 0 && <ul className={styles.covariates}>{covariates.map(renderCovariate)}</ul>}
                <div className={styles.addCovariates}>
                    <Button small icon={<IconAdd16 />} disabled={disabled} onClick={() => addCovariate()}>{i18n.t('Add covariate')}</Button>
                    {unused.map(suggested => (
                        <Button key={suggested} small secondary disabled={disabled} onClick={() => addCovariate(suggested)}>{suggested}</Button>
                    ))}
                </div>
            </section>
        );
    };

    const renderReviewStep = () => {
        const dhis2PeriodType = periodType ? DHIS2_PERIOD_TYPES[periodType] : undefined;
        const lastPeriod = periodType ? periods[periodType].at(-1) : undefined;
        return (
            <section className={styles.step}>
                <InputField
                    label={i18n.t('Dataset name')}
                    value={name}
                    placeholder={i18n.t('EWARS data 2016–2024')}
                    disabled={disabled}
                    onChange={({ value }) => setName(value ?? '')}
                />

                <div className={styles.group}>
                    <h3 className={styles.heading}>{i18n.t('Suggested period range')}</h3>
                    {!isCoverageReady && <Loading>{i18n.t('Waiting for covariate completeness…')}</Loading>}
                    {isCoverageReady && (
                        <ul className={styles.reasons}>
                            {targetSpan && (
                                <li>{i18n.t('{{column}} has values from {{range}}.', { column: targetName, range: describeRun(targetSpan) })}</li>
                            )}
                            {covariates.map(row => (
                                <li key={row.key}>
                                    <strong>{row.name}</strong>
                                    {': '}
                                    {isStaticCovariate(row.name)
                                        ? i18n.t('not checked.')
                                        : describeCompleteness(toCoverage(levelPeriods, covariateReporting.get(row.key)!.data!), targetSpan)}
                                </li>
                            ))}
                        </ul>
                    )}
                    {isCoverageReady && checkedCovariates.length > 0 && (
                        <Checkbox
                            label={i18n.t('Leave out org units that would shorten the range')}
                            checked={leaveOutOrgUnits}
                            disabled={disabled}
                            onChange={({ checked }) => setLeaveOutOrgUnits(checked)}
                        />
                    )}
                    {isCoverageReady && suggestion && (
                        <NoticeBox
                            title={i18n.t('Suggested: {{range}}, {{periods}} periods × {{units}} of {{total}} org units', {
                                range: describeRun(suggestion),
                                periods: suggestion.length,
                                units: suggestion.orgUnitIds.length,
                                total: allOrgUnits.length,
                            })}
                        >
                            {!checkedCovariates.length
                                ? i18n.t('From the first to the last target value.')
                                : leaveOutOrgUnits
                                    ? i18n.t('Within the target values, the range and org units with the most org-unit periods where every covariate has a value.')
                                    : i18n.t('The longest stretch within the target values where every covariate has a value for every org unit.')}
                            {minLength > 1 && ` ${i18n.t('At least {{count}} periods, enough to evaluate.', { count: minLength })}`}
                        </NoticeBox>
                    )}
                    {isCoverageReady && !suggestion && (
                        <NoticeBox warning title={i18n.t('No range found')}>
                            {leaveOutOrgUnits
                                ? i18n.t('No org unit has every covariate for {{count}} periods in a row within the target values. Choose the range yourself, or remove or replace a covariate.', { count: minLength })
                                : i18n.t('No stretch of at least {{count}} periods within the target values has every covariate for every org unit. Leave out org units, choose the range yourself, or remove or replace a covariate.', { count: minLength })}
                        </NoticeBox>
                    )}
                    {targetCoverage && (
                        <CoverageStrip
                            coverage={targetCoverage}
                            highlight={fromPeriodId && toPeriodId && !isRangeReversed ? { start: fromPeriodId, end: toPeriodId } : undefined}
                        />
                    )}
                </div>

                {dhis2PeriodType && (
                    <div className={styles.group}>
                        <PeriodRangeField
                            periodType={dhis2PeriodType}
                            calendar={calendar}
                            locale={locale}
                            fromValue={fromPeriodId ?? null}
                            toValue={toPeriodId ?? null}
                            maxPeriodId={lastPeriod}
                            disabled={disabled}
                            toError={isRangeReversed ? i18n.t('End period must be after start period') : undefined}
                            onFromChange={period => setRangeOverride(range => ({ ...range, from: period.id }))}
                            onToChange={period => setRangeOverride(range => ({ ...range, to: period.id }))}
                        />
                        {rangeLength !== undefined && rangeLength < minLength && (
                            <NoticeBox warning title={i18n.t('Too short to evaluate')}>
                                {i18n.t('This range has {{count}} periods; an evaluation needs at least {{minimum}}.', { count: rangeLength, minimum: minLength })}
                            </NoticeBox>
                        )}
                        {isCustomRange && suggestion && (
                            <ButtonStrip>
                                <Button small secondary onClick={() => setRangeOverride({})}>{i18n.t('Use suggested range')}</Button>
                            </ButtonStrip>
                        )}
                    </div>
                )}

                {levelSummary && periodType && (
                    <dl className={styles.summary}>
                        <dt>{i18n.t('Org units')}</dt>
                        <dd>
                            {leftOutOrgUnits.length
                                ? i18n.t('{{count}} of {{total}} at {{level}}', { count: includedOrgUnits.length, total: allOrgUnits.length, level: levelSummary.level.name })
                                : i18n.t('All {{count}} at {{level}}', { count: allOrgUnits.length, level: levelSummary.level.name })}
                        </dd>
                        {leftOutOrgUnits.length > 0 && fromPeriodId && toPeriodId && !isRangeReversed && (
                            <>
                                <dt>{i18n.t('Left out')}</dt>
                                <dd>
                                    <ul className={styles.leftOut}>
                                        {leftOutOrgUnits.slice(0, LEFT_OUT_SHOWN).map((orgUnit) => {
                                            const missing = missingCovariates(levelPeriods, orgUnit.id, checkedReporting as Reporting[], fromPeriodId, toPeriodId)
                                                .map(index => checkedCovariates[index].name);
                                            return (
                                                <li key={orgUnit.id}>
                                                    {orgUnit.name}
                                                    <span className={styles.muted}>{` · ${i18n.t('missing {{columns}}', { columns: missing.join(', ') })}`}</span>
                                                </li>
                                            );
                                        })}
                                    </ul>
                                    {leftOutOrgUnits.length > LEFT_OUT_SHOWN && (
                                        <span className={styles.muted}>{i18n.t('and {{count}} more', { count: leftOutOrgUnits.length - LEFT_OUT_SHOWN })}</span>
                                    )}
                                </dd>
                            </>
                        )}
                        <dt>{i18n.t('Period type')}</dt>
                        <dd>{PERIOD_TYPE_LABELS[periodType]}</dd>
                        <dt>{i18n.t('Target')}</dt>
                        <dd>{`${targetName} ← ${targetItem?.displayName}`}</dd>
                        {covariates.map(row => [
                            <dt key={`${row.key}-name`}>{i18n.t('Covariate')}</dt>,
                            <dd key={`${row.key}-item`}>{`${row.name} ← ${row.dataItem?.displayName}`}</dd>,
                        ])}
                    </dl>
                )}
            </section>
        );
    };

    return (
        <div className={styles.builder}>
            <ol className={styles.steps}>
                {STEPS.map((entry, index) => (
                    <li key={entry.id}>
                        <button
                            type="button"
                            className={entry.id === step ? `${styles.stepButton} ${styles.current}` : styles.stepButton}
                            aria-current={entry.id === step ? 'step' : undefined}
                            disabled={!canEnter[entry.id] || STEPS.slice(0, index).some(previous => !canEnter[previous.id])}
                            onClick={() => setStep(entry.id)}
                        >
                            <span className={styles.stepNumber}>{index + 1}</span>
                            {entry.label}
                        </button>
                    </li>
                ))}
            </ol>

            {step === 'target' && renderTargetStep()}
            {step === 'orgUnits' && renderOrgUnitsStep()}
            {step === 'covariates' && renderCovariatesStep()}
            {step === 'review' && renderReviewStep()}

            <ButtonStrip end className={styles.actions}>
                {stepIndex > 0 && (
                    <Button secondary disabled={isSubmitting} onClick={() => setStep(STEPS[stepIndex - 1].id)}>{i18n.t('Back')}</Button>
                )}
                {nextStep
                    ? <Button primary disabled={!canEnter[nextStep]} onClick={() => setStep(nextStep)}>{i18n.t('Next')}</Button>
                    : <Button primary loading={isSubmitting} disabled={disabled || isSubmitting || !canSubmit} onClick={submit}>{submitLabel}</Button>}
            </ButtonStrip>
        </div>
    );
};
