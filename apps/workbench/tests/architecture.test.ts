import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspect, sources } from './architecture.ts'

test('工作台无新增跨界依赖、共享层外部实现依赖或运行时环', () => {
  const { boundary, errors } = inspect(sources())
  assert.deepEqual(errors, [])
  assert.deepEqual(boundary, [], '前后端通信请使用共享契约')
})

test('领域规则可由两端共享，类型反向引用单列，不产生运行时环', () => {
  const result = inspect(
    new Map([
      ['shared/domain/rule.ts', 'export const valid = true'],
      [
        'src/view.ts',
        "import type { Info } from '../server/api.ts'; export * from '../shared/domain/rule.ts'",
      ],
      ['server/api.ts', "export * from '../shared/domain/rule.ts'"],
    ]),
  )
  assert.deepEqual(result, { boundary: ['type src/view.ts -> server/api.ts'], errors: [] })
})

test('识别跨层重导出、延迟加载、类型查询和共享层误用', () => {
  const result = inspect(
    new Map([
      ['server/a.ts', "export * from '../src/x.ts'"],
      ['src/x.ts', "type T = import('../server/a.ts').T; void import('../server/a.ts')"],
      ['shared/domain/x.ts', "import 'node:sqlite'; import type { UI } from '../../src/x.ts'"],
    ]),
  )
  assert.deepEqual(result.boundary, [
    'runtime server/a.ts -> src/x.ts',
    'runtime src/x.ts -> server/a.ts',
    'type src/x.ts -> server/a.ts',
  ])
  assert.deepEqual(
    result.errors.sort(),
    [
      '运行时循环 server/a.ts -> src/x.ts -> server/a.ts',
      'runtime shared/domain/x.ts -> node:sqlite',
      'type shared/domain/x.ts -> src/x.ts',
    ].sort(),
  )
})

test('解析 JS 后缀和目录入口指向的 TS 文件，不把同名裸包当作本地共享代码', () => {
  const result = inspect(
    new Map([
      ['src/a.ts', "import './b.js'"],
      ['src/b.ts', "import './dir'"],
      ['src/dir/index.ts', "import '../a.ts'"],
      ['shared/x.ts', "import 'shared/external'"],
    ]),
  )
  assert.ok(result.errors.includes('运行时循环 src/a.ts -> src/b.ts -> src/dir/index.ts -> src/a.ts'))
  assert.ok(result.errors.includes('runtime shared/x.ts -> shared/external'))
})

test('业务模块不反向依赖组装层，外部驱动集中在适配器', () => {
  const files = sources()
  for (const file of files.keys()) {
    assert.match(
      file,
      /^(src\/(app|features|shared)\/|desktop\/|(?:cloud|server)\/(app|modules|infrastructure)\/|shared\/(domain|contracts)\/)/,
      file,
    )
  }
  const bad = new Map([
    ['server/app/core.ts', "import 'electron'"],
    ['src/features/x.ts', "import '../../desktop/main.ts'"],
    ['desktop/main.ts', "import 'electron'"],
    ['src/features/edit/page.ts', "import '../../app/main.ts'"],
    ['src/shared/form.ts', "import '../features/edit/page.ts'"],
    ['server/modules/review/rule.ts', "import 'node:sqlite'; import '../../app/workflow.ts'"],
    ['cloud/modules/users.ts', "import '../infrastructure/database.ts'"],
    ['cloud/infrastructure/database.ts', "import 'node:sqlite'"],
  ])
  assert.equal(inspect(bad).errors.length, 7)
})

test('更新契约只共享版本格式，不能导入整个反馈模块', () => {
  const path = '../../../../packages/feedback-contracts/'
  const result = inspect(new Map([
    ['shared/contracts/updates.ts', `import '${path}version.ts'; import '${path}index.ts'`],
  ]))
  assert.deepEqual(result.errors, ['runtime shared/contracts/updates.ts -> ../../packages/feedback-contracts/index.ts'])
})
