import { useState } from 'react';
import './YouTubeChannelDownload.css';

const API = process.env.REACT_APP_API_URL || '';

export default function YouTubeChannelDownload({ user, onLogout }) {
  const [channelUrl, setChannelUrl] = useState('https://www.youtube.com/@veritasium');
  const [maxVideos, setMaxVideos] = useState(10);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0, title: '' });
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const handleDownload = async () => {
    setError('');
    setResult(null);
    setProgress({ done: 0, total: 0, title: '' });
    setLoading(true);
    try {
      const res = await fetch(`${API}/api/youtube/channel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelUrl: channelUrl.trim(), maxVideos }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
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
              setProgress({ done: obj.done, total: obj.total, title: obj.title || '' });
            } else if (obj.type === 'result') {
              setResult(obj.data);
            } else if (obj.type === 'error') {
              setError(obj.error || 'Unknown error');
            }
          } catch {
            // skip malformed line
          }
        }
      }
      if (buffer.trim()) {
        try {
          const obj = JSON.parse(buffer);
          if (obj.type === 'result') setResult(obj.data);
          else if (obj.type === 'error') setError(obj.error || '');
        } catch {
          // ignore
        }
      }
    } catch (err) {
      setError(err.message || 'Download failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDownloadJson = () => {
    if (!result || !Array.isArray(result)) return;
    const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'channel-data.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="yt-download-layout">
      <header className="yt-download-header">
        <h1 className="yt-download-title">YouTube Channel Download</h1>
        <span className="yt-download-user">{user?.username}</span>
        <button type="button" onClick={onLogout} className="yt-download-logout">
          Log out
        </button>
      </header>
      <main className="yt-download-main">
        <div className="yt-download-card">
          <label className="yt-download-label">
            Channel URL or handle
            <input
              type="text"
              className="yt-download-input"
              placeholder="https://www.youtube.com/@veritasium or @veritasium"
              value={channelUrl}
              onChange={(e) => setChannelUrl(e.target.value)}
              disabled={loading}
            />
          </label>
          <label className="yt-download-label">
            Max videos (1–100)
            <input
              type="number"
              className="yt-download-input yt-download-number"
              min={1}
              max={100}
              value={maxVideos}
              onChange={(e) => setMaxVideos(Math.min(100, Math.max(1, parseInt(e.target.value, 10) || 10)))}
              disabled={loading}
            />
          </label>
          <button
            type="button"
            className="yt-download-btn"
            onClick={handleDownload}
            disabled={loading}
          >
            {loading ? 'Downloading…' : 'Download Channel Data'}
          </button>

          {loading && (progress.total > 0 || progress.done > 0) && (
            <div className="yt-download-progress-wrap">
              <div className="yt-download-progress-bar">
                <div
                  className="yt-download-progress-fill"
                  style={{ width: `${progress.total ? (100 * progress.done) / progress.total : 0}%` }}
                />
              </div>
              <span className="yt-download-progress-text">
                {progress.done} / {progress.total}
                {progress.title ? ` · ${progress.title}` : ''}
              </span>
            </div>
          )}

          {error && <p className="yt-download-error">{error}</p>}

          {result && Array.isArray(result) && (
            <div className="yt-download-result">
              <p className="yt-download-result-summary">
                Downloaded {result.length} video{result.length !== 1 ? 's' : ''}.
              </p>
              <button type="button" className="yt-download-json-btn" onClick={handleDownloadJson}>
                Download JSON
              </button>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
