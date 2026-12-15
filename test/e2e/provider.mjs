/**
 * A provider that always fails, for the end-to-end check of the failed-turn row.
 *
 * It answers every request with the 400 the user reported, because the retry
 * button only exists on a turn that FAILS. Each request is appended to the log so
 * the check can prove that a retry really reached the provider.
 */
import { createServer } from 'node:http'
import { appendFileSync } from 'node:fs'

const port = Number(process.argv[2] ?? 3199)
const log = process.argv[3] ?? '/tmp/dsh-dev-tools-e2e/provider.log'

const failure = JSON.stringify({
  error: {
    type: 'invalid_request_error',
    code: 'server_error',
    message: 'Upstream request failed: [invalid_request_error] The `reasoning_content` in the thinking mode'
      + ' must be passed back to the API. (request_id: 3ad85883-f5e3-4d4b-b3ad-11d9fc1d0416)',
  },
})

/** One complete, non-streaming chat completion. */
function completion(text) {
  return JSON.stringify({
    id: 'chatcmpl-e2e',
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model: 'healthy-model',
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 8, completion_tokens: 6, total_tokens: 14 },
  })
}

createServer((request, response) => {
  let body = ''
  request.on('data', (chunk) => { body += chunk })
  request.on('end', () => {
    // The full body is recorded so a check can prove what the MODEL received —
    // the visible transcript cannot answer that (the log is append-only, and the
    // surface that the provider sees is a different view of it).
    const broken = request.url.includes('broken') || body.includes('broken-model')
    appendFileSync(log, JSON.stringify({
      at: new Date().toISOString(),
      url: request.url,
      broken,
      messageCount: (() => { try { return JSON.parse(body).messages?.length } catch (error) { return undefined } })(),
      body,
    }) + '\n')
    if (broken) {
      response.writeHead(400, { 'content-type': 'application/json' })
      response.end(failure)
      return
    }
    const answer = '好的，我来处理。'
    if (body.includes('"stream":true')) {
      // Server-sent events, the shape a streaming completion takes.
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
      const chunk = (delta, finish) => `data: ${JSON.stringify({
        id: 'chatcmpl-e2e',
        object: 'chat.completion.chunk',
        created: Math.floor(Date.now() / 1000),
        model: 'healthy-model',
        choices: [{ index: 0, delta, finish_reason: finish }],
      })}\n\n`
      response.write(chunk({ role: 'assistant', content: answer }, null))
      response.write(chunk({}, 'stop'))
      response.write('data: [DONE]\n\n')
      response.end()
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(completion(answer))
  })
}).listen(port, '127.0.0.1', () => console.log(`fake provider on ${port}`))
