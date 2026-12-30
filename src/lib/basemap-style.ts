import type { StyleSpecification } from 'maplibre-gl';

/** Terra's basemap style without its species layers, its sprite and glyph
 *  paths made absolute (the files give them relative to the site). */
export async function basemapStyle(path: string): Promise<StyleSpecification> {
  const base = new URL(import.meta.env.BASE_URL, window.location.origin);
  // The style picked in Terra's map picker (the store keeps it, shared).
  const file = path.replace(/^\//, '');
  const style = (await (
    await fetch(new URL(file, base))
  ).json()) as StyleSpecification;
  if (typeof style.sprite === 'string')
    style.sprite = new URL(style.sprite, base).href;
  if (style.glyphs) style.glyphs = decodeURI(new URL(style.glyphs, base).href);
  // Terra's species layers stay with Terra.
  const terra = (source: unknown) => String(source).startsWith('overlay-');
  style.layers = style.layers.filter(l => !('source' in l) || !terra(l.source));
  for (const id of Object.keys(style.sources))
    if (terra(id)) delete style.sources[id];
  return style;
}
