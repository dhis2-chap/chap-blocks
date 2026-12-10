// What the baseline check says, without UI, so it can be tested and used anywhere.

/** Good when the model beats the baseline, caution when it is the same, bad when it is worse. */
export type BaselineCheckStatus = 'good' | 'caution' | 'bad';

/** The status of a comparison with a baseline model, where a positive value means the model is better. */
export const baselineCheckStatus = (improvement: number): BaselineCheckStatus =>
    improvement > 0 ? 'good' : improvement === 0 ? 'caution' : 'bad';

/**
 * Where the bar of a skill ratio starts and how long it is, both as shares of the track (0 to 1). The middle of the
 * track is "the same as the baseline"; the bar grows right when better, left when worse, and stops at ±100%.
 */
export const skillRatioBar = (improvement: number) => {
    const length = Math.min(Math.abs(improvement), 1) / 2;
    return { start: improvement > 0 ? 0.5 : 0.5 - length, length };
};
