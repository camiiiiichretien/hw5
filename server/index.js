require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const cors = require('cors');
const { YoutubeTranscript } = require('youtube-transcript');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Image generation API — uses Gemini image-generation model when API key is set
const GEMINI_API_KEY = process.env.REACT_APP_GEMINI_API_KEY || process.env.GEMINI_API_KEY;
const IMAGE_MODEL = 'gemini-2.0-flash-exp-image-generation';

app.get('/api/image/health', (req, res) => res.json({ ok: true, route: 'image/generate' }));
app.post('/api/image/generate', async (req, res) => {
  console.log('[image] POST /api/image/generate received');
  try {
    const { prompt, imageData: anchorImageData } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({ error: 'prompt (string) required' });
    }

    const parts = [{ text: prompt }];
    if (anchorImageData && typeof anchorImageData === 'string') {
      parts.push({
        inlineData: {
          mimeType: 'image/jpeg',
          data: anchorImageData,
        },
      });
    }

    if (GEMINI_API_KEY) {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${IMAGE_MODEL}:generateContent`;
      const body = {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseModalities: ['Text', 'Image'],
        },
      };
      const genRes = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': GEMINI_API_KEY,
        },
        body: JSON.stringify(body),
      });
      const data = await genRes.json();
      if (!genRes.ok) {
        const errMsg = data?.error?.message || data?.error || JSON.stringify(data);
        console.error('[image] Gemini API error', genRes.status, errMsg);
        if (genRes.status === 404 || genRes.status === 400) {
          console.warn('[image] Falling back to placeholder (model may not be available for your API key)');
        } else {
          return res.status(genRes.status).json({ error: errMsg });
        }
      } else {
        const candidate = data?.candidates?.[0];
        const contentParts = candidate?.content?.parts || [];
        for (const part of contentParts) {
          if (part.inlineData?.data) {
            const mime = part.inlineData.mimeType || 'image/png';
            const imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
            return res.json({ imageDataUrl });
          }
        }
        console.warn('[image] No image in Gemini response, falling back to placeholder');
      }
    }

    // Placeholder when no key or no image in response
    const placeholderSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect fill="#1e293b" width="256" height="256"/><text x="128" y="120" text-anchor="middle" fill="#94a3b8" font-size="14" font-family="sans-serif">Generated image</text><text x="128" y="140" text-anchor="middle" fill="#64748b" font-size="11" font-family="sans-serif">${(prompt || '').slice(0, 30)}${(prompt || '').length > 30 ? '…' : ''}</text></svg>`;
    const base64 = Buffer.from(placeholderSvg).toString('base64');
    const imageDataUrl = `data:image/svg+xml;base64,${base64}`;
    res.json({ imageDataUrl });
  } catch (err) {
    console.error('[image]', err);
    res.status(500).json({ error: err.message });
  }
});

const URI = process.env.REACT_APP_MONGODB_URI || process.env.MONGODB_URI || process.env.REACT_APP_MONGO_URI;
const DB = 'chatapp';

let db;

async function connect() {
  if (!URI || typeof URI !== 'string' || !URI.startsWith('mongodb')) {
    throw new Error('Missing or invalid MongoDB URI. Add REACT_APP_MONGODB_URI (or MONGODB_URI) to .env — see .env.example.');
  }
  const client = await MongoClient.connect(URI);
  db = client.db(DB);
  console.log('MongoDB connected');
}

app.get('/', (req, res) => {
  res.send(`
    <html>
      <body style="font-family:sans-serif;padding:2rem;background:#00356b;color:white;min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0">
        <div style="text-align:center">
          <h1>Chat API Server</h1>
          <p>Backend is running. Use the React app at <a href="http://localhost:3000" style="color:#ffd700">localhost:3000</a></p>
          <p><a href="/api/status" style="color:#ffd700">Check DB status</a></p>
        </div>
      </body>
    </html>
  `);
});

