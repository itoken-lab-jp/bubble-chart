"use strict";

/** DataView を、項目ごとの時期の順の点にする */

import powerbi from "powerbi-visuals-api";
import { ColorOrder } from "./shared/colorOrder";
import { BLANK_TEXT } from "./shared/tooltip";
import { formatOfColumn, nameTextOf, numberOf, numberValueFormatOf, valueTextOf } from "./shared/dataValue";
import { VisualWarning } from "./shared/warnings";
import { periodsOf } from "./periods";
import { ColorTarget } from "./settings";

import ISelectionId = powerbi.visuals.ISelectionId;
import VisualTooltipDataItem = powerbi.extensibility.VisualTooltipDataItem;

export interface Point {
    /** 点の名前（項目の番号と時期の番号）。描画のキーに使用する */
    key: string;
    item: number;
    /** 時期の番号。古い順 */
    period: number;
    periodText: string;
    x: number;
    y: number;
    /** 円の面積にする値（絶対値）。サイズの欄が無いか空白なら null */
    size: number | null;
    /** ほかのビジュアルで選択されたものに該当するか。強調表示が無ければ true */
    highlighted: boolean;
    selectionId: ISelectionId;
    tooltip: VisualTooltipDataItem[];
}

export interface Item {
    name: string;
    color: string;
    /** 古い順。1 つ以上ある */
    points: Point[];
    /** 項目全体の選択 ID。項目の欄が無ければ null */
    selectionId: ISelectionId | null;
}

export interface Measure {
    name: string;
    format: string | undefined;
}

export interface ViewModel {
    /** 描画できないときの案内。描画できるときは空 */
    message: string;
    items: Item[];
    x: Measure;
    y: Measure;
    /** サイズの欄が無ければ null */
    size: (Measure & { max: number }) | null;
    /** 最初と最新の時期の文字。時期が 2 つ以上あるときだけ */
    periodRange: [string, string] | null;
    colorTargets: ColorTarget[];
    warnings: VisualWarning[];
}

export const MESSAGES = {
    fields: "「X 軸」と「Y 軸」に数値、「項目」に事業や店舗などの列、「時期」に年や年月の列を追加してください",
    empty: "表示する値がありません",
};

/** capabilities.json の dataReductionAlgorithm と同じ数 */
export const PERIOD_LIMIT = 1000;
export const ITEM_LIMIT = 500;

const emptyModel = (message: string): ViewModel => ({
    message,
    items: [],
    x: { name: "", format: undefined },
    y: { name: "", format: undefined },
    size: null,
    periodRange: null,
    colorTargets: [],
    warnings: [],
});

const savedColor = (objects: powerbi.DataViewObjects | undefined): string | undefined => (objects?.dataPoint?.fill as powerbi.Fill | undefined)?.solid?.color;

