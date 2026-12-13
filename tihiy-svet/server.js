import { loadEnvFile } from 'node:process';
import { createApp } from './app.js';

try { loadEnvFile(new URL('.env', import.meta.url)); }
catch (error) { if (error.code !== 'ENOENT') { console.error('Не удалось загрузить .env. Проверьте формат файла.'); process.exit(1); } }
const apiKey = process.env.OPENAI_API_KEY?.trim();
const model = process.env.OPENAI_MODEL?.trim() || 'gpt-6-luna';
let client;
if (apiKey) {
  try {
    const { default: OpenAI } = await import('openai');
    client = new OpenAI({ apiKey, maxRetries: 0, timeout: 30_000 });
  } catch {
    console.error('Пакет openai недоступен. Выполните npm install и перезапустите сервер.');
  }
}
const server = createApp({ client, model, configured: Boolean(apiKey && client) });
server.on('error', () => { console.error('Не удалось запустить сервер на 127.0.0.1:3030. Проверьте, свободен ли порт.'); process.exitCode = 1; });
server.listen(3030, '127.0.0.1', () => console.log('Лид-студия: http://127.0.0.1:3030'));
