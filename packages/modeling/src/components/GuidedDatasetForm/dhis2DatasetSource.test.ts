import { describe, expect, it, vi } from 'vitest';
import type { useDataEngine } from '@chap-blocks/runtime';
import { createDhis2DatasetSource } from './dhis2DatasetSource';

type DataEngine = ReturnType<typeof useDataEngine>;

const engine = (responses: Record<string, unknown>) => {
    const query = vi.fn(async (queries: Record<string, { resource: string }>) => Object.fromEntries(
        Object.entries(queries).map(([key, request]) => [key, responses[request.resource]]),
    ));
    // Without query aliases the analytics request goes directly through query.
    const mutate = vi.fn(async () => {
        throw new Error('Query aliases are not supported');
    });
    return { query, mutate } as unknown as DataEngine & { query: typeof query };
};

describe('createDhis2DatasetSource', () => {
    it('lists the org units with a numeric value per period, with their names', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const dataEngine = engine({
            analytics: {
                metaData: { dimensions: { ou: ['a', 'b', 'c'] }, items: { a: { name: 'Alpha' }, b: { name: 'Beta' } } },
                rows: [
                    ['dx', 'a', '202401', '3'],
                    ['dx', 'b', '202401', '0'],
                    ['dx', 'c', '202401', ''],
                    ['dx', 'a', '202402', '5'],
                    ['dx', 'a', '202402', '6'],
                ],
            },
        });

        const reporting = await createDhis2DatasetSource(dataEngine).getReporting({
            dataItemId: 'dx',
            level: 3,
            periods: ['202401', '202402', '202403'],
        });

        expect(reporting).toEqual({
            orgUnits: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }, { id: 'c', name: 'c' }],
            reporting: { 202401: ['a', 'b'], 202402: ['a'] },
        });
        expect(dataEngine.query).toHaveBeenCalledWith({
            response: {
                resource: 'analytics',
                params: { paging: false, dimension: 'dx:dx,ou:LEVEL-3,pe:202401;202402;202403' },
            },
        });
    });

    it('returns levels from the top down with their display names', async () => {
        const dataEngine = engine({
            organisationUnitLevels: { organisationUnitLevels: [{ level: 2, displayName: 'District' }, { level: 1, displayName: 'National' }] },
        });

        expect(await createDhis2DatasetSource(dataEngine).getOrgUnitLevels()).toEqual([
            { level: 1, name: 'National' },
            { level: 2, name: 'District' },
        ]);
    });

    it('searches by name only when there is a query', async () => {
        const dataEngine = engine({ dataItems: { dataItems: [] } });
        const source = createDhis2DatasetSource(dataEngine);

        await source.searchDataItems('');
        await source.searchDataItems('malaria');

        const filters = dataEngine.query.mock.calls.map(([queries]) => (queries.items as unknown as { params: { filter: string[] } }).params.filter);
        expect(filters[0]).toHaveLength(1);
        expect(filters[1][0]).toBe('displayName:ilike:malaria');
    });
});
