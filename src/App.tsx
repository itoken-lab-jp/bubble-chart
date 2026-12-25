"use strict";

import powerbi from "powerbi-visuals-api";
import * as React from "react";
import { CopyImageButton } from "./shared/CopyImageButton";
import { DARK_TEXT, blend, readableKeepingHue, readableText } from "./shared/color";
import { isClearKey, selectKeyDown } from "./shared/keyboard";
import { selectionLookup } from "./shared/selectionLookup";
import { measureTextWidth, truncateToWidth } from "./shared/text";
import { FontValues, fontStyleOf } from "./shared/textStyle";
import { DRAG_THRESHOLD, LassoMode, XY, insidePolygon, lassoModeOf } from "./lasso";
import { Bubble, Layout, Segment, fontSpecOf, layoutChart } from "./layout";
import { Look, TextLook } from "./settings";
import { MESSAGES, Point, ViewModel } from "./viewModel";

import ISelectionId = powerbi.visuals.ISelectionId;

export interface AppProps {
    viewModel: ViewModel;
    look: Look;
    viewport: powerbi.IViewport;
    theme: { foreground: string; background: string; highContrast: boolean };
    selectedIds: ISelectionId[];
    onSelect: (ids: ISelectionId[], multiSelect: boolean) => void;
    onClearSelection: () => void;
    onContextMenu: (ids: ISelectionId[], x: number, y: number) => void;
    onTooltip: (point: Point, x: number, y: number, move: boolean) => void;
    onTooltipHide: () => void;
    interactive: boolean;
    /** 編集中か。閲覧中は、フィールドが足りないときの案内を表示しない */
    editing: boolean;
    browserMenu?: boolean;
}

/** 選択されていない点・強調表示に該当しない点の濃さ */
const DIMMED = 0.2;
const PADDING = 4;

const textStyle = (font: FontValues, color: string): React.CSSProperties => ({ ...fontStyleOf(font), fill: color });
/** 文字の中央の高さから、ベースラインまでの長さ */
const DROP = 0.36;

/** 凡例：円の大きさの見本と、時期の進む向き。幅に入るものだけを左から並べる */
function Legend(props: { look: TextLook; legend: Layout["legend"]; width: number; ink: string; background: string; highContrast: boolean }): React.JSX.Element {
    const { look, legend, width, ink, background, highContrast } = props;
    const font = fontSpecOf(look.font);
    const middle = legend.height / 2;
    const style = textStyle(look.font, look.color);
    const widthOf = (text: string) => measureTextWidth(text, font);
    const nodes: React.ReactNode[] = [];
    let x = 1;
    const put = (key: string, text: string, gap: number) => {
        nodes.push(
            <text key={key} x={x} y={middle + font.size * DROP} style={style}>
                {text}
            </text>
        );
        x += widthOf(text) + gap;
    };
    if (legend.size) {
        const rest = legend.size.circles.reduce((sum, c) => sum + c.r * 2 + 5 + widthOf(c.text) + 12, 0);
        const name = truncateToWidth(legend.size.name, Math.max(0, width - rest - 10), font);
        if (name) put("name", name, 10);
        legend.size.circles.forEach((c, i) => {
            if (x + c.r * 2 + 5 + widthOf(c.text) > width) return;
            nodes.push(<circle key={`c${i}`} cx={x + c.r} cy={middle} r={c.r - 0.5} fill="none" stroke={ink} />);
            x += c.r * 2 + 5;
            put(`t${i}`, c.text, 12);
        });
        x += 12;
    }
    if (legend.period) {
        const [from, to] = legend.period;
        const r = Math.max(4, Math.round(font.size * 0.4));
        const arrow = 16;
        if (x + r * 4 + arrow + 14 + widthOf(from) + widthOf(to) <= width) {
            const fill = (amount: number) => (highContrast ? background : blend(background, ink, amount));
            put("from", from, 5);
            nodes.push(<circle key="old" cx={x + r} cy={middle} r={r - 0.5} fill={fill(0.18)} stroke={ink} />);
            x += r * 2 + 2;
            nodes.push(<path key="arrow" d={`M${x},${middle}H${x + arrow - 6}M${x + arrow - 6},${middle - 3.5}L${x + arrow},${middle}L${x + arrow - 6},${middle + 3.5}Z`} stroke={ink} strokeWidth={1.5} fill={ink} />);
            x += arrow + 3;
            nodes.push(<circle key="new" cx={x + r} cy={middle} r={r - 0.5} fill={highContrast ? ink : fill(0.85)} stroke={ink} />);
            x += r * 2 + 5;
            put("to", to, 0);
        }
    }
    return <g className="bc-legend">{nodes}</g>;
}

