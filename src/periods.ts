"use strict";

/** 時期の列を、古い順の番号と表示の文字にする */

import powerbi from "powerbi-visuals-api";
import { formatOfColumn, nameTextOf } from "./shared/dataValue";

type Level = "year" | "quarter" | "month" | "day";

const LEVELS: Record<string, Level> = { year: "year", 年: "year", quarter: "quarter", 四半期: "quarter", month: "month", 月: "month", day: "day", 日: "day" };
const MONTH_NAMES = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** 日付の階層の列がどの階層か。名前は Power BI の自動の日付の階層（英語・日本語）のもの */
const levelOf = (name: string): Level | null => LEVELS[name.normalize("NFKC").trim().toLowerCase()] ?? null;

/** 日付の階層の値（2026・第 4 四半期・Qtr 4・4月・April）を、並べ替えに使用する数にする */
export function levelNumber(value: unknown): number | null {
    if (typeof value === "number") return value;
    const text = String(value ?? "").normalize("NFKC").trim().toLowerCase();
    const digits = /\d+/.exec(text);
    if (digits) return Number(digits[0]);
    const month = MONTH_NAMES.indexOf(text.slice(0, 3));
    return month < 0 ? null : month + 1;
}

/** 年・月・日の階層を「2026年4月」の形にする。月があれば四半期は省く */
function hierarchyText(levels: Level[], values: (number | null)[], raw: unknown[]): string {
    const has = (level: Level) => levels.includes(level);
    return levels
        .map((level, i) => {
            const n = values[i];
            if (n === null) return String(raw[i] ?? "");
            if (level === "quarter") return has("month") ? "" : has("year") ? ` Q${n}` : `Q${n}`;
            return `${n}${level === "year" ? "年" : level === "month" ? "月" : "日"}`;
        })
        .join("");
}

export interface Periods {
    /** 行ごとの、古い順の番号 */
    order: number[];
    /** 行ごとの表示の文字 */
    texts: string[];
}

/**
 * 行（時期）の古い順と文字。日付と数は値の順、日付の階層は年・月・日の順。
 * ほかの文字の列は、モデルの「列で並べ替え」に従った並びで届く（capabilities.json の sorting が降順）ので、届いた並びの逆を古い順とする
 */
export function periodsOf(columns: powerbi.DataViewCategoryColumn[]): Periods {
    const rowCount = columns[0]?.values.length ?? 0;
    const rows = Array.from({ length: rowCount }, (_, i) => i);
    const levels = columns.map((c) => levelOf(c.source.displayName ?? ""));
    const hierarchy = levels.every((level) => level !== null) && (columns.length > 1 || columns[0]?.values.every((v) => levelNumber(v) !== null));

    let keys: ((number | null)[] | null)[];
    if (hierarchy) {
        keys = rows.map((row) => columns.map((c) => levelNumber(c.values[row])));
    } else {
        const numbers = columns.map((c) => c.values.every((v) => v instanceof Date || typeof v === "number" || v === null || v === undefined));
        keys = rows.map((row) => (numbers.every(Boolean) ? columns.map((c) => (c.values[row] === null || c.values[row] === undefined ? null : Number(c.values[row]))) : null));
    }
    const sorted = [...rows].sort((a, b) => {
        const ka = keys[a];
        const kb = keys[b];
        if (ka && kb) {
            for (let i = 0; i < ka.length; i++) {
                const diff = (ka[i] ?? -Infinity) - (kb[i] ?? -Infinity);
                // 両方が空白のときは NaN になる
                if (diff) return diff;
            }
        }
        return b - a;
    });
    const order = new Array<number>(rowCount);
    sorted.forEach((row, i) => (order[row] = i));

    const text = columns.map((c) => nameTextOf(formatOfColumn(c.source)));
    const texts = rows.map((row) =>
        hierarchy && columns.length > 1
            ? hierarchyText(levels as Level[], keys[row]!, columns.map((c) => c.values[row]))
            : columns.map((c, i) => text[i](c.values[row])).join(" ")
    );
    return { order, texts };
}
