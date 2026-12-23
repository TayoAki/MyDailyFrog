/** SVG elements for phones. `tags.web.ts` has the same names for the browser's own elements. */
export { Svg, G, Path, Rect, Ellipse, Circle, Line, Text as SvgText, Image as SvgImage } from 'react-native-svg';

/** Highlighter ink darkens what is under it. This is the closest that native SVG can get. */
export const multiply = { opacity: 0.55 };
export const imageHref = (uri: string): { uri: string } => ({ uri });
