import { Fragment, type ReactNode } from 'react';

/**
 * A small Markdown renderer for replies: headings, paragraphs, emphasis,
 * inline code, fenced code, lists, tables, quotes and links. It builds React
 * elements (no HTML injection), and only http(s) links are rendered as links.
 */
type Block =
  | { t: 'h'; level: number; text: string }
  | { t: 'p'; text: string }
  | { t: 'code'; text: string; lang: string }
  | { t: 'ul' | 'ol'; items: string[] }
  | { t: 'quote'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] }
  | { t: 'hr' };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

export function parseBlocks(src: string): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = line.match(/^```(\w*)/);
    if (fence) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.startsWith('```')) body.push(lines[i++]!);
      i++;
      out.push({ t: 'code', text: body.join('\n'), lang: fence[1] ?? '' });
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      out.push({ t: 'h', level: h[1]!.length, text: h[2]!.trim() });
      i++;
      continue;
    }
    if (/^(-{3,}|\*{3,})\s*$/.test(line)) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    if (line.trim().startsWith('|') && lines[i + 1] && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1]!)) {
      const head = cells(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.trim().startsWith('|')) rows.push(cells(lines[i++]!));
      out.push({ t: 'table', head, rows });
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const items: string[] = [];
      while (i < lines.length && (ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*+]\s+/).test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''));
        i++;
        while (i < lines.length && /^\s{2,}\S/.test(lines[i]!) && !/^\s*(?:[-*+]|\d+[.)])\s+/.test(lines[i]!)) items[items.length - 1] += ` ${lines[i++]!.trim()}`;
      }
      out.push({ t: ordered ? 'ol' : 'ul', items });
      continue;
    }
    if (line.startsWith('>')) {
      const body: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) body.push(lines[i++]!.replace(/^>\s?/, ''));
      out.push({ t: 'quote', text: body.join(' ') });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#{1,4}\s|```|>|\s*[-*+]\s|\s*\d+[.)]\s|\|)/.test(lines[i]!)) para.push(lines[i++]!);
    if (para.length === 0) para.push(lines[i++]!);
    out.push({ t: 'p', text: para.join('\n') });
  }
  return out;
}

function inline(text: string, key = 'i'): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|(\[[^\]]+\]\((https?:\/\/[^\s)]+)\))|(https?:\/\/[^\s<)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) nodes.push(text.slice(last, m.index));
    const k = `${key}-${n++}`;
    if (m[1]) nodes.push(<code key={k}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) nodes.push(<strong key={k}>{inline(m[2].slice(2, -2), k)}</strong>);
    else if (m[3]) nodes.push(<em key={k}>{inline(m[3].slice(1, -1), k)}</em>);
    else if (m[4]) {
      const label = m[4].slice(1, m[4].indexOf(']('));
      nodes.push(
        <a key={k} href={m[5]} target="_blank" rel="noopener noreferrer nofollow">
          {label}
        </a>,
      );
    } else if (m[6]) {
      nodes.push(
        <a key={k} href={m[6]} target="_blank" rel="noopener noreferrer nofollow">
          {m[6]}
        </a>,
      );
    }
    last = re.lastIndex;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes.map((node, idx) =>
    typeof node === 'string' ? (
      <Fragment key={`${key}-t${idx}`}>
        {node.split('\n').map((part, j, all) => (
          <Fragment key={j}>
            {part}
            {j < all.length - 1 && <br />}
          </Fragment>
        ))}
      </Fragment>
    ) : (
      node
    ),
  );
}

export function Markdown({ text }: { text: string }) {
  const blocks = parseBlocks(text);
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h': {
            const Tag = (['h2', 'h3', 'h4', 'h5'] as const)[b.level - 1]!;
            return <Tag key={i}>{inline(b.text, `h${i}`)}</Tag>;
          }
          case 'p':
            return <p key={i}>{inline(b.text, `p${i}`)}</p>;
          case 'code':
            return (
              <pre key={i}>
                <code>{b.text}</code>
              </pre>
            );
          case 'ul':
            return (
              <ul key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it, `u${i}-${j}`)}</li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>{inline(it, `o${i}-${j}`)}</li>
                ))}
              </ol>
            );
          case 'quote':
            return <blockquote key={i}>{inline(b.text, `q${i}`)}</blockquote>;
          case 'hr':
            return <hr key={i} />;
          case 'table':
            return (
              <div className="md-table" key={i}>
                <table>
                  <thead>
                    <tr>
                      {b.head.map((c, j) => (
                        <th key={j} scope="col">
                          {inline(c, `th${i}-${j}`)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, k) => (
                          <td key={k}>{inline(c, `td${i}-${j}-${k}`)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </>
  );
}

/** Headings in a reply, for the document outline. */
export function outline(text: string) {
  return parseBlocks(text)
    .filter((b): b is Extract<Block, { t: 'h' }> => b.t === 'h' && b.level <= 2)
    .map((b) => b.text.replace(/[*`]/g, ''));
}

/** Long or structured replies get a document view. */
export function isDocument(text: string) {
  const blocks = parseBlocks(text);
  return text.length > 1600 || blocks.filter((b) => b.t === 'h').length >= 2 || blocks.some((b) => b.t === 'table');
}
