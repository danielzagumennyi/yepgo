import { memo } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
export const Md = memo(function Md({ text, image, link, doc }: { text: string; image?: (s: string) => string; link?: (h: string) => string | null; doc?: (path: string) => string }) {
  return <div className="md"><Markdown remarkPlugins={[gfm]} components={{
    table: ({ node, ...p }) => <div className="scroll"><table {...p} /></div>,
    img: ({ node, src, ...p }) => <img {...p} loading="lazy" src={image && typeof src === 'string' && !/^https?:/.test(src) ? image(src) : (src as string)} />,
    code: ({ node, children, ...p }) => { const t = String(children); return doc && /^[\w./-]+\.md$/.test(t) && t.includes('/') ? <a href={doc(t)}>{t}</a> : <code {...p}>{children}</code>; },
    a: ({ node, href, ...p }) => { const own = href && link?.(href); return own ? <a {...p} href={own} /> : <a {...p} href={href} target="_blank" rel="noreferrer" />; },
  }}>{text}</Markdown></div>;
});
