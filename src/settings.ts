"use strict";

/**
 * 書式ペイン。カードの name とスライスの name は capabilities.json の objects と完全に一致させる
 * （ずれてもエラーは出ず、書式ペインの変更が値に反映されないだけになる）。
 */

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { blend } from "./shared/color";
import { NumberRange, applyNumberRanges, fontControl } from "./shared/formatCards";
import { AutoNumUpDown, dropdownValue } from "./shared/formatting";
import { FontValues, fontValuesOf } from "./shared/textStyle";
import { PRECISIONS, UNIT_TYPES } from "./shared/units";

import SimpleCard = formattingSettings.SimpleCard;
import Model = formattingSettings.Model;

export const SPLITS = { average: "average", median: "median", value: "value" } as const;
export type Split = (typeof SPLITS)[keyof typeof SPLITS];

export const SPLIT_ITEMS: powerbi.IEnumMember[] = [
    { value: SPLITS.average, displayName: "平均" },
    { value: SPLITS.median, displayName: "中央値" },
    { value: SPLITS.value, displayName: "指定値" },
];

export const DEFAULTS = {
    lineWidth: 2,
    textColor: "#605E5C",
    fontFamily: "Segoe UI",
    fontSize: 9,
};

/** 書式ペインの欄と描画の両方で使用する数値の範囲 */
export const NUMBER_RANGES: Record<"bubbles.maxSize" | "trail.width", NumberRange> = {
    "bubbles.maxSize": [6, 300],
    "trail.width": [1, 10],
};

/** 書式ペインに色の欄を並べる項目の数の上限 */
export const MAX_COLOR_ITEMS = 50;

const colorPicker = (name: string, displayName: string, value: string, description?: string) =>
    new formattingSettings.ColorPicker({ name, displayName, description, value: { value } });
const toggle = (name: string, displayName: string, value: boolean, description?: string) =>
    new formattingSettings.ToggleSwitch({ name, displayName, description, value });
const autoNumber = (name: string, displayName: string, description: string) => new AutoNumUpDown({ name, displayName, description, value: undefined });

class BubblesCardSettings extends SimpleCard {
    name = "bubbles";
    displayName = "バブル";

    maxSize = autoNumber("maxSize", "最大の直径 (px)", "サイズが一番大きい円の直径。ほかの円は、面積がサイズの値に比例する大きさになる。空欄ではビジュアルの大きさに合わせる");
    copyButton = toggle("copyButton", "画像としてコピー", true, "マウスを乗せたときに、右下にコピーのボタンを表示する");

    slices = [this.maxSize, this.copyButton];
}

/** 項目ごとの色。欄はデータの項目から作る */
class ColorsCardSettings extends SimpleCard {
    name = "dataPoint";
    displayName = "色";
    slices: formattingSettings.ColorPicker[] = [];
}

class TrailCardSettings extends SimpleCard {
    name = "trail";
    displayName = "線";

    show = toggle("show", "線", true);
    topLevelSlice = this.show;
    width = new formattingSettings.NumUpDown({ name: "width", displayName: "幅 (px)", value: DEFAULTS.lineWidth });
    arrows = toggle("arrows", "矢印", true, "時期の進む向きを矢印で表示する");

    slices = [this.width, this.arrows];
}

class LabelsCardSettings extends SimpleCard {
    name = "labels";
    displayName = "ラベル";

    show = toggle("show", "ラベル", true);
    topLevelSlice = this.show;
    period = toggle("period", "時期", true, "項目ごとに、最初と最新の時期を表示する");
    font = fontControl({ controlName: "labelsFont", displayName: "フォント", size: DEFAULTS.fontSize });
    fontColor = colorPicker("fontColor", "フォントの色", DEFAULTS.textColor, "円の外に表示する時期の色。項目の名前は、円と同じ色にする");

    slices = [this.period, this.font, this.fontColor];
}

class QuadrantsCardSettings extends SimpleCard {
    name = "quadrants";
    displayName = "4 区画";

