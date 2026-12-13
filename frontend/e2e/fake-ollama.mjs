// Stands in for Ollama in browser tests, so the assistant runs without a model download.
import { createServer } from 'node:http';

const port = Number(process.env.FAKE_OLLAMA_PORT || 11555);
const model = process.env.FAKE_OLLAMA_MODEL || 'qwen2.5:7b';

const call = (name, args = {}) => ({ role: 'assistant', content: '', tool_calls: [{ function: { name, arguments: args } }] });
const say = (content) => ({ role: 'assistant', content });

function reply(messages) {
  const last = messages[messages.length - 1];
  if (last.role === 'tool') {
    const result = JSON.parse(last.content);
    if (result.error) return say(result.error);
    if (result.proposed) return say('I have prepared that. Press Confirm to apply it.');
    return say(`I checked the site and found ${Array.isArray(result) ? result.length : 1} matching entries.`);
  }
  const assign = /assign alert (\d+) to (.+)/i.exec(last.content);
  if (assign) return call('propose_assign_alert', { alert_id: Number(assign[1]), assigned_to: assign[2].trim() });
  const resolve = /resolve alert (\d+)/i.exec(last.content);
  if (resolve) return call('propose_resolve_alert', { alert_id: Number(resolve[1]) });
  return call('get_alerts');
}

createServer((request, response) => {
  if (request.url === '/api/tags') {
    response.end(JSON.stringify({ models: [{ name: model }] }));
    return;
  }
  if (request.url !== '/api/chat') {
    response.statusCode = 404;
    response.end();
    return;
  }
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    response.setHeader('Content-Type', 'application/x-ndjson');
    response.write(`${JSON.stringify({ message: reply(JSON.parse(body).messages) })}\n`);
    response.end(`${JSON.stringify({ done: true })}\n`);
  });
}).listen(port, '127.0.0.1');
