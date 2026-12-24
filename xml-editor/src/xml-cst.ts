import type { ValidationResult } from "./types.ts";

export type XmlAttrSpan = {
  name: string;
  value: string;
  quote: '"' | "'";
  attrStart: number;
  attrEnd: number;
  valueStart: number;
  valueEnd: number;
};

export type XmlElement = {
  kind: "element";
  name: string;
  start: number;
  end: number;
  openTagStart: number;
  openTagEnd: number;
  closeTagStart: number | null;
  closeTagEnd: number | null;
  selfClosing: boolean;
  attrs: XmlAttrSpan[];
  children: XmlNode[];
};

export type XmlText = {
  kind: "text";
  start: number;
  end: number;
  raw: string;
};

export type XmlComment = {
  kind: "comment";
  start: number;
  end: number;
};

export type XmlNode = XmlElement | XmlText | XmlComment;

export type ParseXmlResult =
  | { ok: true; root: XmlElement }
  | { ok: false; error: string };

const NAME_RE = /^[A-Za-z_:][\w:.-]*/;

export function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (full, entity: string) => {
    if (entity === "amp") return "&";
    if (entity === "lt") return "<";
    if (entity === "gt") return ">";
    if (entity === "quot") return '"';
    if (entity === "apos") return "'";
    if (entity.startsWith("#x")) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith("#")) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return full;
  });
}

export function escapeXmlAttr(value: string, quote: '"' | "'" = '"'): string {
  const escaped = value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
  return quote === '"' ? escaped.replaceAll('"', "&quot;") : escaped.replaceAll("'", "&apos;");
}

export function escapeXmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function lineColAt(source: string, index: number): string {
  const before = source.slice(0, index);
  const lines = before.split("\n");
  return `line ${lines.length}, col ${lines.at(-1)!.length + 1}`;
}

