const MIN_COMPACT_WIDTH = 68;
const MIN_COMPACT_HEIGHT = 18;
const MIN_EXPANDED_WIDTH = 260;
const PREVIEW_MARGIN = 8;
const NOTCH_FLARE_ROOM = 6;

export function panelGeometry(panel, monitor, workArea, neighbors, calendarWidth, rtl, settings, scale) {
    // Shell centers its middle group at this point in panel-local coordinates.
    const centerOffset = 2 * (workArea.x - monitor.x) + workArea.width - monitor.width;
    const shellCenter = (panel.width + centerOffset) / 2;
    const offset = panel.width / 2 - shellCenter;
    const height = Math.min(settings.compactHeight * scale, Math.floor(panel.height - 4 * scale));
    if (height < MIN_COMPACT_HEIGHT * scale)
        return {reason: `panel height ${panel.height}px is too short for the compact pill`};

    // Both side groups are capped by Shell's sideWidth, even on an asymmetric work area.
    const clearance = Math.min(shellCenter - Math.max(neighbors.left, neighbors.right),
        panel.width - shellCenter - neighbors.right);
    const gap = calendarWidth > 0 ? 4 * scale : 0;
    const calendarSpace = calendarWidth + gap;
    const side = Math.ceil(Math.max(-offset + (rtl ? calendarSpace : 0),
        offset + (rtl ? 0 : calendarSpace)));
    const width = Math.min(settings.compactWidth * scale, 2 * Math.floor(clearance - side));
    if (width < MIN_COMPACT_WIDTH * scale)
        return {reason: 'panel side groups leave insufficient space for a centered pill and calendar'};

    return {geometry: {width, height, offset, calendarWidth, gap, slotWidth: width + 2 * side}};
}

export function fallbackBounds(monitor, workArea, panel, settings, scale) {
    const margin = 8 * scale;
    const left = Math.max(monitor.x, workArea.x) + margin;
    const right = Math.min(monitor.x + monitor.width, workArea.x + workArea.width) - margin;
    const width = Math.min(settings.compactWidth * scale, right - left);
    const height = Math.min(settings.compactHeight * scale, Math.floor(panel.height - 4 * scale));
    const x = Math.round(Math.max(left, Math.min(right - width, monitor.x + (monitor.width - width) / 2)));
    const y = Math.ceil(Math.max(workArea.y, panel.y + panel.height) + settings.topOffset * scale);
    const bottom = Math.min(workArea.y + workArea.height, monitor.y + monitor.height) - margin;
    if (width < MIN_COMPACT_WIDTH * scale || height < MIN_COMPACT_HEIGHT * scale || y + height > bottom)
        return null;

    return {x, y, width, height};
}

export function notchAnchor(panel, workArea, compact, horizontalOffset, scale, occupied = []) {
    const margin = (PREVIEW_MARGIN + NOTCH_FLARE_ROOM) * scale;
    const left = Math.max(panel.x, workArea.x) + margin;
    const right = Math.min(panel.x + panel.width, workArea.x + workArea.width) - margin;
    if (right - left < MIN_COMPACT_WIDTH * scale)
        return null;

    const preferredCenter = panel.x + panel.width / 2 + horizontalOffset * scale;
    const half = Math.min(right - left, Math.max(compact.width, MIN_EXPANDED_WIDTH * scale)) / 2;
    const minCenter = left + half;
    const maxCenter = right - half;
    const clearance = 2 * scale;
    const lanes = [];
    let start = left;
    for (const range of [...occupied, {left: right + clearance, right}].sort((a, b) => a.left - b.left)) {
        const end = Math.min(right, range.left - clearance);
        if (end > start)
            lanes.push([start, end]);
        start = Math.max(start, range.right + clearance);
    }
    const width = Math.min(compact.width, Math.max(0, ...lanes.map(([x1, x2]) => x2 - x1)));
    if (width < MIN_COMPACT_WIDTH * scale)
        return null;

    const centers = lanes.flatMap(([x1, x2]) => {
        const min = Math.max(minCenter, x1 + width / 2);
        const max = Math.min(maxCenter, x2 - width / 2);
        return min <= max ? [Math.min(max, Math.max(min, preferredCenter))] : [];
    });
    const [center] = centers.sort((a, b) => Math.abs(a - preferredCenter) - Math.abs(b - preferredCenter));
    if (center === undefined)
        return null;
    return {x: center - width / 2, y: panel.y, width, height: compact.height};
}

export function previewBounds(workArea, panelBottom, anchorCenter, settings, scale,
    {panelAnchored = false, fixedCenter = false} = {}) {
    const margin = (PREVIEW_MARGIN + (fixedCenter ? NOTCH_FLARE_ROOM : 0)) * scale;
    const top = panelAnchored ? panelBottom : Math.max(workArea.y, panelBottom);
    const minX = workArea.x + margin;
    const maxX = workArea.x + workArea.width - margin;
    // Constrain both sides equally so a wider module cannot move the Notch.
    const availableWidth = fixedCenter ? 2 * Math.min(anchorCenter - minX, maxX - anchorCenter) : maxX - minX;
    const availableHeight = workArea.y + workArea.height - top - margin;
    if (availableWidth <= 0 || availableHeight <= 0)
        return null;

    const width = Math.min(availableWidth, Math.max(settings.compactWidth, settings.expandedWidth) * scale);
    const height = Math.min(availableHeight, settings.expandedHeight * scale);
    const gap = Math.min(settings.topOffset * scale, availableHeight - height);
    const preferredX = anchorCenter + settings.horizontalOffset * scale - width / 2;

    return {
        x: fixedCenter ? anchorCenter - width / 2 : Math.round(Math.min(maxX - width, Math.max(minX, preferredX))),
        y: top + gap,
        width,
        height,
    };
}
