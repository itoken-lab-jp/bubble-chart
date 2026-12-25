"use strict";

/** なげなわ選択：囲んだ形の中にある点と、選択に渡す点 */

export type XY = [number, number];

/** ドラッグとみなす移動量 (px)。これより小さい動きはクリック */
export const DRAG_THRESHOLD = 5;

/** 点が多角形の内側にあるか（偶奇の規則） */
export function insidePolygon(polygon: readonly XY[], [x, y]: XY): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}

export type LassoMode = "replace" | "add" | "toggle";

/** 標準の散布図と同じキー：Shift で追加、Ctrl（Mac は ⌘）で切り替え */
export const lassoModeOf = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): LassoMode =>
    e.ctrlKey || e.metaKey ? "toggle" : e.shiftKey ? "add" : "replace";
