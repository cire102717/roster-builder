/** The connector (ADR-0013): whether the deployment serves it, as vercel-projects.json says it should, and
 * that the access gate covers it on a preview. */

import type { APIRequestContext } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { deployedClub, expect, isPreview, originOf, previewBypassHeaders, SECURITY_HEADERS, servesConnector, test } from './deployment.ts'

function readJson(path: string) {
  return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
}

/** Looks up `hitter` through the connector, as an assistant would. */
function lookUp(request: APIRequestContext, hitter: string) {
  return request.post('/mcp', {
    headers: { accept: 'application/json, text/event-stream' },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'look_up_hitter', arguments: { hitter, parts: ['projection'] } },
    },
  })
}

test('the connector answers on a site that serves it, and is not found on one that does not', async ({
  request,
  baseURL,
}) => {
  const club = deployedClub()
  const { mlbam_id, name } = readJson('../../data/snapshot.json').hitters[0]

  const response = await lookUp(request, String(mlbam_id))
  expect(
    response.status(),
    `vercel-projects.json has the connector ${servesConnector ? 'on' : 'off'}. Check SHOW_CONNECTOR on the club's Vercel project.`,
  ).toBe(servesConnector ? 200 : 404)
  const headers = response.headers()
  for (const [header, value] of Object.entries(SECURITY_HEADERS)) expect(headers[header], header).toBe(value)
  if (!servesConnector) return

  const data = (await response.text()).split('\n').find((line) => line.startsWith('data: {'))!
  const answer = JSON.parse(data.slice('data: '.length)).result.structuredContent
  expect(answer).toMatchObject({ club: club.name, hitter: { mlbam_id, name } })
  expect(new URL(answer.board_url).origin).toBe(originOf(baseURL))
})

test('the setup page and the links to it are on a site that serves the connector, and only there', async ({ page, baseURL }) => {
  await page.goto('/')
  const link = page.getByRole('contentinfo').getByRole('link', { name: 'Connect an AI assistant' })
  await expect(link).toHaveCount(servesConnector ? 1 : 0)
  await expect(page.getByRole('banner').getByRole('link', { name: 'Connect Claude' })).toHaveCount(servesConnector ? 1 : 0)

  const response = await page.goto('/connector')
  expect(response!.status()).toBe(servesConnector ? 200 : 404)
  if (servesConnector) await expect(page.getByText(`${originOf(baseURL)}/mcp`, { exact: true })).toBeVisible()
})

test('on a preview, the access gate covers the connector', async ({ playwright, baseURL }) => {
  test.skip(!isPreview, 'Only previews sit behind the access gate. Set DEPLOYMENT_ENVIRONMENT=Preview to run this.')
  const visitor = await playwright.request.newContext({
    baseURL: originOf(baseURL),
    extraHTTPHeaders: previewBypassHeaders(),
    maxRedirects: 0,
  })
  try {
    expect((await lookUp(visitor, 'anyone')).status()).toBe(401)
  } finally {
    await visitor.dispose()
  }
})
