/** Whether the visitor asked their device for less movement. */
export const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
