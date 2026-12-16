// Hand-written OpenAPI 3.1 description of the public Vigilo API.
const err = { $ref: '#/components/schemas/Error' };
const json = (schema: object) => ({ content: { 'application/json': { schema } } });
const id = { name: 'id', in: 'path', required: true, schema: { type: 'integer' } };
const read = [{ apiKey: [] }, { session: [] }];

export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'Vigilo API',
    version: '1',
    description:
      'Everything the Vigilo UI does goes through this API. Send an API key as `Authorization: Bearer vgl_...`. ' +
      'Keys have `read` or `read`+`write` scope. Endpoints under /api/v1/public and /badge need no key and allow cross-site requests.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: {
      apiKey: { type: 'http', scheme: 'bearer' },
      session: { type: 'apiKey', in: 'cookie', name: 'vigilo_session' },
    },
    schemas: {
      Error: { type: 'object', properties: { error: { type: 'string' }, message: { type: 'string' }, details: { type: 'array', items: { type: 'string' } } } },
      MonitorInput: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          type: { enum: ['http', 'keyword', 'tcp', 'ping', 'dns', 'docker', 'push'] },
          config: {
            type: 'object',
            description:
              'http/keyword: {url, method?, expectedStatus? e.g. "200-299", keyword?, invertKeyword?, ignoreTls?, headers?, body?}. ' +
              'tcp: {host, port}. ping: {host}. dns: {hostname, recordType?, resolver?, expected?}. docker: {container}. push: {}.',
          },
          intervalS: { type: 'integer', minimum: 10, default: 60 },
          retries: { type: 'integer', minimum: 0, maximum: 10, default: 1 },
          timeoutS: { type: 'integer', minimum: 1, maximum: 120, default: 10 },
          group: { type: 'string' },
          tags: { type: 'array', items: { type: 'string' } },
          public: { type: 'boolean', default: true, description: 'Shown on the public status page and badges.' },
          active: { type: 'boolean', default: true },
        },
      },
      Monitor: {
        allOf: [
          { $ref: '#/components/schemas/MonitorInput' },
          {
            type: 'object',
            properties: {
              id: { type: 'integer' },
              status: { type: ['integer', 'null'], description: '0 down, 1 up, 2 pending, 3 maintenance' },
              pushUrl: { type: 'string' },
              uptime: { type: 'object', properties: { h24: { type: ['number', 'null'] }, d7: { type: ['number', 'null'] }, d30: { type: ['number', 'null'] }, d90: { type: ['number', 'null'] }, avgLatency24h: { type: ['number', 'null'] } } },
              cert: { type: ['object', 'null'], properties: { issuer: { type: 'string' }, subject: { type: 'string' }, validTo: { type: 'integer' } } },
            },
          },
        ],
      },
      Heartbeat: { type: 'object', properties: { ts: { type: 'integer' }, status: { type: 'integer' }, latencyMs: { type: ['integer', 'null'] }, message: { type: 'string' } } },
    },
  },
  paths: {
    '/api/v1/monitors': {
      get: { summary: 'List monitors with current status', security: read, responses: { 200: json({ type: 'object', properties: { monitors: { type: 'array', items: { $ref: '#/components/schemas/Monitor' } } } }) } },
      post: { summary: 'Create a monitor (write scope)', security: read, requestBody: json({ $ref: '#/components/schemas/MonitorInput' }), responses: { 201: json({ $ref: '#/components/schemas/Monitor' }), 400: json(err) } },
    },
    '/api/v1/monitors/{id}': {
      parameters: [id],
      get: { summary: 'Get one monitor', security: read, responses: { 200: json({ $ref: '#/components/schemas/Monitor' }), 404: json(err) } },
      patch: { summary: 'Update a monitor (write scope)', security: read, requestBody: json({ $ref: '#/components/schemas/MonitorInput' }), responses: { 200: json({ $ref: '#/components/schemas/Monitor' }) } },
      delete: { summary: 'Delete a monitor (write scope)', security: read, responses: { 204: { description: 'Deleted' } } },
    },
    '/api/v1/monitors/{id}/check': { parameters: [id], post: { summary: 'Run a check now (write scope)', security: read, responses: { 200: json({ $ref: '#/components/schemas/Heartbeat' }) } } },
    '/api/v1/monitors/{id}/heartbeats': { parameters: [id, { name: 'limit', in: 'query', schema: { type: 'integer', default: 200 } }], get: { summary: 'Recent checks, oldest first', security: read, responses: { 200: json({ type: 'object', properties: { heartbeats: { type: 'array', items: { $ref: '#/components/schemas/Heartbeat' } } } }) } } },
    '/api/v1/monitors/{id}/daily': { parameters: [id], get: { summary: 'Daily uptime % for the last 90 days', security: read, responses: { 200: { description: 'OK' } } } },
    '/api/v1/events': { get: { summary: 'Up/down changes, newest first', security: read, responses: { 200: { description: 'OK' } } } },
    '/api/v1/summary': { get: { summary: 'Counts of up, down and pending monitors', security: read, responses: { 200: { description: 'OK' } } } },
    '/api/v1/stream': { get: { summary: 'Live Server-Sent Events: `beat` for each check, `change` when a monitor goes up or down', security: read, responses: { 200: { description: 'text/event-stream' } } } },
    '/api/v1/docker/containers': { get: { summary: 'Containers on this host (needs the Docker socket)', security: read, responses: { 200: { description: 'OK' } } } },
    '/api/v1/push/{token}': { get: { summary: 'Heartbeat for push monitors. Query: status=up|down, msg, ping', parameters: [{ name: 'token', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: 'OK' } } } },
    '/api/v1/public/status': { get: { summary: 'Everything the public status page shows (no key, CORS enabled)', responses: { 200: { description: 'OK' } } } },
    '/api/v1/public/monitors/{id}': { parameters: [id], get: { summary: 'One public monitor (no key, CORS enabled)', responses: { 200: { description: 'OK' } } } },
    '/badge/{id}/status.svg': { parameters: [id], get: { summary: 'Status badge image', responses: { 200: { description: 'image/svg+xml' } } } },
    '/badge/{id}/uptime.svg': { parameters: [id, { name: 'window', in: 'query', schema: { enum: ['24h', '7d', '30d', '90d'] } }], get: { summary: 'Uptime badge image', responses: { 200: { description: 'image/svg+xml' } } } },
  },
};
