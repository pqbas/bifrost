import type { ReactElement, ReactNode } from "react";

function inline(text: string, key: string): ReactNode[] {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 1) return <code key={`${key}-${i}`}>{part.slice(1, -1)}</code>;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 3) return <strong key={`${key}-${i}`}>{part.slice(2, -2)}</strong>;
    return part.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  });
}

type Block = { type: "h"; level: number; text: string } | { type: "p"; text: string } | { type: "ul" | "ol"; items: string[] } | { type: "pre"; text: string } | { type: "table"; rows: string[][] } | { type: "quote"; text: string };

function parse(markdown: string): Block[] {
  const blocks: Block[] = [];
  const lines = markdown.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("```")) {
      const body: string[] = [];
      for (i++; i < lines.length && !(lines[i] ?? "").startsWith("```"); i++) body.push(lines[i] ?? "");
      blocks.push({ type: "pre", text: body.join("\n") });
      continue;
    }
    const heading = /^(#{1,3}) (.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (heading) blocks.push({ type: "h", level: heading[1]?.length ?? 1, text: heading[2] ?? "" });
    else if (/^- /.test(line)) last?.type === "ul" ? last.items.push(line.slice(2)) : blocks.push({ type: "ul", items: [line.slice(2)] });
    else if (/^\d+\. /.test(line)) last?.type === "ol" ? last.items.push(line.replace(/^\d+\. /, "")) : blocks.push({ type: "ol", items: [line.replace(/^\d+\. /, "")] });
    else if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      last?.type === "table" ? last.rows.push(cells) : blocks.push({ type: "table", rows: [cells] });
    } else if (line.startsWith("> ")) blocks.push({ type: "quote", text: line.slice(2) });
    else if (line.trim()) last?.type === "p" ? (last.text += ` ${line}`) : blocks.push({ type: "p", text: line });
  }
  return blocks;
}

function checkItem(item: string, key: string): ReactNode {
  const box = /^\[( |x)\] (.*)$/.exec(item);
  if (!box) return inline(item, key);
  return (
    <>
      <span className={`hf-check${box[1] === "x" ? " done" : ""}`} aria-hidden="true" />
      {inline(box[2] ?? "", key)}
    </>
  );
}

export function Markdown({ text }: { text: string }): ReactElement {
  return (
    <div className="hf-md">
      {parse(text).map((b, i) => {
        const key = String(i);
        switch (b.type) {
          case "h":
            return b.level === 1 ? <h4 key={key}>{inline(b.text, key)}</h4> : b.level === 2 ? <h5 key={key}>{inline(b.text, key)}</h5> : <h6 key={key}>{inline(b.text, key)}</h6>;
          case "p":
            return <p key={key}>{inline(b.text, key)}</p>;
          case "quote":
            return <p key={key} className="hf-quote">{inline(b.text, key)}</p>;
          case "ul":
            return <ul key={key}>{b.items.map((it, j) => <li key={j}>{checkItem(it, `${key}-${j}`)}</li>)}</ul>;
          case "ol":
            return <ol key={key}>{b.items.map((it, j) => <li key={j}>{inline(it, `${key}-${j}`)}</li>)}</ol>;
          case "pre":
            return <pre key={key}>{b.text}</pre>;
          case "table":
            return (
              <div key={key} className="hf-table">
                <table>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>{r.map((c, k) => (j === 0 ? <th key={k}>{inline(c, `${key}-${j}-${k}`)}</th> : <td key={k}>{inline(c, `${key}-${j}-${k}`)}</td>))}</tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
