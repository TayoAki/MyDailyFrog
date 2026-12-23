/** The browser draws SVG itself, which is far lighter than going through a component for every line. */
export const Svg = 'svg';
export const G = 'g';
export const Path = 'path';
export const Rect = 'rect';
export const Ellipse = 'ellipse';
export const Circle = 'circle';
export const Line = 'line';
export const SvgText = 'text';
export const SvgImage = 'image';

export const multiply = { style: { mixBlendMode: 'multiply' } };
export const imageHref = (uri: string): string => uri;
