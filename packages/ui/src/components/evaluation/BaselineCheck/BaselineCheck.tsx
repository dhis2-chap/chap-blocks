import type { ReactNode } from 'react';
import cx from 'classnames';
import i18n from '@dhis2/d2-i18n';
import { IconCheckmarkCircle16, IconWarning16 } from '@dhis2/ui';
import { baselineCheckStatus, skillRatioBar, type BaselineCheckStatus } from './baselineCheckStatus';
import styles from './BaselineCheck.module.css';

// The "Does it beat a simple baseline?" check of the Modeling App's decision support setup (`ModelTrustCheck` in
// chap-frontend), as a block that takes the comparison through props: the host works out the comparison with the
// baseline model. The forecast part of `ModelTrustCheck` is left out. See UPSTREAM.md.

const percent = (value: number) => value.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0 });
const signedPercent = (value: number) => value.toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' });
const number = (value: number) => value.toLocaleString(undefined, { maximumSignificantDigits: 3 });

const textClass = (status?: BaselineCheckStatus) => status && { good: styles.good, caution: styles.caution, bad: styles.warn }[status];

/** Labelled ticks under a bar, so its length can be read. Positions run from 0 to 1. */
const Scale = ({ ticks }: { ticks: { position: number; label: string }[] }) => (
    <div className={styles.scale}>
        {ticks.map(({ position, label }) => (
            <span
                key={label}
                className={cx(styles.scaleTick, { [styles.scaleTickStart]: position === 0, [styles.scaleTickEnd]: position === 1 })}
                style={{ insetInlineStart: `${position * 100}%` }}
            >
                {label}
            </span>
        ))}
    </div>
);

const Check = ({ status, answer, explanation, children }: { status?: BaselineCheckStatus; answer: string; explanation: string; children?: ReactNode }) => (
    <div className={styles.check}>
        <p className={styles.muted}>{i18n.t('Does it beat a simple baseline?')}</p>
        <p className={cx(styles.checkAnswer, textClass(status))}>
            {status === 'good' && <IconCheckmarkCircle16 />}
            {(status === 'caution' || status === 'bad') && <IconWarning16 />}
            {answer}
        </p>
        {children}
        <p className={styles.muted}>{explanation}</p>
    </div>
);

export type BaselineCheckProps = {
    /** The name of the baseline model the model is compared with, such as "Seasonal shift persistence". */
    baselineName: string;
    /** The name of the metric the comparison is made on, such as "CRPS". */
    metricName?: string;
    /**
     * How much better the model is than the baseline on the metric: positive is better. For a skill ratio, a share
     * (0.2 is 20% better); otherwise a difference in the metric's own units. Leave it out while there is none.
     */
    improvement?: number;
    /** Whether `improvement` is a skill ratio, which is shown as a percentage with a bar. */
    isRatio?: boolean;
    /** The baseline is still being evaluated, so there is nothing to compare with yet. */
    pending?: boolean;
};

/** Whether a model beats a simple baseline model, and by how much. Shows nothing when there is no comparison and none is coming. */
export const BaselineCheck = ({ baselineName, metricName, improvement, isRatio = false, pending = false }: BaselineCheckProps) => {
    if (improvement === undefined) {
        if (!pending) return null;
        return (
            <Check
                answer={i18n.t('Not compared yet')}
                explanation={i18n.t('Chap evaluates the baseline models in the background. Come back in a moment.')}
            />
        );
    }
    const status = baselineCheckStatus(improvement);
    const amount = (value: number) => (isRatio ? percent(value) : number(value));
    const bar = skillRatioBar(improvement);
    return (
        <Check
            status={status}
            answer={status === 'good'
                ? i18n.t('Yes, {{amount}} better than {{baseline}}', { amount: amount(improvement), baseline: baselineName, interpolation: { escapeValue: false } })
                : status === 'caution'
                    ? i18n.t('No, the same as {{baseline}}', { baseline: baselineName, interpolation: { escapeValue: false } })
                    : i18n.t('No, {{amount}} worse than {{baseline}}', { amount: amount(-improvement), baseline: baselineName, interpolation: { escapeValue: false } })}
            explanation={i18n.t('Measured with {{metric}}. A baseline is a rule of thumb, such as repeating last year. A model that does not beat it adds little.', { metric: metricName, interpolation: { escapeValue: false } })}
        >
            {isRatio && (
                <div className={styles.bar} aria-hidden>
                    <div className={styles.barLabels}>
                        <span>{i18n.t('Worse')}</span>
                        <span>{i18n.t('Better')}</span>
                    </div>
                    <div className={styles.barTrack}>
                        <div
                            className={cx(styles.barFill, improvement > 0 ? styles.goodFill : styles.warnFill)}
                            style={{ inlineSize: `${bar.length * 100}%`, insetInlineStart: `${bar.start * 100}%` }}
                        />
                        <div className={styles.barMarker} style={{ insetInlineStart: '50%' }} />
                    </div>
                    <Scale
                        ticks={[
                            { position: 0, label: signedPercent(-1) },
                            { position: 0.25, label: signedPercent(-0.5) },
                            { position: 0.5, label: i18n.t('Same') },
                            { position: 0.75, label: signedPercent(0.5) },
                            { position: 1, label: signedPercent(1) },
                        ]}
                    />
                </div>
            )}
        </Check>
    );
};
