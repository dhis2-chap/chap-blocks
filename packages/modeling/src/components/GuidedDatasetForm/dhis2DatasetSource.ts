import type { useDataEngine } from '@chap-blocks/runtime';
import type { DataItem, GuidedDatasetSource, OrgUnitLevel } from '@chap-blocks/ui/datasets';
import { queryWithAliasFallback } from '../../utils/queryAlias';

type DataEngine = ReturnType<typeof useDataEngine>;

type AnalyticsResponse = {
    metaData: { dimensions: { ou: string[] }; items: Record<string, { name: string }> };
    rows: [string, string, string, string][];
};

const DIMENSION_ITEM_TYPES = 'dimensionItemType:in:[DATA_ELEMENT,PROGRAM_DATA_ELEMENT,INDICATOR,PROGRAM_INDICATOR]';

/**
 * The dataset builder's source on DHIS2: data item search, org unit levels, and which org units
 * have a value per period, from analytics. Org units are the user's data-capture roots at a level.
 */
export const createDhis2DatasetSource = (dataEngine: DataEngine): GuidedDatasetSource => ({
    searchDataItems: async (query) => {
        const { items } = await dataEngine.query({
            items: {
                resource: 'dataItems',
                params: {
                    filter: [...(query ? [`displayName:ilike:${query}`] : []), DIMENSION_ITEM_TYPES],
                    fields: 'id,displayName,dimensionItemType',
                    order: 'displayName:asc',
                    page: 1,
                    pageSize: 20,
                },
            },
        });
        return (items as { dataItems: DataItem[] }).dataItems;
    },

    getOrgUnitLevels: async () => {
        const { levels } = await dataEngine.query({
            levels: {
                resource: 'organisationUnitLevels',
                params: { fields: 'level,displayName', order: 'level:asc', paging: false },
            },
        });
        return (levels as { organisationUnitLevels: { level: number; displayName: string }[] }).organisationUnitLevels
            .map((level): OrgUnitLevel => ({ level: level.level, name: level.displayName }))
            .sort((a, b) => a.level - b.level);
    },

    getReporting: async ({ dataItemId, level, periods }) => {
        const response = await queryWithAliasFallback<AnalyticsResponse>(dataEngine, {
            resource: 'analytics',
            params: {
                paging: false,
                dimension: `dx:${dataItemId},ou:LEVEL-${level},pe:${periods.join(';')}`,
            },
        });
        const reporting = new Map<string, Set<string>>();
        response.rows.forEach(([, orgUnit, period, value]) => {
            if (value === '' || !Number.isFinite(Number(value))) return;
            if (!reporting.has(period)) reporting.set(period, new Set());
            reporting.get(period)!.add(orgUnit);
        });
        return {
            orgUnits: response.metaData.dimensions.ou.map(id => ({ id, name: response.metaData.items[id]?.name ?? id })),
            reporting: Object.fromEntries([...reporting].map(([period, orgUnits]) => [period, [...orgUnits]])),
        };
    },
});
