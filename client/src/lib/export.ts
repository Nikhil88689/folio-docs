import TurndownService from 'turndown';

const safeName = (title: string) => (title.trim() || 'document').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportMarkdown(title: string, html: string) {
  const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', codeBlockStyle: 'fenced' });
  td.addRule('underline', { filter: ['u'], replacement: (content) => `<u>${content}</u>` });
  td.addRule('strike', { filter: ['s', 'del'], replacement: (content) => `~~${content}~~` });
  download(`${safeName(title)}.md`, td.turndown(html), 'text/markdown;charset=utf-8');
}

export function exportHtml(title: string, html: string) {
  const escaped = title.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>${escaped}</title>
<style>body{font-family:Georgia,serif;max-width:720px;margin:48px auto;padding:0 24px;line-height:1.6;color:#1f2937}</style>
</head><body>${html}</body></html>`;
  download(`${safeName(title)}.html`, page, 'text/html;charset=utf-8');
}
