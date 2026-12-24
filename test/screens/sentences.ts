// Every text in a source file: what stands between quotes, outside of comments. Texts with something put into them come
// in pieces.

export function textsIn(source: string): string[] {
  const all: string[] = [];
  let at = 0;
  const quoted = (quote: string): void => {
    let text = "";
    for (at += 1; at < source.length && source[at] !== quote; at += 1) {
      if (source[at] === "\\") {
        const [, code] = /^u\{?([0-9a-f]+)/i.exec(source.slice(at + 1)) ?? [];
        text += code === undefined ? source[at + 1] : String.fromCodePoint(Number.parseInt(code, 16));
        at += code === undefined ? 1 : source.slice(at + 1).indexOf(code) + code.length;
      } else if (quote === "`" && source.startsWith("${", at)) {
        all.push(text);
        text = "";
        at += 2;
        code("}");
      } else text += source[at];
    }
    all.push(text);
  };
  const code = (end: string | null): void => {
    let open = 0;
    for (; at < source.length; at += 1) {
      const [one, two] = [source[at], source.slice(at, at + 2)];
      if (two === "//") at = source.indexOf("\n", at);
      else if (two === "/*") at = source.indexOf("*/", at) + 1;
      // A pattern begins where no value has ended.
      else if (one === "/" && /[(,=:[!&|?{};\n]\s*$/.test(source.slice(Math.max(0, at - 20), at))) {
        const [pattern = "/"] = /^\/(?:\\.|\[(?:\\.|[^\]])*\]|[^/\\\n])+\//.exec(source.slice(at)) ?? [];
        at += pattern.length - 1;
      } else if (one === '"' || one === "'" || one === "`") quoted(one);
      else if (one === "{") open += 1;
      else if (one === end && open === 0) return;
      else if (one === "}") open -= 1;
    }
  };
  code(null);
  return all;
}

/** What a person could read: at least two words of it, and no import path, no name of a reason. */
export const sentencesIn = (source: string): string[] => textsIn(source).filter((text) => /\p{L}[\p{L}'’]*[ ,.:;“”]+ ?\p{L}/u.test(text) && !text.startsWith("."));
