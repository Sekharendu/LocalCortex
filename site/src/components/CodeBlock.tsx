import { useRef, useState, type ComponentProps } from "react";
import { CheckIcon, CopyIcon } from "./Icons";

// Replaces MDX's <pre>. Fences with a language (```bash) get a header row with
// the language name and an icon-only copy button; plain fences render as a bare block.
// The language arrives as data-language, set by the Shiki transformer in
// vite.config.ts.
export default function CodeBlock(props: ComponentProps<"pre"> & { "data-language"?: string }) {
  const { "data-language": lang, ...rest } = props;
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  const showHeader = !!lang && !["text", "txt", "plaintext"].includes(lang);

  async function copy() {
    try {
      await navigator.clipboard.writeText(ref.current?.textContent ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked (insecure context / permissions); nothing to do.
    }
  }

  if (!showHeader) return <pre ref={ref} {...rest} />;

  return (
    <div className="code-block">
      <div className="code-block-header">
        <span>{lang}</span>
        <button
          type="button"
          className={`icon-button${copied ? " copied" : ""}`}
          onClick={copy}
          aria-label={copied ? "Copied" : "Copy code"}
          title={copied ? "Copied" : "Copy code"}
        >
          {copied ? <CheckIcon /> : <CopyIcon />}
        </button>
      </div>
      <pre ref={ref} {...rest} />
    </div>
  );
}
