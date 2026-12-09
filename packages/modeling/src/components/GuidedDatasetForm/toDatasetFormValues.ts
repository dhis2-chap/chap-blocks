import type { GuidedDatasetDefinition } from '@chap-blocks/ui/datasets';
import type { DatasetFormValues } from '../NewDatasetForm/hooks/useDatasetFormState';

/** The builder's result in the shape the existing dataset import takes: target first, the level or its chosen org units. */
export const toDatasetFormValues = (definition: GuidedDatasetDefinition): DatasetFormValues => ({
    name: definition.name,
    periodType: definition.periodType,
    fromPeriodId: definition.fromPeriodId,
    toPeriodId: definition.toPeriodId,
    orgUnits: definition.isWholeLevel
        ? [{ id: `LEVEL-${definition.orgUnitLevel.level}`, displayName: definition.orgUnitLevel.name }]
        : definition.orgUnits.map(orgUnit => ({ id: orgUnit.id, displayName: orgUnit.name })),
    columns: [definition.target, ...definition.covariates].map(column => ({
        covariateName: column.name,
        dataItem: column.dataItem,
    })),
    targetColumn: definition.target.name,
});
