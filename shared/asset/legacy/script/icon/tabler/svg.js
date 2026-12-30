function svgPaths(payload, style, name) {
  const map = payload[style];
  return (map && map[name]) || "";
}

function pathList(inner) {
  return inner.match(/<path\b[^>]*\/>/g) || [];
}

function innerForCode(inner, color) {
  if (color && color !== "currentColor") {
    return inner.split('fill="currentColor"').join('fill="' + color + '"');
  }
  return inner;
}

function svgClass(style, name) {
  return "icon icon-" + name + (style === "filled" ? "-filled" : "");
}

export function buildSvgString(payload, name, style, size, stroke, color, opts) {
  const c = color || "currentColor";
  const cls = svgClass(style, name);
  const open =
    style === "filled"
      ? '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="' +
      c +
      '" class="' +
      cls +
      '">'
      : '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="none" stroke="' +
      c +
      '" stroke-width="' +
      stroke +
      '" stroke-linecap="round" stroke-linejoin="round" class="' +
      cls +
      '">';
  const inner = innerForCode(svgPaths(payload, style, name), c);
  const bbox = '<path stroke="none" d="M0 0h24v24H0z" fill="none" />';
  if (opts && opts.pretty) {
    const parts = pathList(inner);
    return (
      open +
      "\n  " +
      bbox +
      (parts.length ? "\n" + parts.map((p) => "  " + p).join("\n") : "") +
      "\n</svg>"
    );
  }
  return open + bbox + inner + "</svg>";
}

function buildJsx(payload, name, style, size, stroke, color) {
  const c = color || "currentColor";
  const cls = svgClass(style, name);
  const open =
    style === "filled"
      ? '<svg xmlns="http://www.w3.org/2000/svg" width={' +
      size +
      "} height={" +
      size +
      '} viewBox="0 0 24 24" fill="' +
      c +
      '" className="' +
      cls +
      '">'
      : '<svg xmlns="http://www.w3.org/2000/svg" width={' +
      size +
      "} height={" +
      size +
      '} viewBox="0 0 24 24" fill="none" stroke="' +
      c +
      '" strokeWidth={' +
      stroke +
      '} strokeLinecap="round" strokeLinejoin="round" className="' +
      cls +
      '">';
  const parts = pathList(innerForCode(svgPaths(payload, style, name), c));
  return open + "\n" + parts.map((p) => "  " + p).join("\n") + "\n</svg>";
}

function pascalName(name) {
  return name
    .split("-")
    .map((seg) => (seg ? seg.charAt(0).toUpperCase() + seg.slice(1) : ""))
    .join("");
}

export function reactName(name, style) {
  return "Icon" + pascalName(name) + (style === "filled" ? "Filled" : "");
}

function svgDataUri(payload, name, style, size, stroke, color) {
  const svg = buildSvgString(payload, name, style, size, stroke, color);
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

export function generateCode(payload, format, name, style, size, stroke, color) {
  const cls = "icon-" + name + (style === "filled" ? "-filled" : "");

  switch (format) {
    case "svg":
      return buildSvgString(payload, name, style, size, stroke, color, { pretty: true });
    case "jsx":
      return buildJsx(payload, name, style, size, stroke, color);
    case "css": {
      const uri = svgDataUri(payload, name, style, size, stroke, color);
      return (
        "." +
        cls +
        " {\n  display: inline-block;\n  width: " +
        size +
        "px;\n  height: " +
        size +
        "px;\n  background-color: " +
        (color === "currentColor" ? "currentColor" : color) +
        ';\n  -webkit-mask: url("' +
        uri +
        '") center / contain no-repeat;\n  mask: url("' +
        uri +
        '") center / contain no-repeat;\n}'
      );
    }
    case "datauri":
      return svgDataUri(payload, name, style, size, stroke, color);
  }
  return "";
}