app.get('/api/status', async (req, res) => {
  try {
    const usersCount = await db.collection('users').countDocuments();
    const sessionsCount = await db.collection('sessions').countDocuments();
    res.json({ usersCount, sessionsCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Users ────────────────────────────────────────────────────────────────────

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, email, first_name, last_name } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = String(username).trim().toLowerCase();
    const existing = await db.collection('users').findOne({ username: name });
    if (existing) return res.status(400).json({ error: 'Username already exists' });
    const hashed = await bcrypt.hash(password, 10);
    await db.collection('users').insertOne({
      username: name,
      password: hashed,
      email: email ? String(email).trim().toLowerCase() : null,
      first_name: first_name != null ? String(first_name).trim() : '',
      last_name: last_name != null ? String(last_name).trim() : '',
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = username.trim().toLowerCase();
    const user = await db.collection('users').findOne({ username: name });
    if (!user) return res.status(401).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid password' });
    res.json({
      ok: true,
      username: name,
      first_name: user.first_name || '',
      last_name: user.last_name || '',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Sessions ─────────────────────────────────────────────────────────────────

app.get('/api/sessions', async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ error: 'username required' });
    const sessions = await db
      .collection('sessions')
      .find({ username })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id.toString(),
        agent: s.agent || null,
        title: s.title || null,
        createdAt: s.createdAt,
        messageCount: (s.messages || []).length,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { username, agent } = req.body;
    if (!username) return res.status(400).json({ error: 'username required' });
    const { title } = req.body;
    const result = await db.collection('sessions').insertOne({
      username,
      agent: agent || null,
      title: title || null,
      createdAt: new Date().toISOString(),
      messages: [],
    });
    res.json({ id: result.insertedId.toString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await db.collection('sessions').deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id/title', async (req, res) => {
  try {
    const { title } = req.body;
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { title } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Messages ─────────────────────────────────────────────────────────────────

app.post('/api/messages', async (req, res) => {
  try {
    const { session_id, role, content, imageData, charts, toolCalls } = req.body;
    if (!session_id || !role || content === undefined)
      return res.status(400).json({ error: 'session_id, role, content required' });
    const msg = {
      role,
      content,
      timestamp: new Date().toISOString(),
      ...(imageData && {
        imageData: Array.isArray(imageData) ? imageData : [imageData],
      }),
      ...(charts?.length && { charts }),
      ...(toolCalls?.length && { toolCalls }),
    };
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(session_id) },
      { $push: { messages: msg } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages', async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });
    const doc = await db
      .collection('sessions')
      .findOne({ _id: new ObjectId(session_id) });
    const raw = doc?.messages || [];
    const msgs = raw.map((m, i) => {
      const arr = m.imageData
        ? Array.isArray(m.imageData)
          ? m.imageData
          : [m.imageData]
        : [];
      return {
        id: `${doc._id}-${i}`,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        images: arr.length
          ? arr.map((img) => ({ data: img.data, mimeType: img.mimeType }))
          : undefined,
        charts: m.charts?.length ? m.charts : undefined,
        toolCalls: m.toolCalls?.length ? m.toolCalls : undefined,
      };
    });
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── YouTube Channel Download ─────────────────────────────────────────────────

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY || process.env.REACT_APP_YOUTUBE_API_KEY;
const YT_BASE = 'https://www.googleapis.com/youtube/v3';

function parseDurationISO8601(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return null;
  const h = parseInt(match[1] || '0', 10);
  const m = parseInt(match[2] || '0', 10);
  const s = parseInt(match[3] || '0', 10);
  return h * 3600 + m * 60 + s;
}

function parseChannelInput(urlOrHandle) {
  const s = (urlOrHandle || '').trim();
  const channelIdMatch = s.match(/youtube\.com\/channel\/([a-zA-Z0-9_-]+)/);
  if (channelIdMatch) return { type: 'id', value: channelIdMatch[1] };
  const handleMatch = s.match(/youtube\.com\/@([a-zA-Z0-9_.-]+)/) || s.match(/^@?([a-zA-Z0-9_.-]+)$/);
  if (handleMatch) return { type: 'handle', value: handleMatch[1].replace(/^@/, '') };
  return null;
}

async function getChannelUploadsPlaylistId(ident) {
  const params = new URLSearchParams({
    part: 'id,contentDetails',
    key: YOUTUBE_API_KEY,
  });
  if (ident.type === 'id') params.set('id', ident.value);
  else params.set('forHandle', `@${ident.value}`);
  const res = await fetch(`${YT_BASE}/channels?${params}`);
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`YouTube API channels: ${res.status} ${err}`);
  }
  const data = await res.json();
  const channel = data.items?.[0];
  if (!channel) throw new Error('Channel not found');
  return channel.contentDetails?.relatedPlaylists?.uploads || null;
}

async function getVideoIdsFromPlaylist(uploadsPlaylistId, maxVideos) {
  const videoIds = [];
  let pageToken = '';
  while (videoIds.length < maxVideos) {
    const params = new URLSearchParams({
      part: 'snippet',
      playlistId: uploadsPlaylistId,
      maxResults: String(Math.min(50, maxVideos - videoIds.length)),
      key: YOUTUBE_API_KEY,
    });
    if (pageToken) params.set('pageToken', pageToken);
    const res = await fetch(`${YT_BASE}/playlistItems?${params}`);
    if (!res.ok) throw new Error(`YouTube API playlistItems: ${res.status}`);
    const data = await res.json();
    const items = data.items || [];
    for (const item of items) {
      const vid = item.snippet?.resourceId?.videoId;
      if (vid) videoIds.push(vid);
    }
    pageToken = data.nextPageToken || '';
    if (!pageToken || items.length === 0) break;
  }
  return videoIds.slice(0, maxVideos);
}

async function getVideoDetails(videoIds) {
  if (videoIds.length === 0) return [];
  const params = new URLSearchParams({
    part: 'snippet,contentDetails,statistics',
    id: videoIds.join(','),
    key: YOUTUBE_API_KEY,
  });
  const res = await fetch(`${YT_BASE}/videos?${params}`);
  if (!res.ok) throw new Error(`YouTube API videos: ${res.status}`);
  const data = await res.json();
  return data.items || [];
}

function writeNdjson(res, obj) {
  res.write(JSON.stringify(obj) + '\n');
}

app.post('/api/youtube/channel', async (req, res) => {
  try {
    if (!YOUTUBE_API_KEY) {
      return res.status(500).json({ error: 'YOUTUBE_API_KEY (or REACT_APP_YOUTUBE_API_KEY) not set in server .env' });
    }
    const { channelUrl, maxVideos: rawMax } = req.body;
    const maxVideos = Math.min(100, Math.max(1, parseInt(String(rawMax || 10), 10) || 10));

    const ident = parseChannelInput(channelUrl);
    if (!ident) {
      return res.status(400).json({ error: 'Invalid channel URL or handle (e.g. https://www.youtube.com/@veritasium or @veritasium)' });
    }

    res.setHeader('Content-Type', 'application/x-ndjson');
    res.setHeader('Cache-Control', 'no-cache');
    res.flushHeaders();

    const uploadsId = await getChannelUploadsPlaylistId(ident);
    if (!uploadsId) {
      writeNdjson(res, { type: 'error', error: 'Channel has no uploads playlist' });
      return res.end();
    }

    const videoIds = await getVideoIdsFromPlaylist(uploadsId, maxVideos);
    const total = videoIds.length;
    if (total === 0) {
      writeNdjson(res, { type: 'result', data: [] });
      return res.end();
    }

    const details = await getVideoDetails(videoIds);
    const byId = {};
    details.forEach((d) => { byId[d.id] = d; });

    const videos = [];
    for (let i = 0; i < videoIds.length; i++) {
      const videoId = videoIds[i];
      const d = byId[videoId];
      const snippet = d?.snippet || {};
      const stats = d?.statistics || {};
      const contentDetails = d?.contentDetails || {};
      const title = snippet.title || '';
      let transcript = null;
      try {
        const chunks = await YoutubeTranscript.fetchTranscript(videoId);
        transcript = Array.isArray(chunks) ? chunks.map((c) => c.text).join(' ') : null;
      } catch {
        transcript = null;
      }

      const video = {
        title: title,
        description: snippet.description || '',
        transcript: transcript,
        duration: parseDurationISO8601(contentDetails.duration),
        release_date: snippet.publishedAt || null,
        view_count: parseInt(stats.viewCount || '0', 10),
        like_count: parseInt(stats.likeCount || '0', 10),
        comment_count: parseInt(stats.commentCount || '0', 10),
        video_url: `https://www.youtube.com/watch?v=${videoId}`,
        thumbnail: snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url || null,
      };
      videos.push(video);
      writeNdjson(res, { type: 'progress', done: i + 1, total, title });
    }

    writeNdjson(res, { type: 'result', data: videos });
    res.end();
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message });
    else {
      writeNdjson(res, { type: 'error', error: err.message });
      res.end();
    }
  }
});

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;

connect()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server on http://localhost:${PORT}`);
      console.log('Image API: GET /api/image/health  POST /api/image/generate');
    });
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
