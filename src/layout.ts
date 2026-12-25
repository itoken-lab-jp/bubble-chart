"use strict";

/** 描画する位置と大きさの計算。React と DOM に依存しない */

import { scaleLinear } from "d3-scale";
import { formatPercent, groupingOf, rateFormatOf } from "./shared/numberFormat";
import { FontSpec, PT_TO_PX, measureTextWidth, truncateToWidth } from "./shared/text";
import { FontValues } from "./shared/textStyle";
import { fitTicks, recommendedTickCount, rowTicks, ticksUpTo } from "./shared/ticks";
import { formatValue, resolveUnit } from "./shared/units";
import { AxisLook, Look, SPLITS } from "./settings";
import { Item, Measure, Point, ViewModel } from "./viewModel";

export interface Box {
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface Tick {
    value: number;
    text: string;
    at: number;
    /** 数字の中央の位置 */
    textAt: number;
}

export interface Bubble {
    point: Point;
    cx: number;
    cy: number;
    r: number;
    /** 塗りの濃さ。古い時期ほど薄い */
    fillOpacity: number;
    latest: boolean;
}

export interface Segment {
    key: string;
    from: Bubble;
    to: Bubble;
    /** 線の両端。円の縁から縁まで。円が少しだけ重なるときは null */
    line: [number, number, number, number] | null;
    /** 円の上に描画するか。円が大きく重なるときは、中心から中心までの線を円の上に描画する */
    over: boolean;
    /** 矢印の三角形の頂点。省くときは null */
    arrow: string | null;
}

export interface Label {
    key: string;
    item: number;
    point: Point;
    lines: string[];
    /** 1 行目の文字の中央の高さ */
    x: number;
    y: number;
    anchor: "start" | "middle" | "end";
    inside: boolean;
    /** 名前のラベルか（時期だけのラベルではないか） */
    named: boolean;
}

export interface Quadrants {
    /** 区切りの位置。描画する範囲の外なら null */
    x: number | null;
    y: number | null;
    names: { text: string; x: number; y: number; anchor: "start" | "end" }[];
}

export interface LegendCircle {
    r: number;
    text: string;
}

export interface Layout {
    plot: Box;
    xTicks: Tick[];
    yTicks: Tick[];
    xTitle: string;
    yTitle: string;
    yTitleX: number;
    xTitleY: number;
    xTickY: number;
    bubbles: Bubble[];
    segments: Segment[];
    labels: Label[];
    quadrants: Quadrants | null;
    legend: { height: number; size: { name: string; circles: LegendCircle[] } | null; period: [string, string] | null };
}

export const fontSpecOf = (font: FontValues): FontSpec => ({ ...font, size: font.size * PT_TO_PX });

const MIN_RADIUS = 2.5;
/** サイズの欄が無いときの円の半径 */
const PLAIN_RADIUS = 7;
const OLDEST_OPACITY = 0.18;
const LATEST_OPACITY = 0.85;
/** 描画する範囲に残す最小の長さ */
const MIN_PLOT = 20;
/** 矢印を付ける間隔 (px)。時期が多いときに、矢印が連なって線が読めなくなるのを防ぐ */
const ARROW_SPACING = 26;
const LINE_GAP = 1.2;

/** 円の面積の合計の上限。描画する広さに対する割合 */
const COVER_SHARE = 0.1;

/**
 * サイズが一番大きい円の半径の既定。ビジュアルの短い辺に合わせ、円が多いときは面積の合計が広さの 1 割になるまで小さくする。
 * shares は、一番大きい円を 1 とした面積の合計
 */
export function autoMaxRadius(width: number, height: number, shares: number): number {
    const bySide = Math.min(34, Math.min(width, height) * 0.07);
    const byCover = Math.sqrt((width * height * COVER_SHARE) / (Math.PI * Math.max(1, shares)));
    return Math.max(6, Math.min(bySide, byCover));
}

export function radiusOf(size: number | null, max: number | null, maxRadius: number): number {
    if (max === null) return Math.min(PLAIN_RADIUS, maxRadius);
    return Math.max(MIN_RADIUS, maxRadius * Math.sqrt((size ?? 0) / max));
}

/** 値の書き方。率の書式は % のまま、ほかは表示単位（万・億など）で割る */
export function shortFormat(format: string | undefined, bound: number, unitKey = "auto", precision = "auto"): (value: number) => string {
    const rate = rateFormatOf(format);
    const grouping = groupingOf(format);
    if (rate) return (v) => formatPercent(v, precision, rate.digits, undefined, rate, grouping);
    const unit = resolveUnit(unitKey, bound, "japanese", precision);
    // 0 には単位を付けない（-0 も 0 と書く）
    return (v) => (v ? `${formatValue(v, unit.divisor, precision, grouping)}${unit.unitWord}` : formatValue(0, 1, precision, grouping));
}

/**
 * すべての円が収まる軸の範囲。0 以上の値だけで、最小値が最大値の 4 割以下なら 0 から始める。
 * 最小値・最大値の指定があれば、その側は指定のまま（はみ出す円は切れる）
 */
export function domainOf(points: { value: number; r: number }[], length: number, min: number | null, max: number | null): [number, number] {
    let lo = Infinity;
    let hi = -Infinity;
    for (const { value } of points) {
        lo = Math.min(lo, value);
        hi = Math.max(hi, value);
    }
    if (lo >= 0 && lo <= hi * 0.4) lo = 0;
    if (hi <= 0 && hi >= lo * 0.4) hi = 0;
    if (lo === hi) {
        const pad = Math.abs(lo) * 0.1 || 1;
        lo -= pad;
        hi += pad;
    }
    let d0 = min ?? lo;
    let d1 = max ?? hi;
    // 指定が逆のときは、指定が無いものとして扱う
    if (d0 >= d1) [d0, d1, min, max] = [lo, hi, null, null];
    for (let pass = 0; pass < 12; pass++) {
        const unit = (d1 - d0) / Math.max(1, length);
        let n0 = d0;
        let n1 = d1;
        for (const { value, r } of points) {
            const pad = Math.min(r + 2, length * 0.4) * unit;
            if (min === null) n0 = Math.min(n0, value - pad);
            if (max === null) n1 = Math.max(n1, value + pad);
        }
        const settled = n0 >= d0 - unit * 0.1 && n1 <= d1 + unit * 0.1;
        d0 = n0;
        d1 = n1;
        if (settled) break;
    }
    return [d0, d1];
}

/** 軸の目盛りの値。値がすべて 0 以上なら、円の余白のために広げたマイナスの範囲には目盛りを付けない */
function tickValues(domain: [number, number], nonNegative: boolean, count: number, text: (v: number) => string): number[] {
    return ticksUpTo(domain, count, (vs) => vs.map(text)).filter((v) => !nonNegative || v >= 0);
}

/** 1・2・5 × 10 の累乗のうち、value 以下で一番大きいもの */
export function niceFloor(value: number): number {
    const base = Math.pow(10, Math.floor(Math.log10(value)));
    const lead = value / base;
    return (lead >= 5 ? 5 : lead >= 2 ? 2 : 1) * base;
}

/** 三角形の矢印。tip が先端、dx・dy は向き（長さ 1） */
function arrowPoints(tipX: number, tipY: number, dx: number, dy: number, length: number, half: number): string {
    const bx = tipX - dx * length;
    const by = tipY - dy * length;
    return [
        [tipX, tipY],
        [bx - dy * half, by + dx * half],
        [bx + dy * half, by - dx * half],
    ]
        .map((p) => p.map((v) => v.toFixed(1)).join(","))
        .join(" ");
}

function segmentsOf(bubbles: Bubble[], width: number, arrows: boolean): Segment[] {
    const head = 5 + width * 2;
    const half = 2.5 + width;
    let since = Infinity;
    return bubbles.slice(1).map((to, i) => {
        const from = bubbles[i];
        const dx = to.cx - from.cx;
        const dy = to.cy - from.cy;
        const distance = Math.hypot(dx, dy);
        const key = to.point.key;
        if (distance < 0.5) return { key, from, to, line: null, over: false, arrow: null };
        const ux = dx / distance;
        const uy = dy / distance;
        const visible = distance - from.r - to.r;
        since += distance;
        const wanted = arrows && (to.latest || since >= ARROW_SPACING);
        if (visible >= head + 1) {
            if (wanted) since = 0;
            const tip = to.r + 1;
            const end = wanted ? tip + head - 1 : to.r;
            return {
                key,
                from,
                to,
                line: [from.cx + ux * from.r, from.cy + uy * from.r, to.cx - ux * end, to.cy - uy * end],
                over: false,
                arrow: wanted ? arrowPoints(to.cx - ux * tip, to.cy - uy * tip, ux, uy, head, half) : null,
            };
        }
        // 円が接しているか重なっている。2 つの縁の中間に矢印だけを置き、大きく重なるときは円の上に線も描画する。
        // 中心どうしが近すぎるときは、矢印の向きが読めないので省く
        const heavy = distance < Math.max(from.r, to.r) * 1.2;
        const middle = heavy ? distance / 2 : (from.r + (distance - to.r)) / 2;
        const arrow = wanted && distance >= head * 0.8;
        if (arrow) since = 0;
        return {
            key,
            from,
            to,
            line: heavy ? [from.cx, from.cy, to.cx, to.cy] : visible > 0 && !arrow ? [from.cx + ux * from.r, from.cy + uy * from.r, to.cx - ux * to.r, to.cy - uy * to.r] : null,
            over: heavy,
            arrow: arrow ? arrowPoints(from.cx + ux * (middle + head / 2), from.cy + uy * (middle + head / 2), ux, uy, head, half) : null,
        };
    });
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function circleHits(box: Box, c: Bubble): boolean {
    const nx = Math.max(box.x, Math.min(c.cx, box.x + box.width));
    const ny = Math.max(box.y, Math.min(c.cy, box.y + box.height));
    return (nx - c.cx) ** 2 + (ny - c.cy) ** 2 < c.r * c.r;
}

/** 線分が四角に掛かるか（4 px おきの点で見る） */
function lineHits(box: Box, [x1, y1, x2, y2]: [number, number, number, number]): boolean {
    if (Math.max(x1, x2) < box.x || Math.min(x1, x2) > box.x + box.width || Math.max(y1, y2) < box.y || Math.min(y1, y2) > box.y + box.height) return false;
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4));
    for (let i = 0; i <= steps; i++) {
        const x = x1 + ((x2 - x1) * i) / steps;
        const y = y1 + ((y2 - y1) * i) / steps;
        if (x >= box.x && x <= box.x + box.width && y >= box.y && y <= box.y + box.height) return true;
    }
    return false;
}

