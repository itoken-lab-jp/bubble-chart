/*
 *  Power BI Visual
 *  Licensed under the MIT License.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import * as React from "react";
import { createRoot, Root } from "react-dom/client";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { ColorOrder } from "./shared/colorOrder";
import { contextMenuIdOf } from "./shared/contextMenu";
import { hasBrowserMenu } from "./shared/copyImage";
import { GuardedRenderer } from "./shared/renderGuard";
import { showTooltipAt } from "./shared/tooltip";
import { displayWarnings } from "./shared/warnings";

import "./../style/visual.less";
import { App } from "./App";
import { VisualFormattingSettingsModel, lookOf } from "./settings";
import { transform } from "./viewModel";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;

export class Visual implements IVisual {
    private root: Root;
    /** update では描き終えてからレンダリング イベントを送り、失敗したら前の表示を消して案内を表示する */
    private renderer: GuardedRenderer;
    private element: HTMLElement;
    private host: IVisualHost;
    private events: IVisualEventService;
    private selectionManager: ISelectionManager;
    private colorOrder = new ColorOrder();
    private formattingSettings = new VisualFormattingSettingsModel();
    private formattingSettingsService = new FormattingSettingsService();
    private selectedIds: ISelectionId[] = [];
    /** 最後の update の内容で描画し直す（選択が変わったときに使う） */
    private renderLatest: (() => void) | null = null;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.element = options.element;
        this.events = options.host.eventService;
        this.selectionManager = options.host.createSelectionManager();
        this.root = createRoot(options.element);
        this.renderer = new GuardedRenderer(this.root);
        // ブックマークの適用などで、選択が外から変わったとき
        this.selectionManager.registerOnSelectCallback((ids: ISelectionId[]) => this.showSelection(ids));
    }

    private showSelection(ids: ISelectionId[]): void {
        // 戻り値もホストが持つ配列と同じ参照なので、写しで持つ
        this.selectedIds = [...ids];
        this.renderLatest?.();
    }

    public update(options: VisualUpdateOptions): void {
        const rendered = this.renderer.update(this.events, options, () => {
            const dataView = options.dataViews?.[0];
            const palette = this.host.colorPalette as powerbi.extensibility.ISandboxExtendedColorPalette;
            const theme = {
                foreground: palette?.foreground?.value ?? "#252423",
                background: palette?.background?.value ?? "#FFFFFF",
                highContrast: !!palette?.isHighContrast,
            };
            this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
            this.formattingSettings.applyTheme(theme, dataView?.metadata?.objects);
            const look = lookOf(this.formattingSettings, theme.highContrast ? theme : undefined);
            const viewModel = transform(dataView, this.host, this.colorOrder);
            this.formattingSettings.syncData(viewModel.colorTargets);
            displayWarnings(this.host, viewModel.warnings);
            this.selectedIds = [...(this.selectionManager.getSelectionIds() as ISelectionId[])];
            // 操作できない場所（ダッシュボードのタイルなど）では、選択を受け付けない
            const interactive = this.host.hostCapabilities?.allowInteractions !== false;
            const tooltips = this.host.tooltipService;

            this.renderLatest = () =>
                this.renderer.paint(
                    React.createElement(App, {
                        viewModel,
                        look,
                        viewport: options.viewport,
                        theme,
                        selectedIds: this.selectedIds,
                        interactive,
                        // 閲覧中（viewMode が View＝0）は、フィールドが足りないときの案内を表示しない
                        editing: options.viewMode === undefined || options.viewMode !== 0,
                        browserMenu: hasBrowserMenu(this.host.hostEnv),
                        onSelect: (ids, multiSelect) => {
                            // 渡した配列に、Ctrl で追加した ID が書き足される。表示用のデータを変えられないよう、写しを渡す
                            if (interactive) this.selectionManager.select([...ids], multiSelect).then((selected) => this.showSelection(selected as ISelectionId[]));
                        },
                        onClearSelection: () => {
                            if (interactive && this.selectedIds.length > 0) this.selectionManager.clear().then(() => this.showSelection([]));
                        },
                        onContextMenu: (ids, x, y) => {
                            if (interactive) this.selectionManager.showContextMenu(contextMenuIdOf(ids), { x, y });
                        },
                        onTooltip: (point, x, y, move) => showTooltipAt(tooltips, this.element, x, y, move, point.tooltip, [point.selectionId]),
                        onTooltipHide: () => tooltips.hide({ isTouchEvent: false, immediately: false }),
                    })
                );
            this.renderLatest();
        });
        // 描画に失敗したら、選択が変わっても前の内容で描画し直さない
        if (!rendered) this.renderLatest = null;
    }

    /** 書式設定ペインを開くたび / 値変更のたびに呼ばれる */
    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    public destroy(): void {
        this.root?.unmount();
    }
}
