import { renderToStaticMarkup } from "react-dom/server";
import { LogoMark } from "../../web/src/design/brand";

const CANVAS = 1024;
const APPLE_GRID_ART = 824;

function firstDeclaredTokens(css: string): Map<string, string> {
  const tokens = new Map<string, string>();
  for (const match of css.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    if (match[1] && match[2] && !tokens.has(match[1])) tokens.set(match[1], match[2].trim());
  }
  return tokens;
}

export function appIconSvg(tokensCss: string): string {
  const darkTokens = firstDeclaredTokens(tokensCss);
  const mark = renderToStaticMarkup(<LogoMark size={APPLE_GRID_ART} />).replace(/var\((--[\w-]+)\)/g, (whole, name: string) => darkTokens.get(name) ?? whole);
  if (mark.includes("var(--")) throw new Error(`LogoMark uses a CSS variable missing from tokens.css: ${mark}`);
  const offset = (CANVAS - APPLE_GRID_ART) / 2;
  const nestedMark = mark.replace(/^<svg\b/, `<svg x="${offset}" y="${offset}"`).replace(/\s(class|aria-hidden)="[^"]*"/g, "");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS}" height="${CANVAS}" viewBox="0 0 ${CANVAS} ${CANVAS}">${nestedMark}</svg>\n`;
}
