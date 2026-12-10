import { describe, expect, it } from 'vitest';
import { baselineCheckStatus, skillRatioBar } from './baselineCheckStatus';

describe('baselineCheckStatus', () => {
    it('is good when the model is better, caution when the same, bad when worse', () => {
        expect(baselineCheckStatus(0.2)).toBe('good');
        expect(baselineCheckStatus(0)).toBe('caution');
        expect(baselineCheckStatus(-0.1)).toBe('bad');
    });
});

describe('skillRatioBar', () => {
    it('grows right from the middle when better and left when worse', () => {
        expect(skillRatioBar(0.5)).toEqual({ start: 0.5, length: 0.25 });
        expect(skillRatioBar(-0.5)).toEqual({ start: 0.25, length: 0.25 });
    });

    it('stops at the ends of the track', () => {
        expect(skillRatioBar(3)).toEqual({ start: 0.5, length: 0.5 });
        expect(skillRatioBar(-3)).toEqual({ start: 0, length: 0.5 });
    });
});
