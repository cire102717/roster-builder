import { createFileRoute } from '@tanstack/react-router'
import { deploymentBriefs, deploymentClub, deploymentConnector, deploymentPool } from '../club.ts'
import { connectorHandler } from '../connector/handler.ts'
import { committedSnapshot } from '../snapshot/committed.ts'

const connector = connectorHandler({
  on: deploymentConnector,
  snapshot: committedSnapshot,
  club: deploymentClub,
  pool: deploymentPool,
  briefs: deploymentBriefs,
})

/** The connector's address. It has no page: it answers an AI assistant's requests (ADR-0013). */
export const Route = createFileRoute('/mcp')({
  server: { handlers: { ANY: ({ request }) => connector(request) } },
})
