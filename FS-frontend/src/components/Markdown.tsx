import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Markdown answer/summary text. Raw HTML in the source is not rendered (react-markdown escapes it). */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: (p) => <a {...p} target="_blank" rel="noreferrer" /> }}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
