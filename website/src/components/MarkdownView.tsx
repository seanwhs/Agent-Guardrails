import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Prism as SyntaxHighlighter } from "react-syntax-highlighter";
import { oneLight } from "react-syntax-highlighter/dist/esm/styles/prism";
import { withBase } from "../lib/utils";
import { Badge } from "./ui";
import React from "react";

/** Markdown renderer with syntax-highlighted code and GFM tables. */
export default function MarkdownView({ text }: { text: string }) {
  return (
    <div className="prose-gate max-w-none text-[15px] leading-7 text-slate-800">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: (p) => <h2 className="mt-2 text-2xl font-extrabold text-slate-900" {...p} />,
          h2: (p) => <h3 className="mt-6 text-xl font-bold text-slate-900" {...p} />,
          h3: (p) => <h4 className="mt-5 text-lg font-bold text-slate-800" {...p} />,
          a: (p) => <a className="text-cyan-700 underline decoration-cyan-300" target="_blank" rel="noreferrer" {...p} />,
          blockquote: (p) => (
            <blockquote className="my-4 rounded-r-xl border-l-4 border-cyan-500 bg-cyan-50/60 px-4 py-2 text-slate-700" {...p} />
          ),
          table: (p) => (
            <div className="md-table-wrap">
              <table {...p} />
            </div>
          ),
          code({ className, children, ...props }) {
            const match = /language-(\w+)/.exec(className || "");
            const codeText = String(children).replace(/\n$/, "");
            if (!match) return <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[13px]" {...props}>{children}</code>;
            const lang = match[1];
            return (
              <div className="my-4 overflow-hidden rounded-xl border border-slate-200">
                <div className="flex items-center justify-between bg-slate-100 px-3 py-1.5">
                  <span className="text-[11px] font-bold tracking-wide text-slate-500">{lang.toUpperCase()}</span>
                  <Badge tone="indigo">listing</Badge>
                </div>
                <SyntaxHighlighter
                  language={lang === "text" ? "markdown" : lang}
                  style={oneLight}
                  showLineNumbers={false}
                  wrapLongLines
                  customStyle={{ margin: 0, fontSize: "13px", background: "#F8FAFC" }}
                  codeTagProps={{ style: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" } }}
                >
                  {codeText}
                </SyntaxHighlighter>
              </div>
            );
          },
          img: (p) => <img className="mx-auto max-w-full rounded-xl border border-slate-200" loading="lazy" {...p} />,
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

/** Image helper that resolves paths under the deployment base. */
export function BaseImg({ src, alt, className }: { src: string; alt: string; className?: string }) {
  return <img src={withBase(src)} alt={alt} className={className} loading="lazy" />;
}
