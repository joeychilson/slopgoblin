// The pixel goblin: four 22×16 faces for the popup, and the 16×11 mark that is also the toolbar
// icon and the feed's glyph. Faces are drawn as a left half and mirrored, then given their
// asymmetric details. Also the popup's 5×7 wordmark. Each is drawn as one path per color, a
// subpath per run of pixels, painted with var(--px-<color>) so the theme picks the palette.

const SVG = "http://www.w3.org/2000/svg";

type Face = "idle" | "chomp" | "asleep" | "shy";
type Edit = [y: number, x: number, color: string];

const EARS_HEAD = ["K..........", "KK.........", ".KGK....KKK", ".KEGK.KKGGG", "..KEGKGGGGG", "...KEGGGGGG", "....KGGGGGG"];
const FACES: Record<Face, string[]> = {
  idle: ["....KGKKKGG", "....KGWWWKG", "....KGWWWGG", "....KGWWWGG", "....KgGGGGG", "....KgMMMMM", "....KgMTMTM", ".....KgGGGG", "......KKKKK"],
  chomp: ["....KGGKGGG", "....KGKGKGG", "....KGGGGGG", "....KgTMTMT", "....KgMMMMM", "....KgMMMMM", "....KgMTMTM", ".....KgGGGG", "......KKKKK"],
  asleep: ["....KGGGGGG", "....KGGGGGG", "....KGGGGGG", "....KGKKKGG", "....KgGGGGG", "....KgGGGGG", "....KgGGGKK", ".....KgGGGG", "......KKKKK"],
  shy: ["....KGKKKKG", "....KKLgLgK", "....KKLLLLK", "....KKLLLLK", "....KgKKKKG", "....KgGGGGG", "....KgGKTMT", ".....KgGGGG", "......KKKKK"],
};
const CROWN: Edit[] = [[3, 8, "L"], [3, 9, "L"], [3, 10, "G"], [3, 11, "G"], [4, 8, "L"]];
// Idle's pupils glance right together, and one fang hangs over the lip.
const IDLE: Edit[] = [[9, 8, "P"], [10, 8, "P"], [9, 15, "P"], [10, 15, "P"], [14, 13, "T"]];

const mirror = (half: string[]) => half.map((r) => r + [...r].reverse().join(""));
function put(rows: string[], edits: Edit[]) {
  const grid = rows.map((r) => [...r]);
  for (const [y, x, c] of edits) grid[y]![x] = c;
  return grid.map((r) => r.join(""));
}
const face = (f: Face) => put(mirror([...EARS_HEAD, ...FACES[f]]), f === "idle" ? [...CROWN, ...IDLE] : CROWN);

const mark = () =>
  put(mirror(["K.......", "KK......", ".KGK..KK", ".KEGKKGG", "..KEGGGG", "..KGKKKG", "..KGWPKG", "..KgGGGG", "..KgMTMT", "...KgGGG", "....KKKK"]), [
    [3, 6, "L"],
    [6, 10, "W"],
    [6, 11, "P"],
    [6, 5, "W"],
  ]);

/** Path data per color: one `M x y h n v1 h-n z` per run. `color` can merge colors, or drop one with undefined. */
function runs(rows: string[], color: (c: string) => string | undefined = (c) => c) {
  const paths = new Map<string, string>();
  rows.forEach((row, y) => {
    const at = (x: number) => (row[x] === "." || row[x] === undefined ? undefined : color(row[x]!));
    for (let x = 0; x < row.length; ) {
      const k = at(x);
      let n = 1;
      while (x + n < row.length && at(x + n) === k) n++;
      if (k) paths.set(k, `${paths.get(k) ?? ""}M${x} ${y}h${n}v1h-${n}z`);
      x += n;
    }
  });
  return paths;
}

/** The mark as one silhouette: every pixel that isn't transparent, in one color. */
export const silhouette = () => runs(mark(), () => "x").get("x")!;

function svg(w: number, h: number, px: number, cls: string) {
  const s = document.createElementNS(SVG, "svg");
  for (const [k, v] of Object.entries({ class: cls, width: w * px, height: h * px, viewBox: `0 0 ${w} ${h}`, "shape-rendering": "crispEdges" })) s.setAttribute(k, String(v));
  return s;
}

function paint(parent: Element, rows: string[]) {
  for (const [c, d] of runs(rows)) {
    const p = document.createElementNS(SVG, "path");
    p.setAttribute("d", d);
    p.setAttribute("style", `fill:var(--px-${c})`);
    parent.append(p);
  }
}

/** All four faces, `px` screen pixels to a pixel. `data-face` on the svg says which shows. */
export function goblin(px: number) {
  const s = svg(22, 16, px, "gob");
  s.setAttribute("aria-hidden", "true");
  for (const f of ["idle", "chomp", "asleep", "shy"] as const) {
    const g = document.createElementNS(SVG, "g");
    g.dataset.face = f;
    paint(g, face(f));
    s.append(g);
  }
  return s;
}

const GLYPHS: Record<string, string[]> = {
  S: [".XXXX", "X....", "X....", ".XXX.", "....X", "....X", "XXXX."],
  L: ["X....", "X....", "X....", "X....", "X....", "X....", "XXXXX"],
  O: [".XXX.", "X...X", "X...X", "X...X", "X...X", "X...X", ".XXX."],
  P: ["XXXX.", "X...X", "X...X", "XXXX.", "X....", "X....", "X...."],
  G: [".XXX.", "X...X", "X....", "X.XXX", "X...X", "X...X", ".XXX."],
  B: ["XXXX.", "X...X", "X...X", "XXXX.", "X...X", "X...X", "XXXX."],
  I: ["XXX", ".X.", ".X.", ".X.", ".X.", ".X.", "XXX"],
  N: ["X...X", "XX..X", "X.X.X", "X..XX", "X...X", "X...X", "X...X"],
};

/** "SLOP GOBLIN" in 5×7 pixel letters: SLOP in --px-a, GOBLIN in --px-b. */
export function wordmark(px: number) {
  const line = (word: string, c: string) => (y: number) => [...word].map((ch) => GLYPHS[ch]![y]!.replaceAll("X", c)).join(".");
  const slop = line("SLOP", "a");
  const goblin = line("GOBLIN", "b");
  const rows = Array.from({ length: 7 }, (_, y) => `${slop(y)}....${goblin(y)}`);
  const s = svg(rows[0]!.length, 7, px, "wordmark");
  s.setAttribute("role", "img");
  s.setAttribute("aria-label", "Slop Goblin");
  paint(s, rows);
  return s;
}
