import { useMemo, useState } from 'react';
import i18n from '@dhis2/d2-i18n';
import { useNavigate } from 'react-router-dom';
import { Button, ButtonStrip, CircularLoader, NoticeBox } from '@dhis2/ui';
import { Card } from '@chap-blocks/ui';
import { GuidedDatasetBuilder } from '@chap-blocks/ui/datasets';
import { useDataEngine } from '@chap-blocks/runtime';
import { useDhis2PeriodSettings } from '../../hooks/useDhis2PeriodSettings';
import { useBacktestParameters } from '../../hooks/useBacktestParameters';
import { getLegacyBacktestParameters, getMinimumEvaluationPeriods, toBacktestDefaults } from '../NewEvaluationForm/hooks/backtestDefaults';
import { useModels } from '../../hooks/useModels';
import { useCovariateSuggestions } from '../NewDatasetForm/hooks/useCovariateSuggestions';
import { type DatasetImportSummary, useCreateDataset } from '../NewDatasetForm/hooks/useCreateDataset';
import { ChapErrorNotice } from '../ChapErrorNotice';
import { SummaryModal } from '../ModelExecutionForm/SummaryModal';
import { ViewJobLogsModal } from '../JobsTable/JobActionsMenu/ViewJobLogsModal';
import { createDhis2DatasetSource } from './dhis2DatasetSource';
import { toDatasetFormValues } from './toDatasetFormValues';
import styles from './GuidedDatasetForm.module.css';

/** Creates a dataset from DHIS2 step by step, guided by where and when the data is reported. */
export const GuidedDatasetForm = () => {
    const dataEngine = useDataEngine();
    const source = useMemo(() => createDhis2DatasetSource(dataEngine), [dataEngine]);
    const navigate = useNavigate();
    const { settings, isLoading, error: settingsError } = useDhis2PeriodSettings();
    const { models } = useModels();
    const { suggestions } = useCovariateSuggestions(models);
    const {
        createDataset, isSubmitting, error, isImporting, hasFailed, hasSucceeded, retry, summary, jobId, jobStatus, datasetId,
    } = useCreateDataset(settings);
    // The shortest range an evaluation can run on, from Chap's backtest defaults per period type.
    const weekly = useBacktestParameters('WEEK');
    const monthly = useBacktestParameters('MONTH');
    const minPeriods = {
        WEEK: getMinimumEvaluationPeriods('WEEK', weekly.data ? toBacktestDefaults(weekly.data) : getLegacyBacktestParameters('WEEK')),
        MONTH: getMinimumEvaluationPeriods('MONTH', monthly.data ? toBacktestDefaults(monthly.data) : getLegacyBacktestParameters('MONTH')),
    };
    const [shownSummary, setShownSummary] = useState<DatasetImportSummary>();
    const [showLogs, setShowLogs] = useState(false);
    const leftOut = new Set(summary?.rejected.map(item => item.orgUnit)).size;

    if (isLoading) return <CircularLoader />;
    if (settingsError) return <ChapErrorNotice error={settingsError} title={i18n.t('Could not load DHIS2 calendar settings')} />;

    return (
        <Card className={styles.card}>
            <GuidedDatasetBuilder
                source={source}
                calendar={settings.calendar}
                locale={settings.locale}
                timeZone={settings.timeZone}
                minPeriods={minPeriods}
                suggestedCovariateNames={suggestions.slice(0, 8).map(suggestion => suggestion.name)}
                isSubmitting={isSubmitting || isImporting}
                disabled={hasSucceeded}
                onSubmit={definition => createDataset(toDatasetFormValues(definition))}
            />

            <div className={styles.notices}>
                {!!error && <ChapErrorNotice error={error} title={i18n.t('Could not create dataset')} />}
                {!!summary && leftOut > 0 && (
                    <NoticeBox warning title={i18n.t('Some locations were left out')}>
                        {i18n.t('Chap left out {{count}} locations because of missing data or shapes.', { count: leftOut })}
                        <ButtonStrip className={styles.noticeActions}>
                            <Button small onClick={() => setShownSummary(summary)}>{i18n.t('View details')}</Button>
                        </ButtonStrip>
                    </NoticeBox>
                )}
                {isImporting && (
                    <NoticeBox title={i18n.t('Creating dataset')}>
                        {i18n.t('The import is running in the background.')}
                        {jobId && (
                            <ButtonStrip className={styles.noticeActions}>
                                <Button small onClick={() => setShowLogs(true)}>{i18n.t('View logs')}</Button>
                            </ButtonStrip>
                        )}
                    </NoticeBox>
                )}
                {hasFailed && (
                    <NoticeBox error title={i18n.t('Dataset creation failed')}>
                        <ButtonStrip>
                            {jobId && <Button small onClick={() => setShowLogs(true)}>{i18n.t('View logs')}</Button>}
                            <Button small onClick={retry}>{i18n.t('Edit and retry')}</Button>
                        </ButtonStrip>
                    </NoticeBox>
                )}
                {hasSucceeded && (
                    <NoticeBox valid title={i18n.t('Dataset created')}>
                        <ButtonStrip>
                            {datasetId != null && (
                                <Button small primary onClick={() => navigate(`/evaluate/from-dataset?datasetId=${datasetId}`)}>
                                    {i18n.t('New evaluation')}
                                </Button>
                            )}
                            <Button small onClick={() => navigate('/datasets')}>{i18n.t('View datasets')}</Button>
                        </ButtonStrip>
                    </NoticeBox>
                )}
            </div>

            {jobId && showLogs && <ViewJobLogsModal jobId={jobId} status={jobStatus} onClose={() => setShowLogs(false)} />}
            {shownSummary && (
                <SummaryModal
                    title={i18n.t('Import summary')}
                    importSummary={shownSummary}
                    orgUnitNames={shownSummary.orgUnitNames}
                    onClose={() => setShownSummary(undefined)}
                />
            )}
        </Card>
    );
};
