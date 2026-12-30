import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

type Node = { type: string; value?: string; url?: string; children?: Node[]; data?: Record<string, unknown> };

/** Turns @handles and issue refs in plain text into markup. Code and existing links are left alone. */
function references({ handles, projectKeys }: { handles: string[]; projectKeys: string[] }) {
  const people = new Set(handles);
  const keys = new Set(projectKeys);
  const pattern = /(?<![\w@./-])(?:@([a-z0-9]+(?:-[a-z0-9]+)*)|([A-Z][A-Z0-9]{1,5}-[1-9]\d{0,8})(?![\w]))/gi;

  const split = (text: string): Node[] => {
    const out: Node[] = [];
    let last = 0;
    for (const match of text.matchAll(pattern)) {
      const [whole, handle, ref] = match;
      let node: Node | null = null;
      if (handle && people.has(handle.toLowerCase()))
        node = { type: "strong", data: { hProperties: { "data-mention": "" } }, children: [{ type: "text", value: whole }] };
      else if (ref && keys.has(ref.split("-")[0].toUpperCase()))
        node = { type: "link", url: `/issues/${ref.toUpperCase()}`, children: [{ type: "text", value: whole }] };
      if (!node) continue;
      out.push({ type: "text", value: text.slice(last, match.index) }, node);
      last = match.index + whole.length;
    }
    return [...out, { type: "text", value: text.slice(last) }];
  };

  const walk = (node: Node) => {
    if (!node.children || node.type === "link" || node.type === "linkReference") return;
    node.children = node.children.flatMap((child) => {
      if (child.type === "text") return split(child.value ?? "");
      walk(child);
      return [child];
    });
  };
  return () => (tree: unknown) => walk(tree as Node);
}

/**
 * Safe by construction: react-markdown builds React elements, shows raw HTML as plain text, drops
 * unsafe link protocols. Images may only come from this app's attachments,
 * so a comment cannot load a tracking pixel.
 */
export function Markdown({
  children,
  handles = [],
  projectKeys = [],
}: {
  children: string;
  handles?: string[];
  projectKeys?: string[];
}) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, references({ handles, projectKeys })]}
        components={{
          a({ href = "", children }) {
            if (!href) return <>{children}</>; // An unsafe protocol was removed.
            if (/^\/(?!\/)/.test(href)) return <Link href={href}>{children}</Link>;
            return (
              <a href={href} target="_blank" rel="noopener noreferrer nofollow">
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            const url = typeof src === "string" ? src : "";
            // eslint-disable-next-line @next/next/no-img-element -- private file, checked per request
            if (/^\/api\/attachments\/[\w-]+$/.test(url)) return <img src={url} alt={alt ?? ""} loading="lazy" />;
            return (
              <a href={url} target="_blank" rel="noopener noreferrer nofollow">
                {alt || url}
              </a>
            );
          },
          strong({ children, node }) {
            const mention = node?.properties?.dataMention !== undefined || node?.properties?.["data-mention"] !== undefined;
            return mention ? (
              <span className="rounded bg-accent/15 px-1 font-medium text-accent-text">{children}</span>
            ) : (
              <strong>{children}</strong>
            );
          },
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