const DIRECTIONS: [number, number][] = [[1, 0], [-1, 0], [0, -1], [0, 1], [0.71, -0.71], [-0.71, -0.71], [0.71, 0.71], [-0.71, 0.71]];
/** 項目がこれより多いときは、全体の最初・最新と同じ時期の表示を省く（凡例で読める） */
const PERIOD_ITEMS = 8;
/** 時期だけのラベルを省く重なりの大きさ */
const PERIOD_COST_LIMIT = 4;

interface LabelInput {
    items: { item: Item; bubbles: Bubble[] }[];
    segments: Segment[];
    plot: Box;
    font: FontSpec;
    showPeriod: boolean;
    /** 最初と最新の時期。凡例にも表示する */
    range: [string, string] | null;
    showLine: boolean;
    reserved: Box[];
}

/**
 * ラベルの配置。名前は最新の円、時期は最初と最新の円だけに付ける。名前は円に入れば中、入らなければ周りの 8 方向のうち、
 * ほかの円と線に重なりにくい所に置く。ラベルどうしが重なる場合は省く（大きい円を優先する）
 */
function labelsOf({ items, segments, plot, font, showPeriod, range, showLine, reserved }: LabelInput): Label[] {
    const crowded = range !== null && items.length > PERIOD_ITEMS;
    const periodText = (point: Point, end: 0 | 1) => (!showPeriod || (crowded && point.periodText === range[end]) ? "" : point.periodText);
    const placed: Box[] = [...reserved];
    const all = items.flatMap((i) => i.bubbles);
    const lineHeight = font.size * LINE_GAP;
    const labels: Label[] = [];

    const place = (bubble: Bubble, text: string, prefer: [number, number] | null, named: boolean) => {
        const width = measureTextWidth(text, font);
        const height = font.size * 1.15;
        let best: { cost: number; box: Box; dir: [number, number] } | null = null;
        const directions = prefer ? [...DIRECTIONS].sort((a, b) => b[0] * prefer[0] + b[1] * prefer[1] - (a[0] * prefer[0] + a[1] * prefer[1])) : DIRECTIONS;
        directions.forEach((dir, order) => {
            const gap = bubble.r + 4;
            const ax = bubble.cx + dir[0] * gap;
            const ay = bubble.cy + dir[1] * gap;
            const x = dir[0] > 0.1 ? ax : dir[0] < -0.1 ? ax - width : ax - width / 2;
            const y = dir[1] > 0.9 ? ay : dir[1] < -0.9 ? ay - height : ay - height / 2;
            const box = { x, y, width, height };
            if (x < plot.x || y < plot.y || x + width > plot.x + plot.width || y + height > plot.y + plot.height) return;
            if (placed.some((p) => overlaps(p, box))) return;
            let cost = order * 0.3;
            for (const other of all) if (other !== bubble && circleHits(box, other)) cost += other.latest ? 4 : 2;
            if (showLine) for (const s of segments) if (s.line && lineHits(box, s.line)) cost += 1;
            if (!best || cost < best.cost) best = { cost, box, dir };
        });
        if (!best) return;
        const { cost, box } = best as { cost: number; box: Box };
        if (!named && cost > PERIOD_COST_LIMIT) return;
        placed.push(box);
        labels.push({ key: `${bubble.point.key}-${named ? "name" : "period"}`, item: bubble.point.item, point: bubble.point, lines: [text], x: box.x, y: box.y + height / 2, anchor: "start", inside: false, named });
    };

    const bySize = [...items].sort((a, b) => b.bubbles[b.bubbles.length - 1].r - a.bubbles[a.bubbles.length - 1].r);
    const outside: { bubble: Bubble; text: string; prefer: [number, number] | null }[] = [];
    for (const { item, bubbles } of bySize) {
        const latest = bubbles[bubbles.length - 1];
        const period = periodText(latest.point, 1);
        const lines = [item.name, period].filter(Boolean);
        if (!lines.length) continue;
        const widest = lines.reduce((most, line) => Math.max(most, measureTextWidth(line, font)), 0);
        // 四隅が円に収まるか
        const fits = Math.hypot(widest / 2, (lineHeight * lines.length) / 2) <= latest.r - 1;
        // ほかの円が上に重なる位置では、円の中に置くと読めない
        const covered = all.some((b) => b.point.item !== item.points[0].item && b.r <= latest.r && Math.hypot(b.cx - latest.cx, b.cy - latest.cy) < b.r + latest.r * 0.7);
        if (fits && !covered) {
            labels.push({ key: `${latest.point.key}-name`, item: latest.point.item, point: latest.point, lines, x: latest.cx, y: latest.cy - ((lines.length - 1) * lineHeight) / 2, anchor: "middle", inside: true, named: true });
            placed.push({ x: latest.cx - widest / 2, y: latest.cy - (lineHeight * lines.length) / 2, width: widest, height: lineHeight * lines.length });
        } else {
            const previous = bubbles[bubbles.length - 2];
            const d = previous ? Math.hypot(latest.cx - previous.cx, latest.cy - previous.cy) : 0;
            outside.push({ bubble: latest, text: lines.join(" "), prefer: d > 1 ? [(latest.cx - previous.cx) / d, (latest.cy - previous.cy) / d] : null });
        }
    }
    for (const { bubble, text, prefer } of outside) place(bubble, text, prefer, true);
    if (showPeriod) {
        for (const { bubbles } of bySize) {
            if (bubbles.length < 2) continue;
            const [start, next] = bubbles;
            const d = Math.hypot(next.cx - start.cx, next.cy - start.cy);
            const text = periodText(start.point, 0);
            if (text) place(start, text, d > 1 ? [(start.cx - next.cx) / d, (start.cy - next.cy) / d] : null, false);
        }
    }
    return labels;
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = sorted.length >> 1;
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** 4 区画の区切りの値。平均と中央値は、項目ごとの最新の点から計算する */
export function splitValues(items: Item[], look: Look["quadrants"]): { x: number; y: number } {
    const latest = items.map((i) => i.points[i.points.length - 1]);
    const middle = (values: number[]) => (look.split === SPLITS.median ? median(values) : values.reduce((a, b) => a + b, 0) / values.length);
    const x = middle(latest.map((p) => p.x));
    const y = middle(latest.map((p) => p.y));
    return look.split === SPLITS.value ? { x: look.x ?? x, y: look.y ?? y } : { x, y };
}

const QUADRANT_PAD = 6;

/**
 * 区画の名前の位置。外側の角を基本にし、円と重なるときは、区画の中で円との重なりが一番小さい位置にする
 * （同じなら外側の角に近い方）。area は区画の余白を除いた範囲
 */
function nameBox(area: Box, size: { width: number; height: number }, isRight: boolean, isBottom: boolean, bubbles: Bubble[]): Box {
    const roomX = Math.max(0, area.width - size.width);
    const roomY = Math.max(0, area.height - size.height);
    const outer = { x: isRight ? area.x + area.width - size.width : area.x, y: isBottom ? area.y + area.height - size.height : area.y };
    const steps = [0, 0.25, 0.5, 0.75, 1];
    let best: Box = { ...outer, ...size };
    let least = Infinity;
    for (const [dx, dy] of steps.flatMap((y) => steps.map((x) => [x * roomX, y * roomY])).sort((a, b) => a[0] + a[1] - (b[0] + b[1]))) {
        const box = { ...size, x: outer.x + (isRight ? -dx : dx), y: outer.y + (isBottom ? -dy : dy) };
        const overlap = bubbles.reduce((sum, b) => {
            const x = Math.max(box.x, Math.min(b.cx, box.x + box.width));
            const y = Math.max(box.y, Math.min(b.cy, box.y + box.height));
            return sum + Math.max(0, b.r + 1 - Math.hypot(b.cx - x, b.cy - y));
        }, 0);
        if (overlap < least) {
            least = overlap;
            best = box;
        }
        if (overlap === 0) break;
    }
    return best;
}

export function layoutChart(viewModel: ViewModel, look: Look, width: number, height: number): Layout {
    const points = viewModel.items.flatMap((i) => i.points);
    const sizeMax = viewModel.size?.max ?? null;
    const maxRadius = look.maxSize !== null ? look.maxSize / 2 : autoMaxRadius(width, height, sizeMax === null ? points.length : points.reduce((sum, p) => sum + (p.size ?? 0) / sizeMax, 0));
    const radius = (p: Point) => radiusOf(p.size, sizeMax, maxRadius);

    // 凡例：大きさの見本の円は、一番大きい円の 3 割の値と、その 4 分の 1
    const legendFont = fontSpecOf(look.legend.font);
    const circles: LegendCircle[] = [];
    if (look.legend.show && viewModel.size) {
        const { max, format } = viewModel.size;
        const big = niceFloor(max * 0.4);
        const small = niceFloor(big / 4);
        const text = shortFormat(format, small);
        for (const v of [small, big]) circles.push({ r: radiusOf(v, max, maxRadius), text: text(v) });
    }
    const hasLegend = look.legend.show && (circles.length > 0 || (viewModel.periodRange !== null && look.trail.show));
    const legendHeight = hasLegend ? Math.ceil(Math.max(legendFont.size + 8, (circles[1]?.r ?? 0) * 2 + 6)) : 0;

    // 軸。目盛りの数字の幅は描画する高さで決まるので、高さを先に決める
    const xFont = fontSpecOf(look.x.font);
    const yFont = fontSpecOf(look.y.font);
    const xTitleHeight = look.x.titleShow && viewModel.x.name ? xFont.size + 8 : 0;
    const bottom = xFont.size + 8 + xTitleHeight;
    const top = legendHeight + (hasLegend ? 6 : 4);
    const plotHeight = Math.max(MIN_PLOT, height - top - bottom);
    const axis = (measure: Measure, axisLook: AxisLook, valueOf: (p: Point) => number, length: number) => {
        // 自動の単位は最大値の 10 分の 1 で選ぶ。最大値で選ぶと、0.2億・0.4億 のように小さい側が読みにくくなる
        const domain = domainOf(points.map((p) => ({ value: valueOf(p), r: radius(p) })), length, axisLook.min, axisLook.max);
        const text = shortFormat(measure.format, Math.max(Math.abs(domain[0]), Math.abs(domain[1])) / 10, axisLook.unit, axisLook.precision);
        return { domain, text, nonNegative: axisLook.min === null && points.every((p) => valueOf(p) >= 0) };
    };
    const y = axis(viewModel.y, look.y, (p) => p.y, plotHeight);
    const yValues = rowTicks((count) => tickValues(y.domain, y.nonNegative, count, y.text), recommendedTickCount(plotHeight, "vertical"), plotHeight, yFont.size * 1.4);
    const yTickWidth = yValues.reduce((most, v) => Math.max(most, measureTextWidth(y.text(v), yFont)), 0);
    const yTitleWidth = look.y.titleShow && viewModel.y.name ? yFont.size + 6 : 0;
    const left = Math.ceil(yTitleWidth + yTickWidth + 8);
    const plot: Box = { x: left, y: top, width: Math.max(MIN_PLOT, width - left - 4), height: plotHeight };

    const x = axis(viewModel.x, look.x, (p) => p.x, plot.width);
    const scaleX = scaleLinear().domain(x.domain).range([plot.x, plot.x + plot.width]);
    const scaleY = scaleLinear().domain(y.domain).range([plot.y + plot.height, plot.y]);
    const xWidths = (vs: number[]) => vs.reduce((most, v) => Math.max(most, measureTextWidth(x.text(v), xFont)), 0);
    const xValues = fitTicks(
        (count) => tickValues(x.domain, x.nonNegative, count, x.text),
        recommendedTickCount(plot.width, "horizontal"),
        (vs) => (vs.length > 1 ? scaleX(vs[1]) - scaleX(vs[0]) : Infinity),
        (vs) => xWidths(vs) + 12
    );

    const drawn = viewModel.items.map((item) => {
        const count = item.points.length;
        const bubbles = item.points.map(
            (point, i): Bubble => ({
                point,
                cx: scaleX(point.x),
                cy: scaleY(point.y),
                r: radius(point),
                fillOpacity: count === 1 ? LATEST_OPACITY : OLDEST_OPACITY + (LATEST_OPACITY - OLDEST_OPACITY) * Math.pow(i / (count - 1), 1.4),
                latest: i === count - 1,
            })
        );
        return { item, bubbles };
    });
    const segments = look.trail.show ? drawn.flatMap(({ bubbles }) => segmentsOf(bubbles, look.trail.width, look.trail.arrows)) : [];

    let quadrants: Quadrants | null = null;
    const reserved: Box[] = [];
    if (look.quadrants.show) {
        const at = splitValues(viewModel.items, look.quadrants);
        const inX = at.x > x.domain[0] && at.x < x.domain[1];
        const inY = at.y > y.domain[0] && at.y < y.domain[1];
        const font = fontSpecOf(look.quadrants.font);
        const middleX = scaleX(at.x);
        const middleY = scaleY(at.y);
        const right = plot.x + plot.width;
        const names = look.quadrants.names.flatMap((name, i) => {
            const isRight = i % 2 === 1;
            const isBottom = i >= 2;
            const room = (inX ? (isRight ? right - middleX : middleX - plot.x) : plot.width / 2) - QUADRANT_PAD * 2;
            const text = room > 0 ? truncateToWidth(name.trim(), room, font) : "";
            if (!text) return [];
            const textWidth = measureTextWidth(text, font);
            const innerX = inX ? middleX : plot.x + plot.width / 2;
            const innerY = inY ? middleY : plot.y + plot.height / 2;
            const [x0, x1] = isRight ? [innerX, right] : [plot.x, innerX];
            const [y0, y1] = isBottom ? [innerY, plot.y + plot.height] : [plot.y, innerY];
            const box = nameBox(
                { x: x0 + QUADRANT_PAD, y: y0 + QUADRANT_PAD, width: x1 - x0 - QUADRANT_PAD * 2, height: y1 - y0 - QUADRANT_PAD * 2 },
                { width: textWidth, height: font.size },
                isRight,
                isBottom,
                drawn.flatMap((d) => d.bubbles)
            );
            reserved.push(box);
            return [{ text, x: isRight ? box.x + textWidth : box.x, y: box.y + font.size / 2, anchor: isRight ? ("end" as const) : ("start" as const) }];
        });
        quadrants = { x: inX ? middleX : null, y: inY ? middleY : null, names };
    }

    const labels = look.labels.show
        ? labelsOf({ items: drawn, segments, plot, font: fontSpecOf(look.labels.font), showPeriod: look.labels.period, range: look.legend.show && look.trail.show ? viewModel.periodRange : null, showLine: look.trail.show, reserved })
        : [];

    // 小さい円が隠れないように、大きい円から描画する
    const bubbles = drawn.flatMap((d) => d.bubbles).sort((a, b) => b.r - a.r);
    const title = (axisLook: AxisLook, name: string, length: number, font: FontSpec) => (axisLook.titleShow ? truncateToWidth(name, length, font) : "");
    return {
        plot,
        xTicks: xValues.map((value) => {
            const text = x.text(value);
            const at = scaleX(value);
            // 右端の目盛りの数字は、切れない位置まで左に寄せる
            return { value, text, at, textAt: Math.min(at, width - measureTextWidth(text, xFont) / 2) };
        }),
        yTicks: yValues.map((value) => ({ value, text: y.text(value), at: scaleY(value), textAt: scaleY(value) })),
        xTitle: title(look.x, viewModel.x.name, plot.width, xFont),
        yTitle: title(look.y, viewModel.y.name, plot.height, yFont),
        yTitleX: yFont.size / 2 + 1,
        xTickY: plot.y + plot.height + 5 + xFont.size / 2,
        xTitleY: plot.y + plot.height + bottom - xFont.size / 2 - 2,
        bubbles,
        segments,
        labels,
        quadrants,
        legend: {
            height: legendHeight,
            size: circles.length ? { name: viewModel.size!.name, circles } : null,
            period: look.trail.show ? viewModel.periodRange : null,
        },
    };
}
