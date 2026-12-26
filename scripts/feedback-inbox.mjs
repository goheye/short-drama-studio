// Runs under the feedback service account. No model text is passed to SQL.
export function inbox(db, action, ids = [], number) {
  db.exec('PRAGMA busy_timeout=3000')
  if (action === 'check')
    return Boolean(
      db
        .prepare(
          'SELECT 1 FROM intake WHERE github IS NULL AND uncertain=0 AND due<=? LIMIT 1',
        )
        .get(Date.now()),
    )
  if (['list', 'held', 'uncertain'].includes(action)) {
    const offset = number ?? 0
    if (!Number.isSafeInteger(offset) || offset < 0) throw Error('偏移量错误')
    const filter =
      action === 'uncertain'
        ? 'uncertain=1'
        : action === 'held'
          ? 'uncertain=0 AND due=9007199254740991'
          : 'uncertain=0 AND due<=' + Date.now()
    return db
      .prepare(
        `
      SELECT id, created, uncertain, json_extract(issue,'$.body') AS description,
             json_extract(issue,'$.labels') AS labels
      FROM intake WHERE github IS NULL AND ${filter} ORDER BY created,id LIMIT 20 OFFSET ?
    `,
      )
      .all(offset)
      .map(({ labels, ...row }) => ({ ...row, labels: JSON.parse(labels) }))
  }
  if (
    !ids.length ||
    ids.length > 20 ||
    new Set(ids).size !== ids.length ||
    ids.some(
      (id) =>
        typeof id !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id),
    )
  )
    throw Error('反馈编号错误')
  if (action === 'verify') {
    const query = db.prepare(
      'SELECT id,uncertain FROM intake WHERE id=? AND github IS NULL AND uncertain=1',
    )
    return ids.map((id) => query.get(id)).filter(Boolean)
  }
  const statements = {
    hold: 'UPDATE intake SET due=9007199254740991 WHERE github IS NULL AND uncertain=0 AND due<9007199254740991 AND id=?',
    resume:
      'UPDATE intake SET due=0 WHERE github IS NULL AND uncertain=0 AND due=9007199254740991 AND id=?',
    reserve:
      'UPDATE intake SET uncertain=1 WHERE github IS NULL AND uncertain=0 AND due<9007199254740991 AND id=?',
    release:
      'UPDATE intake SET uncertain=0 WHERE github IS NULL AND uncertain=1 AND id=?',
    skip: 'UPDATE intake SET github=0,issue=NULL WHERE github IS NULL AND uncertain=0 AND due<9007199254740991 AND id=?',
    done: 'UPDATE intake SET github=?,issue=NULL,uncertain=0 WHERE github IS NULL AND uncertain=1 AND id=?',
  }
  if (
    !Object.hasOwn(statements, action) ||
    (action === 'done' && (!Number.isSafeInteger(number) || number < 1))
  )
    throw Error('处理方式无效')
  db.exec('BEGIN IMMEDIATE')
  try {
    const update = db.prepare(statements[action])
    for (const id of ids) {
      if (
        update.run(...(action === 'done' ? [number, id] : [id])).changes !== 1
      )
        throw Error('反馈已处理或状态变化，请刷新')
    }
    db.exec('COMMIT')
    return ids.length
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}
