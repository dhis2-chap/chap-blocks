import { describe, expect, it } from 'vitest';
import { createDatasetFormSchema } from '../NewDatasetForm/hooks/useDatasetFormState';
import { toDatasetFormValues } from './toDatasetFormValues';

const item = (id: string) => ({ id, displayName: id, dimensionItemType: 'DATA_ELEMENT' as const });

describe('toDatasetFormValues', () => {
    it('gives the existing import a valid form, with the target as its first column', () => {
        const values = toDatasetFormValues({
            name: 'Malaria districts',
            periodType: 'MONTH',
            orgUnitLevel: { level: 3, name: 'District' },
            orgUnits: [{ id: 'd1', name: 'One' }, { id: 'd2', name: 'Two' }],
            isWholeLevel: true,
            fromPeriodId: '201601',
            toPeriodId: '202406',
            target: { name: 'disease_cases', dataItem: item('cases') },
            covariates: [{ name: 'rainfall', dataItem: item('rain') }],
        });

        expect(values.orgUnits).toEqual([{ id: 'LEVEL-3', displayName: 'District' }]);
        expect(values.columns.map(column => column.covariateName)).toEqual(['disease_cases', 'rainfall']);
        expect(values.targetColumn).toBe('disease_cases');
        expect(createDatasetFormSchema({ calendar: 'gregory', locale: 'en', timeZone: 'UTC' }).safeParse(values).success).toBe(true);
    });

    it('lists the org units when some were left out', () => {
        const values = toDatasetFormValues({
            name: 'Malaria districts',
            periodType: 'WEEK',
            orgUnitLevel: { level: 3, name: 'District' },
            orgUnits: [{ id: 'd1', name: 'One' }],
            isWholeLevel: false,
            fromPeriodId: '2019W2',
            toPeriodId: '2024W52',
            target: { name: 'disease_cases', dataItem: item('cases') },
            covariates: [],
        });
        expect(values.orgUnits).toEqual([{ id: 'd1', displayName: 'One' }]);
    });
});