/** colorOrder は、更新をまたいで項目の色を保つための記録 */
export function transform(dataView: powerbi.DataView | undefined, host: powerbi.extensibility.visual.IVisualHost, colorOrder = new ColorOrder()): ViewModel {
    const categorical = dataView?.categorical;
    const values = categorical?.values;
    const roleOf = (role: string) => (c: powerbi.DataViewValueColumn) => !!c.source?.roles?.[role];
    const periodColumns = (categorical?.categories ?? []).filter((c) => c.source?.roles?.period);
    const itemColumn = values?.source?.roles?.item ? values.source : undefined;
    const xSource = values?.find(roleOf("x"))?.source;
    const ySource = values?.find(roleOf("y"))?.source;
    if (!values || !xSource || !ySource || (!periodColumns.length && !itemColumn)) return emptyModel(MESSAGES.fields);

    const sizeSource = values.find(roleOf("size"))?.source;
    const periods = periodsOf(periodColumns);
    const rowCount = periodColumns.length ? periodColumns[0].values.length : (values[0]?.values.length ?? 0);
    const periodName = periodColumns.map((c) => c.source.displayName ?? "").join(" ");
    const itemText = nameTextOf(formatOfColumn(itemColumn));
    const fullText = (source: powerbi.DataViewMetadataColumn) => valueTextOf(numberValueFormatOf(formatOfColumn(source)), BLANK_TEXT);
    const xText = fullText(xSource);
    const yText = fullText(ySource);
    const sizeText = sizeSource && fullText(sizeSource);
    const xName = xSource.displayName ?? "";
    const yName = ySource.displayName ?? "";
    const sizeName = sizeSource?.displayName ?? "";
    const extraText = new Map(values.filter(roleOf("tooltips")).map((c) => [c.source.queryName, valueTextOf(formatOfColumn(c.source), BLANK_TEXT)]));

    const items: Item[] = [];
    const colorTargets: ColorTarget[] = [];
    let negativeSize = false;
    let sizeMax = 0;
    let first: Point | null = null;
    let last: Point | null = null;

    const groups = itemColumn ? values.grouped() : [{ values: [...values] } as powerbi.DataViewValueColumnGroup];
    const nameOf = (group: powerbi.DataViewValueColumnGroup) => (itemColumn ? itemText(group.name) : "");
    // テーマの色は、保存した色のある項目や点の無い項目の分も取る。Desktop は呼んだ順に色を割り当てるので、
    // 取らないと後ろの項目の色がずれる
    const themeColors = colorOrder.assign(host.colorPalette, itemColumn?.queryName, groups.map(nameOf));
    for (const group of groups) {
        const name = nameOf(group);
        const themeColor = themeColors.get(name)!;
        const xs = group.values.find(roleOf("x"));
        const ys = group.values.find(roleOf("y"));
        if (!xs || !ys) continue;
        const sizes = group.values.find(roleOf("size"));
        const extras = group.values.filter(roleOf("tooltips"));
        const drawn = [xs, ys, ...(sizes ? [sizes] : [])];
        const hasHighlights = drawn.some((c) => c.highlights);
        const index = items.length;
        const points: Point[] = [];
        for (let row = 0; row < rowCount; row++) {
            const x = numberOf(xs.values[row]);
            const y = numberOf(ys.values[row]);
            if (x === null || y === null) continue;
            const size = sizes ? numberOf(sizes.values[row]) : null;
            const builder = host.createSelectionIdBuilder();
            if (periodColumns.length) builder.withCategory(periodColumns[0], row);
            if (itemColumn) builder.withSeries(values, group);
            const periodText = periods.texts[row] ?? "";
            const tooltip: VisualTooltipDataItem[] = [];
            if (itemColumn) tooltip.push({ displayName: itemColumn.displayName ?? "", value: name });
            if (periodColumns.length) tooltip.push({ displayName: periodName, value: periodText });
            tooltip.push({ displayName: xName, value: xText(x) }, { displayName: yName, value: yText(y) });
            if (sizes) tooltip.push({ displayName: sizeName, value: sizeText!(sizes.values[row]) });
            for (const extra of extras) tooltip.push({ displayName: extra.source.displayName ?? "", value: extraText.get(extra.source.queryName)!(extra.values[row]) });
            negativeSize ||= size !== null && size < 0;
            const point: Point = {
                key: `${index}-${periods.order[row] ?? 0}`,
                item: index,
                period: periods.order[row] ?? 0,
                periodText,
                x,
                y,
                size: size === null ? null : Math.abs(size),
                highlighted: !hasHighlights || drawn.some((c) => numberOf(c.highlights?.[row]) !== null),
                selectionId: builder.createSelectionId(),
                tooltip,
            };
            sizeMax = Math.max(sizeMax, point.size ?? 0);
            if (!first || point.period < first.period) first = point;
            if (!last || point.period > last.period) last = point;
            points.push(point);
        }
        if (!points.length) continue;
        points.sort((a, b) => a.period - b.period);
        const selectionId = itemColumn ? host.createSelectionIdBuilder().withSeries(values, group).createSelectionId() : null;
        const color = savedColor(group.objects ?? (itemColumn ? undefined : dataView?.metadata?.objects)) ?? themeColor;
        items.push({ name, color, points, selectionId });
        // 項目の欄が無いときの色は、ビジュアル全体の設定に保存する
        colorTargets.push({ name: name || "カラー", color, selector: selectionId ? (selectionId.getSelector() as powerbi.data.Selector) : (null as unknown as powerbi.data.Selector) });
    }
    if (!items.length) return emptyModel(MESSAGES.empty);

    const warnings: VisualWarning[] = [];
    if (rowCount >= PERIOD_LIMIT)
        warnings.push({ title: "すべての時期を読み込めていません", detail: "時期が 1,000 に達したので、新しい時期から 1,000 で表示しています。年や年月などの粗い列にするか、フィルターで減らしてください。" });
    if (groups.length >= ITEM_LIMIT) warnings.push({ title: "すべての項目を読み込めていません", detail: "項目が 500 に達したので、先頭の 500 で表示しています。フィルターで減らしてください。" });
    if (negativeSize) warnings.push({ title: "サイズにマイナスの値があります", detail: "円の面積は絶対値で表示しています。実際の値はツールヒントで確認してください。" });

    return {
        message: "",
        items,
        x: { name: xName, format: formatOfColumn(xSource) },
        y: { name: yName, format: formatOfColumn(ySource) },
        size: sizeSource && sizeMax > 0 ? { name: sizeName, format: formatOfColumn(sizeSource), max: sizeMax } : null,
        periodRange: periodColumns.length && first && last && first.period < last.period ? [first.periodText, last.periodText] : null,
        colorTargets,
        warnings,
    };
}
