/**
 * Spacing and sizes the layout uses. The webview reads them from CSS custom
 * properties (`--sysml-node-padding`, …) before laying out, so a stylesheet can
 * change them; tests use the defaults.
 */

export interface LayoutMetrics {
    readonly nodePaddingX: number;
    readonly nodePaddingY: number;
    /** Vertical padding above and below compartment rows. */
    readonly compartmentPaddingY: number;
    readonly minNodeWidth: number;
    readonly minNodeHeight: number;
    readonly cornerRadius: number;
    /** Side of a boundary port square. */
    readonly portSize: number;
    readonly nodeSpacing: number;
    readonly layerSpacing: number;
    readonly edgeSpacing: number;
    readonly edgeNodeSpacing: number;
    readonly framePadding: number;
    readonly frameTabPaddingX: number;
    readonly frameTabPaddingY: number;
    /** Radius of the semicircle drawn where a line jumps over another (8.2.3.1); 0 disables. */
    readonly lineJumpRadius: number;
    /** Padding inside a node around its graphical compartment. */
    readonly nestedPadding: number;
}

export const DEFAULT_METRICS: LayoutMetrics = {
    nodePaddingX: 10,
    nodePaddingY: 6,
    compartmentPaddingY: 4,
    minNodeWidth: 90,
    minNodeHeight: 40,
    cornerRadius: 8,
    portSize: 14,
    nodeSpacing: 40,
    layerSpacing: 56,
    edgeSpacing: 14,
    edgeNodeSpacing: 18,
    framePadding: 24,
    frameTabPaddingX: 10,
    frameTabPaddingY: 4,
    lineJumpRadius: 5,
    nestedPadding: 24,
};

/** CSS custom property → metric. Values are read as px numbers. */
export const METRIC_PROPERTIES: Readonly<Record<string, keyof LayoutMetrics>> = {
    '--sysml-node-padding-x': 'nodePaddingX',
    '--sysml-node-padding-y': 'nodePaddingY',
    '--sysml-compartment-padding-y': 'compartmentPaddingY',
    '--sysml-node-min-width': 'minNodeWidth',
    '--sysml-node-min-height': 'minNodeHeight',
    '--sysml-corner-radius': 'cornerRadius',
    '--sysml-port-size': 'portSize',
    '--sysml-node-spacing': 'nodeSpacing',
    '--sysml-layer-spacing': 'layerSpacing',
    '--sysml-edge-spacing': 'edgeSpacing',
    '--sysml-edge-node-spacing': 'edgeNodeSpacing',
    '--sysml-frame-padding': 'framePadding',
    '--sysml-line-jump-radius': 'lineJumpRadius',
    '--sysml-nested-padding': 'nestedPadding',
};

/** Metrics with overrides from CSS custom property values (unparseable values are ignored). */
export function metricsFromProperties(read: (property: string) => string, base: LayoutMetrics = DEFAULT_METRICS): LayoutMetrics {
    const result: Record<string, number> = { ...base };
    for (const [property, key] of Object.entries(METRIC_PROPERTIES)) {
        const value = Number.parseFloat(read(property));
        if (Number.isFinite(value) && value >= 0) result[key] = value;
    }
    return result as unknown as LayoutMetrics;
}
