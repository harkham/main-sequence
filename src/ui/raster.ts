/**
 * Paints an element of the page into a canvas, so that WebGL can bend it. Browsers
 * have no function for that. This covers what the page is made of: text, plain
 * boxes, simple SVG shapes and canvases.
 */

/** Room around the element, in pixels, so that its edges stay smooth. */
export const MARGIN = 3;

/** The keywords of `font-stretch`, the only widths that a canvas can ask for. */
const WIDTHS = [
  [75, 'condensed'],
  [87.5, 'semi-condensed'],
  [100, 'normal'],
  [112.5, 'semi-expanded'],
  [125, 'expanded'],
] as const;

const visible = (color: string) => color !== 'transparent' && !/[,/] ?0\)$/.test(color);

export function rasterize(element: Element, ratio: number): HTMLCanvasElement {
  const box = element.getBoundingClientRect();
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil((box.width + 2 * MARGIN) * ratio));
  canvas.height = Math.max(1, Math.ceil((box.height + 2 * MARGIN) * ratio));
  const context = canvas.getContext('2d');
  if (!context) return canvas;
  context.scale(canvas.width / (box.width + 2 * MARGIN), canvas.height / (box.height + 2 * MARGIN));
  context.translate(MARGIN - box.left, MARGIN - box.top);
  paint(context, element, true);
  return canvas;
}

function paint(context: CanvasRenderingContext2D, element: Element, root = false) {
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return;
  // The page hides the element itself while its picture falls.
  const opacity = root ? 1 : Number(style.opacity);
  if (opacity === 0) return;

  context.save();
  context.globalAlpha *= opacity;
  if (element instanceof SVGElement) {
    if (element instanceof SVGGeometryElement) paintShape(context, element, style);
    for (const child of element.children) paint(context, child);
  } else {
    paintBox(context, element, style);
    if (element instanceof HTMLCanvasElement) {
      const { left, top, width, height } = element.getBoundingClientRect();
      if (element.width && element.height) context.drawImage(element, left, top, width, height);
    } else if (element instanceof HTMLInputElement) paintField(context, element, style);
    for (const child of element.childNodes) {
      if (child instanceof Text) paintText(context, child, style);
      else if (child instanceof Element) paint(context, child);
    }
  }
  context.restore();
}

function paintBox(context: CanvasRenderingContext2D, element: Element, style: CSSStyleDeclaration) {
  const { left, top, width, height } = element.getBoundingClientRect();
  if (visible(style.backgroundColor)) {
    const { borderTopLeftRadius: corner } = style;
    const radius = corner.endsWith('%')
      ? (Number.parseFloat(corner) / 100) * Math.min(width, height)
      : Number.parseFloat(corner);
    context.fillStyle = style.backgroundColor;
    context.beginPath();
    // Browsers from before 2023 only know square corners.
    if ('roundRect' in context) {
      context.roundRect(left, top, width, height, Math.min(radius, width / 2, height / 2));
    } else (context as CanvasRenderingContext2D).rect(left, top, width, height);
    context.fill();
  }
  if (style.overflowX === 'hidden') {
    context.beginPath();
    context.rect(left, top, width, height);
    context.clip();
  }
  // The playhead and the marks of the timeline.
  const mark = getComputedStyle(element, '::before');
  if (mark.content !== 'none' && visible(mark.backgroundColor)) {
    const [x, y, w, h] = [mark.left, mark.top, mark.width, mark.height].map(Number.parseFloat);
    context.fillStyle = mark.backgroundColor;
    context.fillRect(left + (x ?? 0), top + (y ?? 0), w ?? 0, h ?? 0);
  }
}

function paintShape(
  context: CanvasRenderingContext2D,
  shape: SVGGeometryElement,
  style: CSSStyleDeclaration,
) {
  const matrix = shape.getScreenCTM();
  if (!matrix) return;
  const path = new Path2D(shape.getAttribute('d') ?? '');
  if (shape instanceof SVGCircleElement) {
    path.arc(shape.cx.baseVal.value, shape.cy.baseVal.value, shape.r.baseVal.value, 0, 7);
  }
  context.save();
  context.transform(matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
  if (style.fill !== 'none') {
    context.fillStyle = style.fill;
    context.fill(path);
  }
  if (style.stroke !== 'none') {
    context.strokeStyle = style.stroke;
    context.lineWidth = Number.parseFloat(style.strokeWidth);
    context.setLineDash((style.strokeDasharray.match(/[\d.]+/g) ?? []).map(Number));
    context.stroke(path);
  }
  context.restore();
}

function setFont(context: CanvasRenderingContext2D, style: CSSStyleDeclaration) {
  context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  context.fillStyle = style.color;
  if ('letterSpacing' in context) {
    context.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing;
  }
  if ('fontStretch' in context) {
    const axis = /"wdth" ([\d.]+)/.exec(style.fontVariationSettings)?.[1];
    const width = Number(axis ?? Number.parseFloat(style.fontStretch)) || 100;
    context.fontStretch = WIDTHS.reduce((best, next) =>
      Math.abs(next[0] - width) < Math.abs(best[0] - width) ? next : best,
    )[1];
  }
}

function paintText(context: CanvasRenderingContext2D, node: Text, style: CSSStyleDeclaration) {
  setFont(context, style);
  const range = document.createRange();
  const draw = (from: number, to: number) => {
    range.setStart(node, from);
    range.setEnd(node, to);
    const boxes = range.getClientRects();
    // A long word can be cut at the end of a line.
    if (boxes.length > 1 && to - from > 1) {
      for (let i = from; i < to; i++) draw(i, i + 1);
      return;
    }
    const [box] = boxes;
    if (!box?.width) return;
    const text = node.data.slice(from, to);
    const metrics = context.measureText(text);
    const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } = metrics;
    context.save();
    context.translate(box.left, box.top + (box.height - above - below) / 2 + above);
    // Makes up for the widths that a canvas cannot ask for.
    context.scale(box.width / (metrics.width || box.width), 1);
    context.fillText(text, 0, 0);
    context.restore();
  };
  for (const word of node.data.matchAll(/\S+/g)) draw(word.index, word.index + word[0].length);
}

function paintField(
  context: CanvasRenderingContext2D,
  field: HTMLInputElement,
  style: CSSStyleDeclaration,
) {
  const box = field.getBoundingClientRect();
  setFont(context, style);
  if (!field.value) context.fillStyle = getComputedStyle(field, '::placeholder').color;
  context.save();
  context.beginPath();
  context.rect(box.left, box.top, box.width, box.height);
  context.clip();
  const text = field.value || field.placeholder;
  const { fontBoundingBoxAscent: above, fontBoundingBoxDescent: below } = context.measureText(text);
  const left = box.left + Number.parseFloat(style.paddingLeft);
  context.fillText(text, left, box.top + (box.height - above - below) / 2 + above);
  context.restore();
}