export function parseXmlCst(source: string): ParseXmlResult {
  const len = source.length;
  let pos = source.startsWith("\uFEFF") ? 1 : 0;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;

  const pushText = (start: number, end: number) => {
    if (end <= start) return;
    const raw = source.slice(start, end);
    if (stack.length === 0) {
      if (raw.trim() !== "") {
        throw new Error(`Unexpected text outside root element at ${lineColAt(source, start)}`);
      }
      return;
    }
    stack.at(-1)!.children.push({ kind: "text", start, end, raw });
  };

  try {
    while (pos < len) {
      const lt = source.indexOf("<", pos);
      if (lt === -1) {
        pushText(pos, len);
        pos = len;
        break;
      }
      if (lt > pos) {
        pushText(pos, lt);
        pos = lt;
      }

      if (source.startsWith("<!--", pos)) {
        const end = source.indexOf("-->", pos + 4);
        if (end === -1) {
          return { ok: false, error: `Unclosed XML comment at ${lineColAt(source, pos)}` };
        }
        const commentEnd = end + 3;
        if (stack.length > 0) {
          stack.at(-1)!.children.push({ kind: "comment", start: pos, end: commentEnd });
        }
        pos = commentEnd;
        continue;
      }

      if (source.startsWith("<?", pos)) {
        const end = source.indexOf("?>", pos + 2);
        if (end === -1) {
          return { ok: false, error: `Unclosed processing instruction at ${lineColAt(source, pos)}` };
        }
        pos = end + 2;
        continue;
      }

      if (source.startsWith("<![CDATA[", pos)) {
        const end = source.indexOf("]]>", pos + 9);
        if (end === -1) {
          return { ok: false, error: `Unclosed CDATA section at ${lineColAt(source, pos)}` };
        }
        if (stack.length === 0) {
          return { ok: false, error: `CDATA outside root element at ${lineColAt(source, pos)}` };
        }
        const cdataEnd = end + 3;
        stack.at(-1)!.children.push({ kind: "text", start: pos, end: cdataEnd, raw: source.slice(pos, cdataEnd) });
        pos = cdataEnd;
        continue;
      }

      if (source.startsWith("<!", pos)) {
        const end = source.indexOf(">", pos + 2);
        if (end === -1) {
          return { ok: false, error: `Unclosed declaration at ${lineColAt(source, pos)}` };
        }
        pos = end + 1;
        continue;
      }

      if (source.startsWith("</", pos)) {
        const closeStart = pos;
        pos += 2;
        const nameMatch = NAME_RE.exec(source.slice(pos));
        if (!nameMatch) {
          return { ok: false, error: `Invalid closing tag at ${lineColAt(source, closeStart)}` };
        }
        const name = nameMatch[0];
        pos += name.length;
        while (pos < len && /\s/.test(source[pos]!)) pos++;
        if (source[pos] !== ">") {
          return { ok: false, error: `Expected '>' in closing tag </${name}> at ${lineColAt(source, pos)}` };
        }
        pos += 1;
        const top = stack.pop();
        if (!top) {
          return { ok: false, error: `Unexpected closing tag </${name}> at ${lineColAt(source, closeStart)}` };
        }
        if (top.name !== name) {
          return {
            ok: false,
            error: `Mismatched closing tag </${name}> for <${top.name}> at ${lineColAt(source, closeStart)}`,
          };
        }
        top.closeTagStart = closeStart;
        top.closeTagEnd = pos;
        top.end = pos;
        continue;
      }

      // Opening tag
      const openStart = pos;
      pos += 1;
      const nameMatch = NAME_RE.exec(source.slice(pos));
      if (!nameMatch) {
        return { ok: false, error: `Invalid tag name at ${lineColAt(source, openStart)}` };
      }
      const name = nameMatch[0];
      pos += name.length;
      const attrs: XmlAttrSpan[] = [];
      const seenAttrs = new Set<string>();
      let selfClosing = false;

      while (pos < len) {
        const wsStart = pos;
        while (pos < len && /\s/.test(source[pos]!)) pos++;
        if (source.startsWith("/>", pos)) {
          selfClosing = true;
          pos += 2;
          break;
        }
        if (source[pos] === ">") {
          pos += 1;
          break;
        }
        if (pos === wsStart && attrs.length > 0) {
          return { ok: false, error: `Expected whitespace between attributes at ${lineColAt(source, pos)}` };
        }
        const attrStart = pos;
        const attrMatch = NAME_RE.exec(source.slice(pos));
        if (!attrMatch) {
          return { ok: false, error: `Invalid attribute in <${name}> at ${lineColAt(source, pos)}` };
        }
        const attrName = attrMatch[0];
        if (seenAttrs.has(attrName)) {
          return { ok: false, error: `Duplicate attribute "${attrName}" in <${name}> at ${lineColAt(source, attrStart)}` };
        }
        seenAttrs.add(attrName);
        pos += attrName.length;
        while (pos < len && /\s/.test(source[pos]!)) pos++;
        if (source[pos] !== "=") {
          return { ok: false, error: `Expected '=' after attribute "${attrName}" at ${lineColAt(source, pos)}` };
        }
        pos += 1;
        while (pos < len && /\s/.test(source[pos]!)) pos++;
        const quote = source[pos];
        if (quote !== '"' && quote !== "'") {
          return { ok: false, error: `Expected quoted value for "${attrName}" at ${lineColAt(source, pos)}` };
        }
        pos += 1;
        const valueStart = pos;
        const closeQuote = source.indexOf(quote, pos);
        if (closeQuote === -1) {
          return { ok: false, error: `Unclosed attribute quote for "${attrName}" at ${lineColAt(source, valueStart)}` };
        }
        const valueEnd = closeQuote;
        const rawValue = source.slice(valueStart, valueEnd);
        pos = closeQuote + 1;
        attrs.push({
          name: attrName,
          value: decodeXmlEntities(rawValue),
          quote,
          attrStart,
          attrEnd: pos,
          valueStart,
          valueEnd,
        });
      }

      if (pos > len || (!selfClosing && source[pos - 1] !== ">")) {
        return { ok: false, error: `Unclosed opening tag <${name}> at ${lineColAt(source, openStart)}` };
      }

      const element: XmlElement = {
        kind: "element",
        name,
        start: openStart,
        end: pos,
        openTagStart: openStart,
        openTagEnd: pos,
        closeTagStart: null,
        closeTagEnd: null,
        selfClosing,
        attrs,
        children: [],
      };

      if (stack.length > 0) {
        stack.at(-1)!.children.push(element);
      } else {
        if (root) {
          return { ok: false, error: `Multiple root elements (<${name}>) at ${lineColAt(source, openStart)}` };
        }
        root = element;
      }

      if (!selfClosing) {
        stack.push(element);
      }
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Invalid XML" };
  }

  if (stack.length > 0) {
    const unclosed = stack.at(-1)!;
    return {
      ok: false,
      error: `Unclosed element <${unclosed.name}> opened at ${lineColAt(source, unclosed.openTagStart)}`,
    };
  }

  if (!root) {
    return { ok: false, error: "Document has no root XML element" };
  }

  return { ok: true, root };
}

export function validateXmlWellFormed(source: string): ValidationResult {
  const result = parseXmlCst(source);
  if (result.ok) {
    return { valid: true, message: "XML is well-formed" };
  }
  return { valid: false, message: "XML needs attention", detail: result.error };
}

export function getAttr(el: XmlElement, name: string): string | undefined {
  return el.attrs.find((a) => a.name === name)?.value;
}

export function findChildElements(el: XmlElement, tagName?: string): XmlElement[] {
  const result: XmlElement[] = [];
  for (const child of el.children) {
    if (child.kind === "element" && (!tagName || child.name === tagName)) {
      result.push(child);
    }
  }
  return result;
}

export function getElementText(el: XmlElement): string {
  return el.children
    .filter((c): c is XmlText => c.kind === "text")
    .map((c) => decodeXmlEntities(c.raw))
    .join("");
}

export function setAttrSpan(
  source: string,
  el: XmlElement,
  name: string,
  value: string | null,
): string {
  const existing = el.attrs.find((a) => a.name === name);
  if (existing) {
    if (value === null) {
      let removeStart = existing.attrStart;
      while (removeStart > el.openTagStart && /[ \t]/.test(source[removeStart - 1]!)) {
        removeStart--;
      }
      return source.slice(0, removeStart) + source.slice(existing.attrEnd);
    }
    const encoded = escapeXmlAttr(value, existing.quote);
    return source.slice(0, existing.valueStart) + encoded + source.slice(existing.valueEnd);
  }

  if (value === null) return source;
  const encoded = escapeXmlAttr(value, '"');
  const insertOffset = el.selfClosing ? el.openTagEnd - 2 : el.openTagEnd - 1;
  // Preserve space before `/>` if the tag originally had ` />`
  const hadSpaceBeforeSlash = el.selfClosing && /[ \t]/.test(source[insertOffset - 1] ?? "");
  const insertion = hadSpaceBeforeSlash ? `${name}="${encoded}" ` : ` ${name}="${encoded}"`;
  return source.slice(0, insertOffset) + insertion + source.slice(insertOffset);
}

export function setChildTextSpan(source: string, el: XmlElement, text: string): string {
  const encoded = escapeXmlText(text);
  if (el.selfClosing) {
    const openWithoutSlash = source.slice(el.openTagStart, el.openTagEnd - 2).trimEnd();
    return (
      source.slice(0, el.openTagStart) +
      `${openWithoutSlash}>${encoded}</${el.name}>` +
      source.slice(el.openTagEnd)
    );
  }
  const innerStart = el.openTagEnd;
  const innerEnd = el.closeTagStart!;
  return source.slice(0, innerStart) + encoded + source.slice(innerEnd);
}

function detectLineIndent(source: string, offset: number): string {
  const lineStart = source.lastIndexOf("\n", offset - 1) + 1;
  const linePrefix = source.slice(lineStart, offset);
  const match = /^([ \t]*)/.exec(linePrefix);
  return match ? match[1]! : "";
}

function detectChildIndent(source: string, parent: XmlElement): string {
  const firstChildEl = parent.children.find((c): c is XmlElement => c.kind === "element");
  if (firstChildEl) {
    return detectLineIndent(source, firstChildEl.start);
  }
  const parentIndent = detectLineIndent(source, parent.start);
  return `${parentIndent}\t`;
}

export function appendChildElement(
  source: string,
  parent: XmlElement,
  elementXml: string,
): string {
  const parentIndent = detectLineIndent(source, parent.start);
  const childIndent = detectChildIndent(source, parent);
  const indentedElement = elementXml
    .split("\n")
    .map((line, i) => (i === 0 ? `${childIndent}${line}` : `${childIndent}${line}`))
    .join("\n");

  if (parent.selfClosing) {
    const openWithoutSlash = source.slice(parent.openTagStart, parent.openTagEnd - 2).trimEnd();
    const expanded = `${openWithoutSlash}>\n${indentedElement}\n${parentIndent}</${parent.name}>`;
    return source.slice(0, parent.openTagStart) + expanded + source.slice(parent.openTagEnd);
  }

  const closeLineStart = source.lastIndexOf("\n", parent.closeTagStart! - 1);
  if (closeLineStart >= parent.openTagEnd) {
    const insertAt = closeLineStart + 1;
    return source.slice(0, insertAt) + `${indentedElement}\n` + source.slice(insertAt);
  }
  return (
    source.slice(0, parent.closeTagStart!) +
    `\n${indentedElement}\n${parentIndent}` +
    source.slice(parent.closeTagStart!)
  );
}

export function removeElementSpan(source: string, el: XmlElement): string {
  let start = el.start;
  let end = el.end;

  // Expand left to include horizontal whitespace on the same line
  while (start > 0 && (source[start - 1] === " " || source[start - 1] === "\t")) {
    start--;
  }
  // If we reached the start of a line (or start of file) and there is a newline right after `end`, remove the trailing newline too
  const atLineStart = start === 0 || source[start - 1] === "\n";
  if (atLineStart) {
    let afterEnd = end;
    while (afterEnd < source.length && (source[afterEnd] === " " || source[afterEnd] === "\t")) {
      afterEnd++;
    }
    if (source[afterEnd] === "\r" && source[afterEnd + 1] === "\n") {
      end = afterEnd + 2;
    } else if (source[afterEnd] === "\n") {
      end = afterEnd + 1;
    } else if (start > 0 && source[start - 1] === "\n") {
      start--;
    }
  }

  return source.slice(0, start) + source.slice(end);
}
