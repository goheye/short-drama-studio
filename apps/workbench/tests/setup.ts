import { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { Projects } from '../server/modules/projects/store.ts'
import { Workflow } from '../server/app/workflow.ts'
import { readWord } from '../server/infrastructure/documents/word.ts'
import { command } from '../shared/contracts/validation.ts'
import { fixture, word } from './fixture.ts'
import type { Operation, Stage, Action } from '../shared/domain/model.ts'

export function setup(t: TestContext, n: number, fail = 0) {
  const root = mkdtempSync(join(tmpdir(), 'adapt-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = new Projects(root),
    data = word(n),
    { id } = db.create('合成', { data, episodes: readWord(data) })
  const { calls, connect } = fixture(fail)
  const flow = new Workflow(db, connect)
  const view = () => db.get(id)
  const act = (stage: Stage, type: Action['type'] | 'submit', more = {}) =>
    type === 'submit'
      ? approve(db, id, stage)
      : db.act(id, command.parse({ stage, type, serial: view().serial, ...more }))
  const run = async (type: Operation['type'], more = {}, allowFail = false) => {
    await flow.command(id, view().serial, { type, ...more })
    for (let i = 0; i < 1000 && flow.running.size; i++) await wait(10)
    if (!allowFail) assert.equal(view().production?.run, undefined, JSON.stringify(view().production?.run))
  }
  return { root, db, id, flow, view, act, run, calls, connect }
}

export const example = { intent: '核实', approach: '修订', effects: '因果一致', preserve: '保留主线' }
export function approve(db: Projects, id: string, stage: Stage) {
  const v = db.propose(id, stage, db.get(id).serial, example)
  return db.act(id, { stage, type: 'approveRevision', serial: v.serial, id: v[stage]!.proposal!.id })
}
