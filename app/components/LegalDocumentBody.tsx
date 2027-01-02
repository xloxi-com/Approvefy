import { Fragment, type ReactNode } from "react";

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <s-text key={index} type="strong">{part.slice(2, -2)}</s-text>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <s-text key={index}>{part.slice(1, -1)}</s-text>;
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function isTableSeparator(line: string): boolean {
  return /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(line.trim());
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

export function LegalDocumentBody({ markdown }: { markdown: string }) {
  const lines = String(markdown || "").replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;
  let key = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    if (trimmed === "---") {
      blocks.push(<s-divider key={key++} />);
      index += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      blocks.push(
        <s-heading key={key++}>{heading[2].replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")}</s-heading>,
      );
      index += 1;
      continue;
    }

    if (trimmed.startsWith("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const headers = splitTableRow(trimmed);
      index += 2;
      const rows: string[][] = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      blocks.push(
        <s-table key={key++} variant="auto">
          <s-table-header-row>
            {headers.map((header) => (
              <s-table-header key={header}>{header}</s-table-header>
            ))}
          </s-table-header-row>
          <s-table-body>
            {rows.map((row, rowIndex) => (
              <s-table-row key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <s-table-cell key={cellIndex}>{renderInline(cell)}</s-table-cell>
                ))}
              </s-table-row>
            ))}
          </s-table-body>
        </s-table>,
      );
      continue;
    }

    if (/^[-*]\s+/.test(trimmed) || /^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (
        index < lines.length &&
        (/^[-*]\s+/.test(lines[index].trim()) || /^\d+\.\s+/.test(lines[index].trim()))
      ) {
        items.push(lines[index].trim().replace(/^([-*]|\d+\.)\s+/, ""));
        index += 1;
      }
      blocks.push(
        <s-unordered-list key={key++}>
          {items.map((item, itemIndex) => (
            <s-list-item key={itemIndex}>{renderInline(item)}</s-list-item>
          ))}
        </s-unordered-list>,
      );
      continue;
    }

    const paragraph: string[] = [trimmed.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^(#{1,3})\s+/.test(lines[index].trim()) &&
      lines[index].trim() !== "---" &&
      !lines[index].trim().startsWith("|") &&
      !/^[-*]\s+/.test(lines[index].trim()) &&
      !/^\d+\.\s+/.test(lines[index].trim())
    ) {
      paragraph.push(lines[index].trim().replace(/\[([^\]]+)\]\([^)]+\)/g, "$1"));
      index += 1;
    }
    blocks.push(
      <s-paragraph key={key++}>{renderInline(paragraph.join(" "))}</s-paragraph>,
    );
  }

  return <s-stack gap="small">{blocks}</s-stack>;
}