    show = toggle("show", "4 区画", false);
    topLevelSlice = this.show;
    split = new formattingSettings.ItemDropdown({
        name: "split",
        displayName: "区切り",
        description: "平均と中央値は、項目ごとの最新の値から計算する",
        items: SPLIT_ITEMS,
        value: SPLIT_ITEMS[0],
    });
    xValue = autoNumber("xValue", "X 軸の値", "空欄では平均の位置で区切る");
    yValue = autoNumber("yValue", "Y 軸の値", "空欄では平均の位置で区切る");
    topLeft = new formattingSettings.TextInput({ name: "topLeft", displayName: "左上の名前", value: "", placeholder: "" });
    topRight = new formattingSettings.TextInput({ name: "topRight", displayName: "右上の名前", value: "", placeholder: "" });
    bottomLeft = new formattingSettings.TextInput({ name: "bottomLeft", displayName: "左下の名前", value: "", placeholder: "" });
    bottomRight = new formattingSettings.TextInput({ name: "bottomRight", displayName: "右下の名前", value: "", placeholder: "" });
    font = fontControl({ controlName: "quadrantsFont", displayName: "フォント", size: DEFAULTS.fontSize });
    fontColor = colorPicker("fontColor", "フォントの色", DEFAULTS.textColor);

    slices = [this.split, this.xValue, this.yValue, this.topLeft, this.topRight, this.bottomLeft, this.bottomRight, this.font, this.fontColor];
}

class AxisCardSettings extends SimpleCard {
    titleShow = toggle("titleShow", "タイトル", true);
    min = autoNumber("min", "最小値", "空欄では、すべての円が収まる範囲にする");
    max = autoNumber("max", "最大値", "空欄では、すべての円が収まる範囲にする");
    unit = new formattingSettings.ItemDropdown({ name: "unit", displayName: "表示単位", items: UNIT_TYPES, value: UNIT_TYPES[0] });
    precision = new formattingSettings.ItemDropdown({ name: "precision", displayName: "値の小数点以下の桁数", items: PRECISIONS, value: PRECISIONS[0] });
    font: formattingSettings.FontControl;
    fontColor = colorPicker("fontColor", "フォントの色", DEFAULTS.textColor);

    constructor(name: string, displayName: string) {
        super();
        this.name = name;
        this.displayName = displayName;
        this.font = fontControl({ controlName: `${name}Font`, displayName: "フォント", size: DEFAULTS.fontSize });
        this.slices = [this.titleShow, this.min, this.max, this.unit, this.precision, this.font, this.fontColor];
    }
}

class LegendCardSettings extends SimpleCard {
    name = "legend";
    displayName = "凡例";

    show = toggle("show", "凡例", true, "円の大きさと、時期の進む向きの説明を上に表示する");
    topLevelSlice = this.show;
    font = fontControl({ controlName: "legendFont", displayName: "フォント", size: DEFAULTS.fontSize });
    fontColor = colorPicker("fontColor", "フォントの色", DEFAULTS.textColor);

    slices = [this.font, this.fontColor];
}

/** 色の欄を作る項目 */
export interface ColorTarget {
    name: string;
    color: string;
    selector: powerbi.data.Selector;
}

export interface ThemeColors {
    foreground: string;
    background: string;
}

export class VisualFormattingSettingsModel extends Model {
    bubbles = new BubblesCardSettings();
    colors = new ColorsCardSettings();
    trail = new TrailCardSettings();
    labels = new LabelsCardSettings();
    quadrants = new QuadrantsCardSettings();
    xAxis = new AxisCardSettings("xAxis", "X 軸");
    yAxis = new AxisCardSettings("yAxis", "Y 軸");
    legend = new LegendCardSettings();
    cards = [this.bubbles, this.colors, this.trail, this.labels, this.quadrants, this.xAxis, this.yAxis, this.legend];

    constructor() {
        super();
        applyNumberRanges(this.cards, NUMBER_RANGES);
    }

