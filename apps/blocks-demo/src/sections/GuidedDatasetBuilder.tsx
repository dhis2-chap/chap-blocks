import { useState } from 'react';
import {
    GuidedDatasetBuilder,
    type DataItem,
    type GuidedDatasetSource,
    type GuidedDatasetDefinition,
} from '@chap-blocks/ui/datasets';
import { CodeBlock, Group, Section } from '../gallery/Section';

const TODAY = '2026-11-15';

const LEVELS = [
    { level: 1, name: 'National', units: 1 },
    { level: 2, name: 'Province', units: 6 },
    { level: 3, name: 'District', units: 40 },
    { level: 4, name: 'Facility', units: 420 },
];

/** A synthetic data item: the level it is entered at, how often, and how many units report in a month. */
type SyntheticItem = DataItem & {
    entryLevel: number;
    weekly?: boolean;
    reporting: (year: number, month: number) => number;
};

const between = (year: number, month: number, from: [number, number], to: [number, number]) => {
    const value = year * 12 + month;
    return value >= from[0] * 12 + from[1] && value <= to[0] * 12 + to[1];
};

const ITEMS: SyntheticItem[] = [
    {
        id: 'malariaCases',
        displayName: 'Malaria confirmed cases',
        dimensionItemType: 'DATA_ELEMENT',
        entryLevel: 3,
        // Districts start reporting in 2017; four join in 2019.
        reporting: (year, month) => (between(year, month, [2017, 3], [2026, 9]) ? (year < 2019 ? 36 : 40) : 0),
    },
    {
        id: 'dengueCases',
        displayName: 'Dengue suspected cases (weekly)',
        dimensionItemType: 'DATA_ELEMENT',
        entryLevel: 4,
        weekly: true,
        reporting: (year, month) => (between(year, month, [2020, 1], [2026, 10]) ? 290 + ((year * 7 + month * 13) % 60) : 0),
    },
    {
        id: 'precipitation',
        displayName: 'Precipitation (ERA5-Land)',
        dimensionItemType: 'DATA_ELEMENT',
        entryLevel: 3,
        reporting: (year, month) => (between(year, month, [2015, 1], [2026, 8]) ? 40 : 0),
    },
    {
        id: 'temperature',
        displayName: 'Air temperature (ERA5-Land)',
        dimensionItemType: 'DATA_ELEMENT',
        entryLevel: 3,
        // A failed import left two districts without values in May 2021.
        reporting: (year, month) => (!between(year, month, [2018, 1], [2026, 10]) ? 0 : year === 2021 && month === 5 ? 38 : 40),
    },
    {
        id: 'population',
        displayName: 'Total population',
        dimensionItemType: 'DATA_ELEMENT',
        entryLevel: 3,
        reporting: (year, month) => (month === 12 && year >= 2015 && year <= 2025 ? 40 : 0),
    },
];

/** Units with a value at `level`: entered values are summed into every level above. */
const countAt = (item: SyntheticItem, level: number, year: number, month: number) => {
    if (level > item.entryLevel) return 0;
    const entered = item.reporting(year, month);
    if (level === item.entryLevel || !entered) return entered;
    return LEVELS.find(entry => entry.level === level)!.units;
};

const delay = <T,>(value: T) => new Promise<T>(resolve => setTimeout(() => resolve(value), 250 + Math.random() * 350));

const syntheticSource: GuidedDatasetSource = {
    searchDataItems: query => delay(ITEMS
        .filter(item => item.displayName.toLowerCase().includes(query.toLowerCase()))
        .map(({ id, displayName, dimensionItemType }) => ({ id, displayName, dimensionItemType }))),
    getOrgUnitLevels: () => delay(LEVELS.map(({ level, name }) => ({ level, name }))),
    getReporting: ({ dataItemId, level, periods }) => {
        const item = ITEMS.find(entry => entry.id === dataItemId)!;
        const { name, units } = LEVELS.find(entry => entry.level === level)!;
        const orgUnits = Array.from({ length: units }, (_, index) => ({ id: `${level}-${index + 1}`, name: `${name} ${index + 1}` }));
        // The first units report: the ones a gap leaves out are always the last.
        const reporting = Object.fromEntries(periods.map((period) => {
            const year = Number(period.slice(0, 4));
            const week = period.match(/W(\d+)$/);
            const count = /^\d{4}$/.test(period)
                ? Math.max(...Array.from({ length: 12 }, (_, month) => countAt(item, level, year, month + 1)))
                : week
                    // Monthly data has no weekly values.
                    ? item.weekly ? countAt(item, level, year, Math.min(12, Math.ceil(Number(week[1]) / 4.35))) : 0
                    : countAt(item, level, year, Number(period.slice(4)));
            return [period, orgUnits.slice(0, count).map(orgUnit => orgUnit.id)];
        }));
        return delay({ orgUnits, reporting });
    },
};

