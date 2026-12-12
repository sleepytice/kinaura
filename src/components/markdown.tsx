import React from "react";

/** Tiny, safe markdown subset for Kina's briefings: paragraphs, "- " lists, **bold**, _italic_. */
function inline(s: string, key: string): React.ReactNode[] {
  const parts = s.split(/(\*\*[^*]+\*\*|_[^_]+_)/g);
  return parts.map((p, i) =>
    p.startsWith("**") && p.endsWith("**") ? (
      <strong key={`${key}-${i}`}>{p.slice(2, -2)}</strong>
    ) : p.startsWith("_") && p.endsWith("_") && p.length > 2 ? (
      <em key={`${key}-${i}`}>{p.slice(1, -1)}</em>
    ) : (
      p
    ),
  );
}

export function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`ul${blocks.length}`}>{list.map((l, i) => <li key={i}>{inline(l, `li${i}`)}</li>)}</ul>);
    list = [];
  };
  text.split("\n").forEach((line, i) => {
    const t = line.trim();
    if (/^[-*] /.test(t)) list.push(t.slice(2));
    else {
      flush();
      if (t) blocks.push(<p key={`p${i}`}>{inline(t.replace(/^#+\s*/, ""), `p${i}`)}</p>);
    }
  });
  flush();
  return <div className="prose-kina text-sm leading-relaxed">{blocks}</div>;
}
