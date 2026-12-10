import { useState } from 'react';
import { useConnection } from '@chap-blocks/runtime';
import { DatasetUpload } from '../../components/standalone/DatasetUpload';
import { TabBar, Tab } from '@dhis2/ui';
import i18n from '@dhis2/d2-i18n';
import { Button, IconArrowLeft16 } from '@dhis2/ui';
import { useNavigate } from 'react-router-dom';
import { PageHeader } from '../../features/common-features/PageHeader/PageHeader';
import { NewDatasetForm } from '../../components/NewDatasetForm';
import { GuidedDatasetForm } from '../../components/GuidedDatasetForm';
import styles from './NewDatasetPage.module.css';

export const NewDatasetPage: React.FC = () => {
    const navigate = useNavigate();
    const { dhis2Url } = useConnection();
    const [source, setSource] = useState('files');

    return (
        <div>
            <PageHeader
                pageTitle={i18n.t('New dataset')}
                pageDescription={i18n.t('Choose the data to import and name its columns so models can use them.')}
                guideSlug="creating-a-dataset"
            />

            <Button
                className={styles.backButton}
                small
                icon={<IconArrowLeft16 />}
                onClick={() => navigate('/datasets')}
            >
                {i18n.t('Back to datasets')}
            </Button>

            <TabBar>
                <Tab selected={source === 'files'} onClick={() => setSource('files')}>{i18n.t('Upload files')}</Tab>
                {dhis2Url && <Tab selected={source === 'dhis2'} onClick={() => setSource('dhis2')}>{i18n.t('Import from DHIS2')}</Tab>}
                {dhis2Url && <Tab selected={source === 'guided'} onClick={() => setSource('guided')}>{i18n.t('Guided DHIS2 import')}</Tab>}
            </TabBar>
            {source === 'files' && <DatasetUpload />}
            {source === 'dhis2' && <NewDatasetForm />}
            {source === 'guided' && <GuidedDatasetForm />}
        </div>
    );
};
