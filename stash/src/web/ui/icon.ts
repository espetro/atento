const PATHS = {
  keep: "M4 13l5 5L20 6",
  discard: "M6 6l12 12M18 6L6 18",
  later: "M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17zM12 7.5V12l3 2",
  hand: "M4 12l16-8-6 16-3-7z",
  undo: "M9 7L4 12l5 5M4 12h10a6 6 0 016 6",
  today: "M8 5h8a4 4 0 014 4v7a4 4 0 01-4 4H8a4 4 0 01-4-4V9a4 4 0 014-4zM8 3v4M16 3v4M4 10h16",
  library: "M4 4h7v9H4zM13 4h7v6h-7zM4 15h7v5H4zM13 12h7v8h-7z",
  search: "M11 4.5a6.5 6.5 0 100 13 6.5 6.5 0 000-13zM16 16l4 4",
  open: "M14 4h6v6M20 4l-9 9M10 5H5v14h14v-5",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
  play: "M8 5l11 7-11 7z",
} as const;
export type Icon = keyof typeof PATHS;

export const icon = (name: Icon, size = 24): SVGSVGElement => {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  const look = {
    viewBox: "0 0 24 24",
    width: String(size),
    height: String(size),
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2.2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  };
  for (const [key, value] of Object.entries(look)) svg.setAttribute(key, value);
  path.setAttribute("d", PATHS[name]);
  svg.append(path);
  return svg;
};
