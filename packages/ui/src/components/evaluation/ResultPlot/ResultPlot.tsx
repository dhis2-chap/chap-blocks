import i18n from '@dhis2/d2-i18n';
import HighchartsReact from 'highcharts-react-official';
import Highcharts from 'highcharts';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { HighChartsData } from '../../../interfaces/Evaluation';
import { getPeriodNameFromId } from '../../../utils/Time';
import { escapeHtml } from '../../../utils/escapeHtml';
import { registerHighchartsModules } from '../../../utils/registerHighchartsModules';
import styles from './ResultPlot.module.css';

export interface ZoomRange {
    min: number;
    max: number;
    dataMin: number;
    dataMax: number;
}

interface ResultPlotProps {
    data: HighChartsData;
    modelName: string;
    nameLabel?: string;
    maxY?: number;
    zoomRange?: ZoomRange | null;
    onZoomChange?: (range: ZoomRange | null) => void;
}

const getSeries = (data: HighChartsData): Highcharts.SeriesOptionsType[] => {
    return [
        {
            name: i18n.t('Actual values'),
            data: data.realValues,
            zIndex: 4,
            lineWidth: 2.5,
            type: 'line',
            color: '#f68000', // Different color for real data
            connectNulls: false,
            marker: {
                enabled: false,
                lineWidth: 2,
                // fillColor: Highcharts.getOptions().colors[2]
            },
        },
        {
            name: i18n.t('Median prediction'),
            type: 'line',
            color: '#004bbd',
            data: data.averages.slice(),
            zIndex: 3,
            opacity: 1,
            lineWidth: 2.5,
            connectNulls: false,
            marker: {
                enabled: false,
            },
        },
        {
            name: i18n.t('80% prediction interval'),
            data: data.ranges.slice(),
            type: 'arearange',
            lineWidth: 0,
            color: '#c4dcf2',
            fillOpacity: 1,
            zIndex: 0,
            connectNulls: false,
            marker: {
                enabled: false,
            },
        },
        {
            name: i18n.t('50% prediction interval'),
            data: data.midranges?.slice() ?? [],
            type: 'arearange',
            lineWidth: 1,
            color: '#9bbdff',
            fillOpacity: 1,
            zIndex: 1,
            connectNulls: false,
            marker: {
                enabled: false,
            },
        },
    ] as Highcharts.SeriesOptionsType[];
};

type GetOptionParams = {
    data: HighChartsData;
    modelName: string;
    onAfterSetExtremes?: Highcharts.AxisSetExtremesEventCallbackFunction;
    nameLabel?: string;
    maxY?: number;
    series: Highcharts.SeriesOptionsType[];
};

const sharedZoomContainer = { className: styles.sharedTimeZoom };

const getOptions = ({
    data,
    modelName,
    onAfterSetExtremes,
    nameLabel,
    maxY,
    series,
}: GetOptionParams): Highcharts.Options => {
    const subtitleText =
        nameLabel && modelName
            ? `${nameLabel}: ${modelName}`
            : modelName
                ? `Model: ${modelName}`
                : '';

    // Highcharts turns even a straight drag into a box. Apply its 10px drag
    // threshold per axis so a horizontal or vertical drag keeps the other range.
    let draggedAxes: Highcharts.Axis[] | undefined;
    const keepUndraggedAxis: Highcharts.AxisSetExtremesEventCallbackFunction = function (event) {
        if (event.trigger === 'zoom' && draggedAxes && !draggedAxes.includes(this)) {
            event.preventDefault();
        }
    };

    return {
        title: {
            text: '',
        },
        subtitle: {
            text: escapeHtml(subtitleText),
            align: 'left',
        },
        chart: {
            events: {
                selection(event) {
                    if (event.resetSelection) {
                        draggedAxes = undefined;
                        return;
                    }
                    draggedAxes = [...event.xAxis, ...event.yAxis]
                        .filter(({ axis, min, max }) => Math.abs(axis.toPixels(max) - axis.toPixels(min)) >= 10)
                        .map(({ axis }) => axis);
                    return draggedAxes.length > 0;
                },
            },
            zooming: {
                type: 'xy',
            },
        },
        xAxis: {
            // Readable period names, so both the axis labels and the
            // tooltip header show them instead of raw period ids
            categories: data.periods.map(period =>
                getPeriodNameFromId(period, 'short'),
            ),
            labels: {
                enabled: true,
                style: {
                    fontSize: '0.9rem',
                },
            },
            events: { setExtremes: keepUndraggedAxis, afterSetExtremes: onAfterSetExtremes },
            title: {
                text: 'Period',
            },
            crosshair: true,
            zoomEnabled: true,
        },
        yAxis: {
            title: {
                text: null,
            },
            min: 0,
            events: { setExtremes: keepUndraggedAxis },
            max: maxY ?? undefined,
        },
        tooltip: {
            shared: true,
            valueSuffix: ' cases',
            valueDecimals: 2,
        },
        plotOptions: {
            series: {
                animation: {
                    duration: 0,
                },
            },
        },
        legend: {
            enabled: false,
        },
        series,
        exporting: {
            fallbackToExportServer: false,
        },
    };
};

function ResultPlotBase({
    data,
    modelName,
    nameLabel,
    maxY,
    zoomRange,
    onZoomChange,
}: ResultPlotProps) {
    registerHighchartsModules();

    const chartRef = useRef<HighchartsReact.RefObject | null>(null);
    const timeZoomIsReset = zoomRange === null;

    const handleAfterSetExtremes = useCallback(
        function (
            this: Highcharts.Axis,
            event: Highcharts.AxisSetExtremesEventObject,
        ) {
            if (!onZoomChange || event.trigger !== 'zoom') return;

            const isZoomed =
                event.userMin !== undefined && event.userMax !== undefined;

            if (isZoomed) {
                onZoomChange({
                    min: event.min,
                    max: event.max,
                    dataMin: event.dataMin,
                    dataMax: event.dataMax,
                });
            } else if (!timeZoomIsReset) {
                onZoomChange(null);
            }
        },
        [onZoomChange, timeZoomIsReset],
    );

    useEffect(() => {
        const chart = chartRef.current?.chart;
        if (!chart) return;

        if (zoomRange) {
            chart.xAxis[0].setExtremes(zoomRange.min, zoomRange.max, true, false);
        } else if (chart.axes.some(axis => axis.getExtremes().userMin !== undefined)) {
            chart.zoomOut();
        }
    }, [zoomRange]);

    const series = useMemo(() => getSeries(data), [data]);
    const options = useMemo(
        () =>
            getOptions({
                data,
                modelName,
                onAfterSetExtremes: handleAfterSetExtremes,
                nameLabel,
                maxY,
                series,
            }),
        [data, maxY, modelName, nameLabel, series, handleAfterSetExtremes],
    );

    return (
        <HighchartsReact
            ref={chartRef}
            highcharts={Highcharts}
            options={options}
            containerProps={zoomRange && onZoomChange ? sharedZoomContainer : undefined}
        />
    );
}

export const ResultPlot = React.memo(ResultPlotBase);
