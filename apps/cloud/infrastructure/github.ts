import { Octokit } from '@octokit/core'
import { createAppAuth } from '@octokit/auth-app'
import { readFileSync } from 'node:fs'
import type { Publisher } from '../modules/intake.ts'

const target = { owner: 'goheye', repo: 'script-adapt' }

export function githubPublisher(client: Octokit): Publisher {
  return {
    async check() {
      const { data } = await client.request('GET /repos/{owner}/{repo}', target)
      if (
        data.private !== true ||
        data.full_name !== target.owner + '/' + target.repo
      )
        throw Error('反馈仓库不可用')
    },
    async create({ title, body, labels }) {
      try {
        const { data } = await client.request(
          'POST /repos/{owner}/{repo}/issues',
          { ...target, title, body, labels },
        )
        return data.number
      } catch (e) {
        // GitHub explicitly rejected the request. Missing labels must not block intake.
        if ((e as { status?: number }).status !== 422) throw e
        return (
          await client.request('POST /repos/{owner}/{repo}/issues', {
            ...target,
            title,
            body,
          })
        ).data.number
      }
    },
    async find(id) {
      const { data } = await client.request(
        'GET /repos/{owner}/{repo}/issues',
        { ...target, state: 'all', per_page: 100 },
      )
      return data.find(
        (r) =>
          !r.pull_request &&
          r.body?.startsWith('<!-- feedback:' + id + ' -->\n'),
      )?.number
    },
  }
}

export function configuredPublisher() {
  const {
    FEEDBACK_APP_ID: appId,
    FEEDBACK_INSTALLATION_ID: installationId,
    CREDENTIALS_DIRECTORY: dir,
  } = process.env
  if (!appId || !installationId || !dir) return
  const privateKey = readFileSync(dir + '/github-app.pem', 'utf8')
  return githubPublisher(
    new Octokit({
      authStrategy: createAppAuth,
      auth: { appId, installationId, privateKey },
      request: {
        fetch: (url: string, options: RequestInit) =>
          fetch(url, {
            ...options,
            redirect: 'error',
            signal: AbortSignal.timeout(15000),
          }),
      },
      log: { debug() {}, info() {}, warn() {}, error() {} },
    }),
  )
}
