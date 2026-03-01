/**
 * One-time script: download 10 videos from https://www.youtube.com/@veritasium
 * and save JSON to public/veritasium-channel.json (for grader).
 *
 * Prereqs: server running (npm run server) and YOUTUBE_API_KEY in .env.
 * Run from repo root: node scripts/download-veritasium.js
 */

const fs = require('fs');
const path = require('path');

const API = 'http://localhost:3001';

async function main() {
  const res = await fetch(`${API}/api/youtube/channel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channelUrl: 'https://www.youtube.com/@veritasium',
      maxVideos: 10,
    }),
  });
  if (!res.ok) {
    console.error('Request failed:', res.status, await res.text());
    process.exit(1);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result = null;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.type === 'progress') {
          process.stdout.write(`\r${obj.done}/${obj.total} ${(obj.title || '').slice(0, 40)}`);
        } else if (obj.type === 'result') {
          result = obj.data;
        }
      } catch {}
    }
  }
  if (buffer.trim()) {
    try {
      const obj = JSON.parse(buffer);
      if (obj.type === 'result') result = obj.data;
    } catch {}
  }
  console.log('');
  if (!result || !Array.isArray(result)) {
    console.error('No result data received');
    process.exit(1);
  }
  const outPath = path.join(__dirname, '..', 'public', 'veritasium-channel.json');
  fs.writeFileSync(outPath, JSON.stringify(result, null, 2), 'utf8');
  console.log('Wrote', outPath, `(${result.length} videos)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
