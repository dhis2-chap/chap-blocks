export type GuidedPeriodType = 'WEEK' | 'MONTH';

export type DimensionItemType = 'DATA_ELEMENT' | 'PROGRAM_DATA_ELEMENT' | 'INDICATOR' | 'PROGRAM_INDICATOR';

/** A DHIS2 data item (data element, indicator or program item) that can be imported as a column. */
export type DataItem = {
    id: string;
    displayName: string;
    dimensionItemType: DimensionItemType;
};

export type OrgUnitLevel = {
    level: number;
    name: string;
};

export type OrgUnit = {
    id: string;
    name: string;
};

/** Which organisation units at a level have a value, per period. */
export type Reporting = {
    /** Every organisation unit the level resolved to, whether or not it reported. */
    orgUnits: OrgUnit[];
    /** Ids of the organisation units with a value, by period id. Periods without any value may be left out. */
    reporting: Record<string, string[]>;
};

export type ReportingRequest = {
    dataItemId: string;
    level: number;
    /** Fixed period ids of one period type: yearly, monthly or weekly. */
    periods: string[];
};

/**
 * Everything the dataset builder reads. The modeling package implements it on DHIS2 analytics;
 * tests and the gallery implement it on synthetic data.
 */
export interface GuidedDatasetSource {
    searchDataItems: (query: string) => Promise<DataItem[]>;
    /** Levels from the top (lowest number) down. */
    getOrgUnitLevels: () => Promise<OrgUnitLevel[]>;
    getReporting: (request: ReportingRequest) => Promise<Reporting>;
}

export type GuidedDatasetColumn = {
    name: string;
    dataItem: DataItem;
};

/** What the builder hands to `onSubmit`: organisation units at one level, over one period range. */
export type GuidedDatasetDefinition = {
    name: string;
    periodType: GuidedPeriodType;
    orgUnitLevel: OrgUnitLevel;
    /** The organisation units to import: all of the level unless some were left out. */
    orgUnits: OrgUnit[];
    /** True when `orgUnits` is every organisation unit at the level. */
    isWholeLevel: boolean;
    fromPeriodId: string;
    toPeriodId: string;
    target: GuidedDatasetColumn;
    covariates: GuidedDatasetColumn[];
};
