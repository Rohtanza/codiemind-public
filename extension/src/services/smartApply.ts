// v0.4 F8: apply a code block from a reply to a file, shown first as a diff.
//
// The block is parsed with the TypeScript compiler (bundled for the verifiers). Each top-level
// declaration in the block (function, const, class, interface, type, enum) that the file already
// declares under the same name replaces that declaration; new declarations and imports the file
// lacks are added (imports after the last import, the rest at the end). Code that is not a set of
// declarations replaces the selection, or is inserted at the cursor.
import * as path from 'path';

// eslint-disable-next-line @typescript-eslint/no-var-requires
type TS = typeof import('typescript');

export interface ApplyPlan {
  text: string;                 // the whole file after the change
  replaced: string[];           // names of declarations that were replaced
  added: string[];              // names of declarations (or imports) that were added
  mode: 'declarations' | 'selection' | 'cursor';
}

interface Decl { name: string; start: number; end: number; text: string; isImport: boolean }

function load(verifierDir: string): TS {
  // the same TypeScript the verifiers use (pinned 5.9.3)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(path.join(verifierDir, 'node_modules', 'typescript')) as TS;
}

function declarations(ts: TS, code: string): { decls: Decl[]; other: number; sf: import('typescript').SourceFile } {
  const sf = ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const decls: Decl[] = [];
  let other = 0;
  for (const st of sf.statements) {
    const start = st.getFullStart() + (st.getLeadingTriviaWidth(sf) - leadingComment(st, sf));
    const text = code.slice(start, st.getEnd());
    let name: string | undefined;
    if (ts.isImportDeclaration(st)) {
      decls.push({ name: st.moduleSpecifier.getText(sf), start, end: st.getEnd(), text, isImport: true });
      continue;
    }
    if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st) || ts.isInterfaceDeclaration(st)
         || ts.isTypeAliasDeclaration(st) || ts.isEnumDeclaration(st)) && st.name) {
      name = st.name.text;
    } else if (ts.isVariableStatement(st) && st.declarationList.declarations.length === 1
               && ts.isIdentifier(st.declarationList.declarations[0].name)) {
      name = st.declarationList.declarations[0].name.text;
    }
    if (name) { decls.push({ name, start, end: st.getEnd(), text, isImport: false }); } else { other++; }
  }
  return { decls, other, sf };
}

/** Width of the JSDoc / line comments directly attached above a statement (kept with it). */
function leadingComment(st: import('typescript').Node, sf: import('typescript').SourceFile): number {
  const full = sf.text.slice(st.getFullStart(), st.getStart(sf));
  const m = full.match(/(?:\/\*\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)+$/);
  return m ? m[0].length : 0;
}

/** The local names an import declaration binds (default, namespace and named). */
function importNames(ts: TS, text: string): string[] {
  const sf = ts.createSourceFile('i.ts', text, ts.ScriptTarget.Latest, true);
  const st = sf.statements[0];
  if (!st || !ts.isImportDeclaration(st) || !st.importClause) { return []; }
  const c = st.importClause;
  const names: string[] = [];
  if (c.name) { names.push(c.name.text); }
  if (c.namedBindings) {
    if (ts.isNamespaceImport(c.namedBindings)) { names.push(c.namedBindings.name.text); }
    else { for (const e of c.namedBindings.elements) { names.push(e.name.text); } }
  }
  return names;
}

export function planApply(verifierDir: string, fileText: string, block: string,
                          selection: { start: number; end: number } | null, cursor: number): ApplyPlan {
  const ts = load(verifierDir);
  const b = declarations(ts, block);
  const f = declarations(ts, fileText);
  const named = b.decls.filter(d => !d.isImport);
  const replaceable = named.filter(d => f.decls.some(x => !x.isImport && x.name === d.name));

  // a set of declarations that overlaps the file: merge by name
  if (named.length && b.other === 0 && replaceable.length) {
    let text = fileText;
    const replaced: string[] = [];
    const added: string[] = [];
    // replace from the end so earlier offsets stay valid
    const edits = replaceable.map(d => ({ d, at: f.decls.find(x => !x.isImport && x.name === d.name)! }))
      .sort((a, z) => z.at.start - a.at.start);
    for (const { d, at } of edits) {
      // keep the file's export: a replacement that drops `export` would break every importer
      const keepsExport = /^(?:\/\*\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*export\s/.test(at.text) && !/^(?:\/\*\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*export\s/.test(d.text);
      const body = keepsExport ? d.text.replace(/^((?:\/\*\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*)/, '$1export ') : d.text;
      text = text.slice(0, at.start) + body + text.slice(at.end);
      replaced.push(d.name);
    }
    const fresh = named.filter(d => !replaceable.includes(d));
    if (fresh.length) {
      text = text.replace(/\s*$/, '') + '\n\n' + fresh.map(d => d.text).join('\n\n') + '\n';
      added.push(...fresh.map(d => d.name));
    }
    // an import is added only when it brings in a name the file does not already import
    // (a model often re-imports existing helpers from a made-up path)
    const imported = new Set(f.decls.filter(d => d.isImport).flatMap(d => importNames(ts, d.text)));
    const missingImports = b.decls.filter(d => d.isImport && !f.decls.some(x => x.isImport && x.name === d.name)
      && importNames(ts, d.text).some(n => !imported.has(n)));
    if (missingImports.length) {
      const g = declarations(ts, text);
      const lastImport = [...g.decls].reverse().find(d => d.isImport);
      const at = lastImport ? lastImport.end : 0;
      const ins = missingImports.map(d => d.text.trim()).join('\n');
      text = text.slice(0, at) + (at ? '\n' : '') + ins + (at ? '' : '\n\n') + text.slice(at);
      added.push(...missingImports.map(d => `import ${d.name}`));
    }
    return { text, replaced: replaced.reverse(), added, mode: 'declarations' };
  }

  if (selection && selection.end > selection.start) {
    return { text: fileText.slice(0, selection.start) + block + fileText.slice(selection.end), replaced: [], added: [], mode: 'selection' };
  }
  return { text: fileText.slice(0, cursor) + block + fileText.slice(cursor), replaced: [], added: [], mode: 'cursor' };
}