const code = `import { GuidedDatasetBuilder, type GuidedDatasetSource } from '@chap-blocks/ui/datasets';

// In a Chap app with DHIS2, @chap-blocks/modeling gives you the source on DHIS2 analytics:
//   const source = useMemo(() => createDhis2DatasetSource(useDataEngine()), [dataEngine]);
// or the whole flow, wired to Chap's dataset import: <GuidedDatasetForm />
const source: GuidedDatasetSource = {
  searchDataItems: query => …,               // DataItem[]
  getOrgUnitLevels: () => …,                 // [{ level: 1, name: 'National' }, …]
  getReporting: ({ dataItemId, level, periods }) => …,    // { orgUnits: [{ id, name }, …], reporting: { '202401': ['ou1', …] } }
};

<GuidedDatasetBuilder
  source={source}
  calendar="gregory"
  suggestedCovariateNames={['rainfall', 'mean_temperature', 'population']}
  minPeriods={{ MONTH: 24, WEEK: 104 }}   // e.g. what an evaluation needs
  onSubmit={definition => createDataset(definition)}
/>`;

export function GuidedDatasetBuilderGroup() {
    const [result, setResult] = useState<GuidedDatasetDefinition>();
    return (
        <Group
            id="guided-dataset-import"
            title="Guided dataset import"
            intro="Guided creation of a dataset from DHIS2, informed by where and when the data is actually reported."
        >
            <Section
                id="guided-dataset-builder"
                title="GuidedDatasetBuilder"
                importFrom="@chap-blocks/ui/datasets"
                exports={['GuidedDatasetBuilder', 'CoverageStrip']}
                description={(
                    <p>
                        Choose a target, then an org unit level and period type guided by its coverage, then covariates with
                        the periods each one is complete for. The suggested range and org units give the most org-unit
                        periods inside the target's observations where every covariate has a value; units that would
                        shorten the range are left out. Population is not checked. This example runs on a
                        synthetic source: try <em>Malaria confirmed cases</em> with precipitation and temperature.
                    </p>
                )}
                props={[
                    { name: 'source', type: 'GuidedDatasetSource', required: true, description: 'searchDataItems, getOrgUnitLevels and getReporting. createDhis2DatasetSource in @chap-blocks/modeling implements it on DHIS2 analytics.' },
                    { name: 'onSubmit', type: '(definition: GuidedDatasetDefinition) => void', required: true, description: 'Called with the name, level, period type and range, target and covariates.' },
                    { name: 'calendar / locale / timeZone', type: 'Dhis2Calendar / string / string', description: 'Period settings of the DHIS2 instance. Default gregory.' },
                    { name: 'lookbackYears', type: 'number', description: 'How many years back to look for data. Default 10.' },
                    { name: 'minPeriods', type: 'Partial<Record<GuidedPeriodType, number>>', description: 'The fewest periods a suggested range may have, per period type, e.g. what an evaluation needs.' },
                    { name: 'isStaticCovariate', type: '(name: string) => boolean', description: 'Covariates that are not checked for completeness. Default: population.' },
                    { name: 'suggestedCovariateNames', type: 'string[]', description: 'Column names offered as one-click covariates.' },
                    { name: 'isSubmitting / disabled', type: 'boolean', description: 'While the dataset is being created, and after.' },
                ]}
                code={code}
                wide
            >
                <GuidedDatasetBuilder
                    source={syntheticSource}
                    today={TODAY}
                    minPeriods={{ MONTH: 24, WEEK: 104 }}
                    suggestedCovariateNames={['rainfall', 'mean_temperature', 'population']}
                    onSubmit={setResult}
                />
                {result && <CodeBlock label="onSubmit received" code={JSON.stringify(result, null, 2)} />}
            </Section>
        </Group>
    );
}