    /** 保存されていない文字の色を、テーマの色にする（書式ペインにもその色を表示する） */
    applyTheme(theme: ThemeColors, objects: powerbi.DataViewObjects | undefined): void {
        const text = blend(theme.foreground, theme.background, 0.25);
        for (const card of [this.labels, this.quadrants, this.xAxis, this.yAxis, this.legend]) {
            if (objects?.[card.name]?.fontColor === undefined) card.fontColor.value = { value: text };
        }
    }

    /** 項目ごとの色の欄を作り、効かない欄を隠す */
    syncData(targets: ColorTarget[]): void {
        this.colors.slices = targets
            .slice(0, MAX_COLOR_ITEMS)
            .map(({ name, color, selector }) => new formattingSettings.ColorPicker({ name: "fill", displayName: name, value: { value: color }, selector }));
        const byValue = dropdownValue(this.quadrants.split, SPLITS.average) === SPLITS.value;
        this.quadrants.xValue.visible = byValue;
        this.quadrants.yValue.visible = byValue;
    }
}

export interface TextLook {
    font: FontValues;
    color: string;
}

export interface AxisLook extends TextLook {
    titleShow: boolean;
    min: number | null;
    max: number | null;
    unit: string;
    precision: string;
}

/** 描画に渡す設定 */
export interface Look {
    maxSize: number | null;
    copyButton: boolean;
    trail: { show: boolean; width: number; arrows: boolean };
    labels: TextLook & { show: boolean; period: boolean };
    quadrants: TextLook & { show: boolean; split: Split; x: number | null; y: number | null; names: [string, string, string, string] };
    x: AxisLook;
    y: AxisLook;
    legend: TextLook & { show: boolean };
}

const finite = (value: number | undefined | null): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);
const within = (value: number, key: keyof typeof NUMBER_RANGES) => Math.max(NUMBER_RANGES[key][0], Math.min(NUMBER_RANGES[key][1], value));

export function lookOf(settings: VisualFormattingSettingsModel, highContrast?: { foreground: string }): Look {
    const { bubbles, trail, labels, quadrants, xAxis, yAxis, legend } = settings;
    const textOf = (card: { font: formattingSettings.FontControl; fontColor: formattingSettings.ColorPicker }): TextLook => ({
        font: fontValuesOf(card.font, DEFAULTS.fontFamily, DEFAULTS.fontSize),
        color: highContrast?.foreground ?? (card.fontColor.value?.value || DEFAULTS.textColor),
    });
    const axisOf = (card: AxisCardSettings): AxisLook => ({
        titleShow: card.titleShow.value,
        min: finite(card.min.value),
        max: finite(card.max.value),
        unit: dropdownValue(card.unit, "auto"),
        precision: dropdownValue(card.precision, "auto"),
        ...textOf(card),
    });
    const maxSize = finite(bubbles.maxSize.value);
    const split = dropdownValue(quadrants.split, SPLITS.average);
    return {
        maxSize: maxSize === null ? null : within(maxSize, "bubbles.maxSize"),
        copyButton: bubbles.copyButton.value,
        trail: { show: trail.show.value, width: within(finite(trail.width.value) ?? DEFAULTS.lineWidth, "trail.width"), arrows: trail.arrows.value },
        labels: { show: labels.show.value, period: labels.period.value, ...textOf(labels) },
        quadrants: {
            show: quadrants.show.value,
            split: split === SPLITS.median || split === SPLITS.value ? split : SPLITS.average,
            x: finite(quadrants.xValue.value),
            y: finite(quadrants.yValue.value),
            names: [quadrants.topLeft.value ?? "", quadrants.topRight.value ?? "", quadrants.bottomLeft.value ?? "", quadrants.bottomRight.value ?? ""],
            ...textOf(quadrants),
        },
        x: axisOf(xAxis),
        y: axisOf(yAxis),
        legend: { show: legend.show.value, ...textOf(legend) },
    };
}
