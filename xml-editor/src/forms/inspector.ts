import { findChildElements, type XmlElement } from "../xml-cst.ts";

export type InferredFieldType = "text" | "number" | "boolean";

export type AttrStats = {
  name: string;
  count: number;
  values: string[];
  inferredType: InferredFieldType;
  hasEncodedValues: boolean;
  encodedSample?: string;
};

export type ChildCollectionStats = {
  tag: string;
  totalCount: number;
  maxPerRecord: number;
  attrs: AttrStats[];
  hasNestedChildren: boolean;
  hasTextContent: boolean;
};

export type StructuralCandidate = {
  rootTag: string;
  recordTag: string;
  recordCount: number;
  distinctRootChildTags: string[];
  recordAttrs: AttrStats[];
  childCollections: ChildCollectionStats[];
  hasMixedRootContent: boolean;
  hasNestedGrandchildren: boolean;
  hasEncodedAttributes: boolean;
  hasTextContent: boolean;
  confidence: "high" | "low";
  rejectionReason?: string;
};

const NUMBER_RE = /^-?\d+(?:\.\d+)?$/;
const SEMICOLON_LIST_RE = /^[^\s;]+;[^\s;]+(?:;[^\s;]+)*$/;
const COMMA_NUM_LIST_RE = /^\d+(?:-\d+)?(?:,\d+(?:-\d+)?)+$/;

export function isEncodedAttributeValue(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return SEMICOLON_LIST_RE.test(trimmed) || COMMA_NUM_LIST_RE.test(trimmed);
}

export function inferAttributeType(values: string[]): InferredFieldType {
  const nonEmpty = values.map((v) => v.trim()).filter((v) => v.length > 0);
  if (nonEmpty.length === 0) return "text";
  if (nonEmpty.every((v) => NUMBER_RE.test(v))) return "number";
  if (nonEmpty.every((v) => v.toLowerCase() === "true" || v.toLowerCase() === "false")) {
    return "boolean";
  }
  return "text";
}

function hasNonWhitespaceText(el: XmlElement): boolean {
  return el.children.some((c) => c.kind === "text" && c.raw.trim().length > 0);
}

function collectAttrStats(elements: XmlElement[]): AttrStats[] {
  const map = new Map<string, { count: number; values: string[]; encodedSample?: string }>();

  for (const el of elements) {
    for (const attr of el.attrs) {
      let entry = map.get(attr.name);
      if (!entry) {
        entry = { count: 0, values: [] };
        map.set(attr.name, entry);
      }
      entry.count += 1;
      entry.values.push(attr.value);
      if (!entry.encodedSample && isEncodedAttributeValue(attr.value)) {
        entry.encodedSample = attr.value;
      }
    }
  }

  return [...map.entries()].map(([name, entry]) => ({
    name,
    count: entry.count,
    values: entry.values,
    inferredType: inferAttributeType(entry.values),
    hasEncodedValues: entry.encodedSample !== undefined,
    encodedSample: entry.encodedSample,
  }));
}

export function inspectXmlStructure(root: XmlElement): StructuralCandidate {
  const rootChildren = findChildElements(root);
  const tagCounts = new Map<string, number>();
  for (const child of rootChildren) {
    tagCounts.set(child.name, (tagCounts.get(child.name) ?? 0) + 1);
  }

  const distinctRootChildTags = [...tagCounts.keys()];
  if (rootChildren.length === 0) {
    return {
      rootTag: root.name,
      recordTag: "",
      recordCount: 0,
      distinctRootChildTags,
      recordAttrs: [],
      childCollections: [],
      hasMixedRootContent: false,
      hasNestedGrandchildren: false,
      hasEncodedAttributes: false,
      hasTextContent: false,
      confidence: "low",
      rejectionReason: `No child records found under <${root.name}>.`,
    };
  }

  let recordTag = distinctRootChildTags[0]!;
  let recordCount = 0;
  for (const [tag, count] of tagCounts.entries()) {
    if (count > recordCount) {
      recordTag = tag;
      recordCount = count;
    }
  }

  const hasMixedRootContent = distinctRootChildTags.length > 1;
  const records = rootChildren.filter((c) => c.name === recordTag);
  const recordAttrs = collectAttrStats(records);
  const hasTextContent = records.some(hasNonWhitespaceText);

  // Collect child collections across all records
  const childTagMap = new Map<string, { elements: XmlElement[]; maxPerRecord: number }>();
  for (const rec of records) {
    const perRecCounts = new Map<string, number>();
    for (const child of findChildElements(rec)) {
      let entry = childTagMap.get(child.name);
      if (!entry) {
        entry = { elements: [], maxPerRecord: 0 };
        childTagMap.set(child.name, entry);
      }
      entry.elements.push(child);
      perRecCounts.set(child.name, (perRecCounts.get(child.name) ?? 0) + 1);
    }
    for (const [tag, count] of perRecCounts.entries()) {
      const entry = childTagMap.get(tag)!;
      if (count > entry.maxPerRecord) entry.maxPerRecord = count;
    }
  }

  const childCollections: ChildCollectionStats[] = [...childTagMap.entries()].map(
    ([tag, entry]) => ({
      tag,
      totalCount: entry.elements.length,
      maxPerRecord: entry.maxPerRecord,
      attrs: collectAttrStats(entry.elements),
      hasNestedChildren: entry.elements.some((el) => findChildElements(el).length > 0),
      hasTextContent: entry.elements.some(hasNonWhitespaceText),
    }),
  );

  const hasNestedGrandchildren = childCollections.some(
    (col) => col.hasNestedChildren || col.hasTextContent,
  );
  const encodedRecordAttr = recordAttrs.find((a) => a.hasEncodedValues);
  const encodedChildAttr = childCollections
    .flatMap((col) => col.attrs)
    .find((a) => a.hasEncodedValues);
  const encodedAttr = encodedRecordAttr ?? encodedChildAttr;
  const hasEncodedAttributes = encodedAttr !== undefined;

  let rejectionReason: string | undefined;
  if (hasMixedRootContent) {
    rejectionReason = `Root <${root.name}> contains mixed element types (${distinctRootChildTags.join(", ")}) without an explicit descriptor.`;
  } else if (hasNestedGrandchildren) {
    rejectionReason =
      "Records contain deeply nested child elements or inline text that cannot be safely edited by a generic form.";
  } else if (hasEncodedAttributes && encodedAttr) {
    rejectionReason = `Attribute "${encodedAttr.name}" contains encoded list values (e.g. "${encodedAttr.encodedSample}") without an explicit field definition.`;
  } else if (hasTextContent) {
    rejectionReason = "Records contain inline text content that is not represented by attributes.";
  } else if (recordCount < 2) {
    rejectionReason = `Only one <${recordTag}> element found; at least two repeated records are needed to infer a generic form.`;
  }

  return {
    rootTag: root.name,
    recordTag,
    recordCount,
    distinctRootChildTags,
    recordAttrs,
    childCollections,
    hasMixedRootContent,
    hasNestedGrandchildren,
    hasEncodedAttributes,
    hasTextContent,
    confidence: rejectionReason ? "low" : "high",
    rejectionReason,
  };
}
