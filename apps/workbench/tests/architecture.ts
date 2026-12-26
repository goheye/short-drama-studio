import ts from 'typescript'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'

type Files = Map<string, string>
const root = join(import.meta.dirname, '..')

export function sources(): Files {
  const files: Files = new Map()
  for (const dir of ['src', 'server', 'shared', 'desktop']) {
    const folder = join(root, dir)
    if (!existsSync(folder)) continue
    for (const rel of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
      if (/\.[cm]?tsx?$/.test(rel))
        files.set(dir + '/' + rel.replaceAll('\\', '/'), readFileSync(join(folder, rel), 'utf8'))
    }
  }
  function scanCloud(folder: string, prefix: string) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const file = join(folder, entry.name)
      if (entry.isDirectory()) {
        if (!['tests', 'node_modules', 'cloud-data', 'dist'].includes(entry.name))
          scanCloud(file, prefix + entry.name + '/')
      } else if (entry.isFile() && /\.[cm]?tsx?$/.test(entry.name))
        files.set(prefix + entry.name, readFileSync(file, 'utf8'))
    }
  }
  scanCloud(join(root, '../cloud'), 'cloud/')
  return files
}

// Node's type stripping keeps an inline "import { type T }" as an empty runtime import.
function imports(file: string, source: string, add: (path: string, type: boolean) => void) {
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const target = node.moduleSpecifier
      if (target && ts.isStringLiteral(target))
        add(target.text, ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : node.isTypeOnly)
    } else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    ) {
      add(node.argument.literal.text, true)
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
    ) {
      if (node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) add(node.arguments[0].text, false)
    }
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest))
}

export function inspect(files: Files) {
  const host: ts.ModuleResolutionHost = {
    fileExists: (path) => files.has(path.replace(/^\//, '')),
    readFile: (path) => files.get(path.replace(/^\//, '')),
  }
  const graph = new Map<string, Set<string>>()
  const boundary = new Set<string>()
  const errors: string[] = []
  for (const [file, source] of files) {
    const edges = new Set<string>()
    graph.set(file, edges)
    const layer = file.split('/')[0]
    imports(file, source, (specifier, type) => {
      const kind = type ? 'type' : 'runtime'
      const relative = specifier.startsWith('.')
      const resolved =
        relative &&
        ts.resolveModuleName(
          specifier,
          '/' + file,
          { moduleResolution: ts.ModuleResolutionKind.Bundler },
          host,
        ).resolvedModule
      const target = resolved
        ? resolved.resolvedFileName.slice(1)
        : relative
          ? posix.join(posix.dirname(file), specifier)
          : specifier
      const dest = target.split('/')[0]
      const edge = kind + ' ' + file + ' -> ' + target
      if (
        layer === 'shared' &&
        !(relative && dest === 'shared') &&
        specifier !== 'zod' &&
        !(
          file === 'shared/contracts/feedback.ts' &&
          specifier === '../../../../packages/feedback-contracts/index.ts'
        ) &&
        !(
          file === 'shared/contracts/updates.ts' &&
          specifier === '../../../../packages/feedback-contracts/version.ts'
        )
      )
        errors.push(edge)
      if ((layer === 'server' || layer === 'src') && (dest === 'desktop' || specifier === 'electron'))
        errors.push(edge)
      if (relative && ((layer === 'src' && dest === 'server') || (layer === 'server' && dest === 'src')))
        boundary.add(edge)
      if (file.startsWith('src/shared/') && target.startsWith('src/') && !target.startsWith('src/shared/'))
        errors.push(edge)
      if (file.startsWith('src/features/') && target.startsWith('src/app/')) errors.push(edge)
      if (/^(server|cloud)\/(modules|infrastructure)\//.test(file) && target.startsWith(layer + '/app/'))
        errors.push(edge)
      if (file.startsWith('cloud/modules/') && target.startsWith('cloud/infrastructure/')) errors.push(edge)
      if (
        /^(server|cloud)\/(app|modules)\//.test(file) &&
        /^(?:node:)?(?:sqlite|child_process|exceljs|@agentclientprotocol\/sdk)$/.test(specifier)
      )
        errors.push(edge)
      if (!type && files.has(target)) edges.add(target)
    })
  }
  const done = new Set<string>()
  const path: string[] = []
  function visit(file: string) {
    if (done.has(file)) return
    const start = path.indexOf(file)
    if (start >= 0) {
      errors.push('运行时循环 ' + [...path.slice(start), file].join(' -> '))
      return
    }
    path.push(file)
    graph.get(file)?.forEach(visit)
    path.pop()
    done.add(file)
  }
  graph.forEach((_, file) => visit(file))
  return { boundary: [...boundary].sort(), errors }
}
