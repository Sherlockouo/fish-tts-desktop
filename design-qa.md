# Design QA — Fish TTS Workshop

- Source visual truth: `design/selected-concept.png`
- Implementation screenshot: `design/final-implementation.jpg`
- Viewport: 1440 × 1024 CSS pixels
- State: light theme, first project, segment 001 selected, FFmpeg chain enabled, queue visible
- Capture method: Codex in-app Browser (`iab`) at the native concept viewport

## Full-view comparison evidence

The source and implementation were opened together at original resolution after the final Browser capture. The implementation preserves the source's true-white desktop canvas, 64px header, 256px navigation rail, flexible editor, 322px inspector, segment-table/timeline split, and full-width 76px transport footer.

## Fidelity ledger

| Surface | Source evidence | Render evidence | Result |
| --- | --- | --- | --- |
| Layout | Three rails, table above timeline, footer across full window | Same rails and vertical hierarchy; inspector and track-label widths were corrected during QA | Passed |
| Typography | Compact Chinese UI, 12–14px chrome, stronger script copy | System/PingFang stack, explicit control sizing and matching hierarchy | Passed |
| Palette | True white, black controls, warm-gray separators, restrained pastel texture | Matching tokens plus generated pastel raster texture; no decorative glow/card grid | Passed |
| Assets | Circular character portraits and painterly audio accents | Dedicated generated portraits and texture load at native sharpness | Passed |
| Icons | Fine monochrome outline system | Consistent Lucide outline family and optical sizing across navigation, toolbar, inspector, and transport | Passed |
| Density | Five script rows, compact inspector, four timeline tracks | Five rows, output controls remain visible, four tracks fit without clipping | Passed |
| Interaction | Selection, generation, timeline, playback, processing, queue, export | Browser exercised all 11 URLs plus script/role/voice/media/effect CRUD, queue generation, settings, cache clearing, timeline controls, loop and zoom | Passed |
| Responsive | Desktop source only | 390 × 844 check has no page-level horizontal overflow; Electron enforces a 980px production minimum width | Passed |

## Focused region comparison evidence

No extra crop was needed: both original 1440 × 1024 images make table typography, toolbar labels, inspector controls, track rows, and footer controls readable. Dense regions were additionally inspected through Browser DOM snapshots and computed layout bounds.

## Above-the-fold copy diff

- Preserved workflow labels: 新建项目、新建段落、导入剧本、分割、合并、批量替换、生成所选、生成之后、插入静音、片段编辑、语音设置、高级设置、角色与语音、生成参数、后期处理、导出.
- Intentional product identity change: `Fish Audio` → `Fish TTS`; the implementation uses an independent waveform mark rather than copying the source trademark.
- Intentional live-data change: `共计 128 段` → seeded workspace's truthful `共计 5 段`.

## Findings

No actionable P0, P1, or P2 findings remain.

## Patches made during QA

- Moved transport controls from the editor-only region to the full window width.
- Matched the inspector boundary and widened timeline labels.
- Increased segment-row rhythm and rebalanced table/timeline height.
- Compressed inspector spacing so output filename and format remain visible.
- Restored source-visible batch replace, more, and insert-silence actions as working controls.
- Added independent URL routing for studio, six libraries, queue, and four settings sections.
- Rebuilt the timeline with draggable/resizable clips, cross-role assignment, movable media, seek, mute/solo, zoom, loop, and timeline undo/redo.
- Added managed workspace directories, deterministic disk cache, full reference-voice API CRUD, and persistent entity editors.
- Replaced placeholder portraits/texture and Electron's default app icon with project assets.
- Added mobile overflow handling and accessible icon-only navigation labels.

## Intentional deviations / follow-up polish

- Timeline clips use mathematically accurate duration scaling; the concept visually exaggerates short clip widths relative to its ruler.
- macOS traffic-light controls are supplied by Electron's `hiddenInset` title bar and therefore do not appear in the Browser screenshot.
- The independent Fish TTS brand mark avoids reproducing Fish Audio's trademark exactly.

final result: passed
