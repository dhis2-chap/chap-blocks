import type Highcharts from 'highcharts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { ResultPlot } from './ResultPlot';

const captured = vi.hoisted(() => ({ options: {} as Highcharts.Options }));
vi.mock('highcharts-react-official', () => ({
    default: ({ options }: { options: Highcharts.Options }) => {
        captured.options = options;
        return null;
    },
}));
vi.mock('../../../utils/registerHighchartsModules', () => ({ registerHighchartsModules: vi.fn() }));

it.each([
    { drag: 'vertical', width: 2, height: 80, zoomX: false, zoomY: true },
    { drag: 'horizontal', width: 80, height: 2, zoomX: true, zoomY: false },
    { drag: 'box', width: 80, height: 80, zoomX: true, zoomY: true },
])('zooms the selected axes on a $drag drag and allows both to reset', ({ width, height, zoomX, zoomY }) => {
    renderToStaticMarkup(createElement(ResultPlot, {
        data: { periods: [], averages: [], ranges: [] }, modelName: 'Model', maxY: 100,
    }));
    const { chart, xAxis, yAxis } = captured.options;
    const x = { toPixels: (value: number) => value } as Highcharts.Axis;
    const y = { toPixels: (value: number) => -value } as Highcharts.Axis;
    const select = (event: Partial<Highcharts.SelectEventObject>) =>
        chart!.events!.selection!.call({} as Highcharts.Chart, event as Highcharts.SelectEventObject);
    const allowsZoom = (axis: Highcharts.Axis, options: Highcharts.XAxisOptions | Highcharts.YAxisOptions) => {
        const preventDefault = vi.fn();
        options.events!.setExtremes!.call(axis, { trigger: 'zoom', preventDefault } as Highcharts.AxisSetExtremesEventObject);
        return !preventDefault.mock.calls.length;
    };
    const allowedAxes = () => [
        allowsZoom(x, xAxis as Highcharts.XAxisOptions),
        allowsZoom(y, yAxis as Highcharts.YAxisOptions),
    ];

    expect(chart?.zooming?.type).toBe('xy');
    expect((yAxis as Highcharts.YAxisOptions).zoomEnabled).not.toBe(false);
    select({ xAxis: [{ axis: x, min: 0, max: width }], yAxis: [{ axis: y, min: 0, max: height }] });
    expect(allowedAxes()).toEqual([zoomX, zoomY]);

    select({ resetSelection: true });
    expect(allowedAxes()).toEqual([true, true]);
});
