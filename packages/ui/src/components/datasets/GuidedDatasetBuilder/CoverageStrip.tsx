import { useState, type MouseEvent } from 'react';
import i18n from '@dhis2/d2-i18n';
import { getPeriodNameFromId } from '../../../utils/Time';
import { isComplete, observedSpan, type PeriodCoverage } from './profile';
import styles from './CoverageStrip.module.css';

export type CoverageStripProps = {
    coverage: PeriodCoverage[];
    /** Mark this stretch under the bars, e.g. the target's observations or the chosen range. */
    highlight?: { start: string; end: string };
    /** Share of units a period needs to count as complete. */
    threshold?: number;
    /** Leave out the year labels, for small inline strips. */
    compact?: boolean;
    /** What a bar counts, for the tooltip. */
    unitLabel?: string;
};

const percent = (fraction: number) => fraction.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0 });

const yearTicks = (coverage: PeriodCoverage[]) => {
    const firsts = coverage
        .map((entry, index) => ({ year: entry.period.slice(0, 4), index }))
        .filter((entry, index, all) => index === 0 || entry.year !== all[index - 1].year)
        // A first year with only a period or two (e.g. week 53) would print over the next label.
        .filter((entry, index, all) => !all[index + 1] || all[index + 1].index - entry.index >= coverage.length / 50);
    const step = Math.ceil(firsts.length / 12);
    return firsts.filter((_, index) => index % step === 0);
};

/** Share of organisation units with a value, one bar per period. Full bars are complete periods. */
export const CoverageStrip = ({ coverage, highlight, threshold = 1, compact, unitLabel = i18n.t('org units') }: CoverageStripProps) => {
    const [hovered, setHovered] = useState<number>();
    if (!coverage.length) return null;
    const span = observedSpan(coverage);
    const completeCount = coverage.filter(entry => isComplete(entry, threshold)).length;
    const summary = span
        ? i18n.t('Values from {{start}} to {{end}}; {{complete}} of {{total}} periods complete', {
                start: getPeriodNameFromId(span.start, 'short'),
                end: getPeriodNameFromId(span.end, 'short'),
                complete: completeCount,
                total: coverage.length,
            })
        : i18n.t('No values');
    const highlightStart = highlight ? coverage.findIndex(entry => entry.period === highlight.start) : -1;
    const highlightEnd = highlight ? coverage.findIndex(entry => entry.period === highlight.end) : -1;
    const width = 100 / coverage.length;
    const onMove = (event: MouseEvent<HTMLDivElement>) => {
        const box = event.currentTarget.getBoundingClientRect();
        const index = Math.floor(((event.clientX - box.left) / box.width) * coverage.length);
        setHovered(Math.max(0, Math.min(coverage.length - 1, index)));
    };
    const hoveredEntry = hovered === undefined ? undefined : coverage[hovered];

    return (
        <figure className={compact ? `${styles.strip} ${styles.compact}` : styles.strip}>
            <div
                className={styles.plot}
                role="img"
                aria-label={summary}
                onMouseMove={onMove}
                onMouseLeave={() => setHovered(undefined)}
            >
                {coverage.map((entry, index) => entry.reporting > 0 && (
                    <div
                        key={entry.period}
                        className={isComplete(entry, threshold) ? `${styles.bar} ${styles.complete}` : styles.bar}
                        style={{ left: `${index * width}%`, width: `${width}%`, height: `${Math.max(entry.fraction, 0.06) * 100}%` }}
                    />
                ))}
                {hoveredEntry && (
                    <>
                        <div className={styles.cursor} style={{ left: `${hovered! * width}%`, width: `${width}%` }} />
                        <div className={styles.tooltip} style={hovered! > coverage.length / 2 ? { right: `${100 - hovered! * width}%` } : { left: `${(hovered! + 1) * width}%` }}>
                            <strong>{getPeriodNameFromId(hoveredEntry.period, 'short')}</strong>
                            <span>
                                {i18n.t('{{reporting}} {{unitLabel}} ({{share}})', {
                                    reporting: hoveredEntry.reporting,
                                    unitLabel,
                                    share: percent(hoveredEntry.fraction),
                                })}
                            </span>
                        </div>
                    </>
                )}
            </div>
            {highlightStart >= 0 && highlightEnd >= highlightStart && (
                <div className={styles.track} aria-hidden>
                    <div
                        className={styles.highlight}
                        style={{ left: `${highlightStart * width}%`, width: `${(highlightEnd - highlightStart + 1) * width}%` }}
                    />
                </div>
            )}
            {!compact && (
                <div className={styles.axis} aria-hidden>
                    {yearTicks(coverage).map(tick => (
                        <span key={tick.year} style={{ left: `${tick.index * width}%` }}>{tick.year}</span>
                    ))}
                </div>
            )}
            {!compact && <figcaption className={styles.caption}>{summary}</figcaption>}
        </figure>
    );
};
