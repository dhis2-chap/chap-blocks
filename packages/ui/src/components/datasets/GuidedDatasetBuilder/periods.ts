import {
    type Dhis2Calendar,
    getFixedPeriodByDate,
    getLastCompletedPeriodId,
    getPeriodsInRange,
    getTodayInCalendar,
} from '@chap-blocks/core';
import type { GuidedPeriodType } from './types';

export type ProfilePeriodType = GuidedPeriodType | 'YEAR';

export type PeriodSettings = {
    calendar: Dhis2Calendar;
    locale?: string;
    timeZone?: string;
    /** Today, as a date in the calendar (YYYY-MM-DD). Defaults to the real today. */
    today?: string;
};

const DHIS2_PERIOD_TYPES = { YEAR: 'YEARLY', MONTH: 'MONTHLY', WEEK: 'WEEKLY' } as const;

/**
 * Completed periods from the start of the year `years` years ago up to the last completed period.
 * Current periods are left out, because their values are still being entered.
 */
export const getLookbackPeriods = (periodType: ProfilePeriodType, years: number, settings: PeriodSettings): string[] => {
    const { calendar, locale, timeZone } = settings;
    const today = settings.today ?? getTodayInCalendar({ calendar, timeZone });
    const dhis2PeriodType = DHIS2_PERIOD_TYPES[periodType];
    const startYear = Number(today.slice(0, 4)) - years;
    const start = getFixedPeriodByDate({ periodType: dhis2PeriodType, date: `${startYear}-01-01`, calendar, locale });
    const end = getLastCompletedPeriodId({ periodType: dhis2PeriodType, calendar, locale, timeZone, date: today });
    return getPeriodsInRange({ startPeriodId: start.id, endPeriodId: end, calendar, locale }).map(period => period.id);
};
