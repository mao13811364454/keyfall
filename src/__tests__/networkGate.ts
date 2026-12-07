import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

export function filesUnder(dir: string, includeTests = false): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = join(dir, entry.name);
    if (!includeTests && (entry.name === '__tests__' || /\.test\./.test(entry.name))) return [];
    return entry.isDirectory() ? filesUnder(file, includeTests) : [file];
  });
}

const namespaces = new Set(['http://www.w3.org/2000/svg', 'http://www.w3.org/1998/Math/MathML']);
const external = (s: string) => !namespaces.has(s) && /https?:\/\/|(?:^|[\s"'(,])\/\//i.test(s);
const api = new Set(['fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource']);

function scriptIssues(name: string, source: string) {
  const tree = ts.createSourceFile(
    name,
    source,
    ts.ScriptTarget.Latest,
    true,
    name.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const issues: string[] = [];
  function visit(n: ts.Node) {
    if (
      (ts.isIdentifier(n) && api.has(n.text)) ||
      ((ts.isStringLiteralLike(n) || ts.isTemplateLiteralToken(n)) && external(n.text))
    ) {
      issues.push(n.getText(tree));
    }
    ts.forEachChild(n, visit);
  }
  visit(tree);
  return issues;
}

function cssIssues(css: string, compiled: boolean) {
  const refs = /(?:url\(\s*|@import\s+)(?:["']([^"']*)["']|([^)'";\s]+))/gi;
  const style = css.replace(/\/\*[\s\S]*?\*\//g, '');
  if (!compiled) {
    const literals = [...style.matchAll(/"([^"]*)"|'([^']*)'|url\(\s*([^)'"]+)\)/gi)];
    return literals.map((m) => m[1] ?? m[2] ?? m[3]!).filter(external);
  }
  return [...style.matchAll(refs)].map((match) => match[1] ?? match[2]!).filter(external);
}

export function networkIssues(file: string, text = readFileSync(file, 'utf8'), compiled = false): string[] {
  if (file.endsWith('.css')) return cssIssues(text, compiled);
  if (!file.endsWith('.html')) return scriptIssues(file, text);
  const dom = new DOMParser().parseFromString(text, 'text/html');
  const issues: string[] = [];
  for (const el of dom.querySelectorAll('*')) {
    for (const attribute of el.attributes) {
      if (!compiled && attribute.name.startsWith('on'))
        issues.push(...scriptIssues('handler.js', attribute.value));
      if (attribute.name === 'style') issues.push(...cssIssues(attribute.value, compiled));
      if (
        (!compiled || /^(src|href|srcset|poster|data)$/i.test(attribute.name)) &&
        external(attribute.value)
      ) {
        issues.push(attribute.value);
      }
    }
    if (el.tagName === 'STYLE') issues.push(...cssIssues(el.textContent ?? '', compiled));
    if (el.tagName === 'SCRIPT' && !compiled) issues.push(...scriptIssues('inline.js', el.textContent ?? ''));
  }
  return issues;
}