/** 矢印キーで移る先の点。左右は同じ項目の前後の時期、上下は前後の項目の近い時期 */
export function nextPoint(key: string, point: Point, items: ViewModel["items"]): Point | null {
    const own = items[point.item].points;
    if (key === "ArrowLeft" || key === "ArrowRight") return own[own.indexOf(point) + (key === "ArrowLeft" ? -1 : 1)] ?? null;
    if (key !== "ArrowUp" && key !== "ArrowDown") return null;
    const other = items[point.item + (key === "ArrowUp" ? -1 : 1)]?.points;
    if (!other) return null;
    return other.reduce((best, p) => (Math.abs(p.period - point.period) < Math.abs(best.period - point.period) ? p : best));
}

export function App(props: AppProps): React.JSX.Element {
    const { viewModel, look, viewport, theme, selectedIds, onSelect, onClearSelection, onContextMenu, onTooltip, onTooltipHide, interactive, editing, browserMenu } = props;
    const [focusKey, setFocusKey] = React.useState<string | null>(null);
    const [lasso, setLasso] = React.useState<XY[] | null>(null);
    const drag = React.useRef<XY[] | null>(null);
    /** ドラッグのあとに届くクリックを、選択の解除として扱わない */
    const swallowClick = React.useRef(false);
    const svgRef = React.useRef<SVGSVGElement>(null);
    const clipId = React.useId();

    const width = Math.max(1, viewport.width - PADDING * 2);
    const height = Math.max(1, viewport.height - PADDING * 2);
    const layout = React.useMemo(() => (viewModel.message ? null : layoutChart(viewModel, look, width, height)), [viewModel, look, width, height]);

    if (!layout) {
        return <div className="bc-message" style={{ color: theme.foreground }}>{editing || viewModel.message !== MESSAGES.fields ? viewModel.message : ""}</div>;
    }

    const { plot, bubbles, segments, labels, quadrants } = layout;
    const { items } = viewModel;
    const hc = theme.highContrast;
    const colorOf = (item: number) => (hc ? theme.foreground : items[item].color);
    const gridColor = hc ? theme.foreground : blend(theme.background, theme.foreground, 0.12);
    const splitColor = hc ? theme.foreground : blend(theme.background, theme.foreground, 0.45);
    const legendInk = hc ? theme.foreground : blend(theme.background, theme.foreground, 0.55);

    const isSelected = selectionLookup(selectedIds);
    const anySelected = selectedIds.length > 0;
    const itemSelected = items.map((i) => anySelected && i.selectionId !== null && isSelected(i.selectionId));
    const pointSelected = (p: Point) => itemSelected[p.item] || isSelected(p.selectionId);
    const active = (p: Point) => (anySelected ? pointSelected(p) : p.highlighted);
    const opacityOf = (on: boolean) => (on ? undefined : DIMMED);
    const itemActive = items.map((i) => i.points.some(active));

    /** 項目全体の選択。項目の欄が無ければ、その点だけを選択する */
    const selectItem = (point: Point, multi: boolean) => {
        const { selectionId } = items[point.item];
        onSelect([selectionId ?? point.selectionId], multi);
    };

    const selectInside = (polygon: XY[], mode: LassoMode) => {
        const inside = bubbles.filter((b) => insidePolygon(polygon, [b.cx, b.cy])).map((b) => b.point);
        const keep = mode !== "replace" && anySelected;
        // 項目全体で選択済みの点は、点ごとには外せないので渡さない
        const targets = !keep ? inside : inside.filter((p) => (mode === "add" ? !pointSelected(p) : !itemSelected[p.item]));
        if (targets.length) onSelect(targets.map((p) => p.selectionId), keep);
        else if (!keep) onClearSelection();
    };

    const positionOf = (e: React.PointerEvent): XY => {
        const rect = svgRef.current!.getBoundingClientRect();
        // レポートの拡大・縮小に合わせて、画面の座標を SVG の座標にする
        return [((e.clientX - rect.left) * width) / (rect.width || width), ((e.clientY - rect.top) * height) / (rect.height || height)];
    };
    const inPlot = ([x, y]: XY) => x >= plot.x && x <= plot.x + plot.width && y >= plot.y && y <= plot.y + plot.height;
    const startDrag = (e: React.PointerEvent) => {
        swallowClick.current = false;
        if (!interactive || e.button !== 0) return;
        const at = positionOf(e);
        if (inPlot(at)) drag.current = [at];
    };
    const moveDrag = (e: React.PointerEvent) => {
        const path = drag.current;
        if (!path) return;
        const at = positionOf(e);
        const [px, py] = path[path.length - 1];
        const moved = Math.hypot(at[0] - px, at[1] - py);
        if (moved < (path.length === 1 ? DRAG_THRESHOLD : 3)) return;
        if (path.length === 1) {
            // 動き始めてから捕まえる。押した時点で捕まえると、円のクリックが届かない
            svgRef.current!.setPointerCapture(e.pointerId);
            onTooltipHide();
        }
        path.push(at);
        setLasso([...path]);
    };
    const endDrag = (e: React.PointerEvent) => {
        const path = drag.current;
        drag.current = null;
        if (!path || path.length < 2) return;
        swallowClick.current = true;
        setLasso(null);
        if (path.length >= 3) selectInside(path, lassoModeOf(e));
    };
    const cancelDrag = () => {
        drag.current = null;
        setLasso(null);
    };

    const tabKey = bubbles.some((b) => b.point.key === focusKey) ? focusKey : items[0].points[items[0].points.length - 1].key;
    const moveFocus = (e: React.KeyboardEvent<SVGCircleElement>, point: Point) => {
        const target = nextPoint(e.key, point, items);
        if (!target) return;
        e.preventDefault();
        setFocusKey(target.key);
        svgRef.current?.querySelector<SVGElement>(`[data-point="${target.key}"]`)?.focus();
    };

    const pointEvents = (point: Point) => ({
        onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            if (!swallowClick.current) selectItem(point, e.ctrlKey || e.metaKey);
        },
        onContextMenu: (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            onContextMenu([point.selectionId], e.clientX, e.clientY);
        },
        onMouseEnter: (e: React.MouseEvent) => !drag.current && onTooltip(point, e.clientX, e.clientY, false),
        onMouseMove: (e: React.MouseEvent) => !drag.current && onTooltip(point, e.clientX, e.clientY, true),
        onMouseLeave: onTooltipHide,
    });

    const bubbleNode = (b: Bubble) => {
        const { point } = b;
        const color = colorOf(point.item);
        const filled = hc ? (b.latest ? color : theme.background) : color;
        const keyDown = selectKeyDown((multi) => selectItem(point, multi), onClearSelection);
        return (
            <circle
                key={point.key}
                className="bc-bubble"
                data-point={point.key}
                cx={b.cx}
                cy={b.cy}
                r={b.r}
                fill={filled}
                fillOpacity={hc ? 1 : b.fillOpacity}
                stroke={color}
                strokeWidth={1.25}
                opacity={opacityOf(active(point))}
                role="button"
                aria-label={point.tooltip.map((t) => `${t.displayName} ${t.value}`).join("、")}
                aria-pressed={anySelected ? pointSelected(point) : undefined}
                tabIndex={interactive ? (point.key === tabKey ? 0 : -1) : undefined}
                onFocus={() => setFocusKey(point.key)}
                onKeyDown={(e) => {
                    moveFocus(e, point);
                    keyDown(e);
                }}
                {...pointEvents(point)}
            />
        );
    };

    /** 円の上に描画する線は、同じ色の円の上でも読めるように文字の色に寄せる */
    const strokeOf = (item: number, over: boolean) => (over && !hc ? blend(colorOf(item), theme.foreground, 0.5) : colorOf(item));
    const trailNode = ({ key, from, to, line, over }: Segment) =>
        line && (
            <line
                key={key}
                className="bc-trail"
                x1={line[0]}
                y1={line[1]}
                x2={line[2]}
                y2={line[3]}
                stroke={strokeOf(to.point.item, over)}
                strokeWidth={over ? Math.max(1, look.trail.width * 0.6) : look.trail.width}
                opacity={opacityOf(active(from.point) && active(to.point))}
                {...(over ? { pointerEvents: "none" } : pointEvents(to.point))}
            />
        );

    const labelFont = fontSpecOf(look.labels.font);
    const quadrantFont = fontSpecOf(look.quadrants.font);
    const xSize = fontSpecOf(look.x.font).size;
    const ySize = fontSpecOf(look.y.font).size;
    const zeroX = layout.xTicks.find((t) => t.value === 0)?.at;
    const zeroY = layout.yTicks.find((t) => t.value === 0)?.at;
    const axisColor = hc ? theme.foreground : blend(theme.background, theme.foreground, 0.3);

    return (
        <div
            className="bc-root"
            style={{ padding: PADDING, ["--bc-focus" as string]: theme.foreground }}
            onClick={() => {
                if (!swallowClick.current) onClearSelection();
            }}
            onContextMenu={(e) => {
                e.preventDefault();
                onContextMenu([], e.clientX, e.clientY);
            }}
            onKeyDown={(e) => {
                if (!e.defaultPrevented && isClearKey(e.key, e.ctrlKey || e.metaKey, e.shiftKey, e.altKey, e.code)) onClearSelection();
            }}
        >
            <svg
                ref={svgRef}
                className="bc-svg"
                width={width}
                height={height}
                role="group"
                aria-label={`${viewModel.x.name} と ${viewModel.y.name} のバブルチャート`}
                onPointerDown={startDrag}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={cancelDrag}
            >
                <defs>
                    <clipPath id={clipId}>
                        <rect x={plot.x} y={plot.y} width={plot.width} height={plot.height} />
                    </clipPath>
                </defs>
                <rect className="bc-plot" x={plot.x} y={plot.y} width={plot.width} height={plot.height} fill="transparent" />
                {layout.legend.height > 0 && <Legend look={look.legend} legend={layout.legend} width={width} ink={legendInk} background={theme.background} highContrast={hc} />}
                <g pointerEvents="none">
                    {layout.xTicks.map((t) => (
                        <line key={`x${t.value}`} x1={t.at} x2={t.at} y1={plot.y} y2={plot.y + plot.height} stroke={t.at === zeroX ? axisColor : gridColor} strokeDasharray={t.at === zeroX ? undefined : "1 3"} />
                    ))}
                    {layout.yTicks.map((t) => (
                        <line key={`y${t.value}`} x1={plot.x} x2={plot.x + plot.width} y1={t.at} y2={t.at} stroke={t.at === zeroY ? axisColor : gridColor} strokeDasharray={t.at === zeroY ? undefined : "1 3"} />
                    ))}
                    {layout.xTicks.map((t) => (
                        <text key={`xt${t.value}`} x={t.textAt} y={layout.xTickY + xSize * DROP} textAnchor="middle" style={textStyle(look.x.font, look.x.color)}>
                            {t.text}
                        </text>
                    ))}
                    {layout.yTicks.map((t) => (
                        <text key={`yt${t.value}`} x={plot.x - 6} y={t.at + ySize * DROP} textAnchor="end" style={textStyle(look.y.font, look.y.color)}>
                            {t.text}
                        </text>
                    ))}
                    {layout.xTitle && (
                        <text x={plot.x + plot.width / 2} y={layout.xTitleY + xSize * DROP} textAnchor="middle" style={textStyle(look.x.font, look.x.color)}>
                            {layout.xTitle}
                        </text>
                    )}
                    {layout.yTitle && (
                        <text
                            transform={`translate(${layout.yTitleX + ySize * DROP},${plot.y + plot.height / 2}) rotate(-90)`}
                            textAnchor="middle"
                            style={textStyle(look.y.font, look.y.color)}
                        >
                            {layout.yTitle}
                        </text>
                    )}
                    {quadrants && quadrants.x !== null && <line className="bc-split" x1={quadrants.x} x2={quadrants.x} y1={plot.y} y2={plot.y + plot.height} stroke={splitColor} strokeDasharray="5 4" />}
                    {quadrants && quadrants.y !== null && <line className="bc-split" x1={plot.x} x2={plot.x + plot.width} y1={quadrants.y} y2={quadrants.y} stroke={splitColor} strokeDasharray="5 4" />}
                    {quadrants?.names.map((n, i) => (
                        <text key={`q${i}`} x={n.x} y={n.y + quadrantFont.size * DROP} textAnchor={n.anchor} style={textStyle(look.quadrants.font, look.quadrants.color)}>
                            {n.text}
                        </text>
                    ))}
                </g>
                <g clipPath={`url(#${clipId})`}>
                    {segments.filter((s) => !s.over).map(trailNode)}
                    {bubbles.map(bubbleNode)}
                    {segments.filter((s) => s.over).map(trailNode)}
                    {segments.map(
                        ({ key, from, to, over, arrow }) =>
                            arrow && (
                                <polygon
                                    key={key}
                                    className="bc-arrow"
                                    points={arrow}
                                    fill={strokeOf(to.point.item, over)}
                                    stroke={theme.background}
                                    strokeWidth={1}
                                    strokeLinejoin="round"
                                    paintOrder="stroke"
                                    opacity={opacityOf(active(from.point) && active(to.point))}
                                    pointerEvents="none"
                                />
                            )
                    )}
                </g>
                {labels.map((label) => {
                    const own = colorOf(label.item);
                    const latest = label.inside ? bubbles.find((b) => b.point === label.point)! : null;
                    const color = hc
                        ? latest
                            ? theme.background
                            : theme.foreground
                        : latest
                          ? readableText(blend(theme.background, own, latest.fillOpacity), DARK_TEXT, 4.5)
                          : label.named
                            ? readableKeepingHue(own, theme.background, 4.5, look.labels.color)
                            : look.labels.color;
                    const halo = label.inside ? {} : { stroke: theme.background, strokeWidth: 3, strokeLinejoin: "round" as const, paintOrder: "stroke" };
                    return (
                        <text
                            key={label.key}
                            className="bc-label"
                            textAnchor={label.anchor}
                            opacity={opacityOf(itemActive[label.item])}
                            style={{ ...textStyle(look.labels.font, color), ...halo }}
                            {...pointEvents(label.point)}
                        >
                            {label.lines.map((line, i) => (
                                <tspan key={i} x={label.x} y={label.y + i * labelFont.size * 1.2 + labelFont.size * DROP}>
                                    {line}
                                </tspan>
                            ))}
                        </text>
                    );
                })}
                {lasso && <polygon className="bc-lasso" points={lasso.map((p) => p.join(",")).join(" ")} fill={theme.foreground} fillOpacity={0.06} stroke={theme.foreground} strokeWidth={1.5} strokeDasharray="5 4" pointerEvents="none" />}
            </svg>
            {interactive && look.copyButton && (
                <CopyImageButton
                    alt="バブルチャートの画像"
                    stamp={[viewModel, look, viewport.width, viewport.height, selectedIds]}
                    background={theme.background}
                    colors={hc ? { foreground: theme.foreground, background: theme.background } : undefined}
                    browserMenu={browserMenu}
                />
            )}
        </div>
    );
}
