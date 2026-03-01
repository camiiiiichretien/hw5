import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import './ChannelToolCharts.css';

export function StatsCard({ chart }) {
  if (chart._chartType !== 'compute_stats_json') return null;
  const { field_name, mean, median, std, min, max, count, error } = chart;
  if (error) return <div className="channel-tool-error">{error}</div>;
  return (
    <div className="channel-tool-stats">
      <div className="channel-tool-stats-title">Stats: {field_name}</div>
      <pre className="channel-tool-stats-json">
        {JSON.stringify({ mean, median, std, min, max, count }, null, 2)}
      </pre>
    </div>
  );
}

export function PlotMetricVsTime({ chart, onEnlarge }) {
  if (chart._chartType !== 'plot_metric_vs_time' || !chart.data?.length) return null;
  const data = chart.data.map((p) => ({
    ...p,
    xLabel: new Date(p.x).toLocaleDateString(),
  }));
  return (
    <div className="channel-tool-plot-wrap">
      <div className="channel-tool-plot-header">
        <span>{chart.yLabel} vs {chart.xLabel}</span>
        <div>
          <button type="button" className="channel-tool-btn" onClick={() => onEnlarge?.({ type: 'plot', chart })}>
            Enlarge
          </button>
          <a
            href={`data:application/json;base64,${btoa(unescape(encodeURIComponent(JSON.stringify(chart.data))))}`}
            download="plot-data.json"
            className="channel-tool-btn"
          >
            Download data
          </a>
        </div>
      </div>
      <ResponsiveContainer width="100%" height={240}>
        <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 24 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
          <XAxis dataKey="xLabel" tick={{ fill: '#94a3b8', fontSize: 11 }} />
          <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} />
          <Tooltip
            contentStyle={{ background: 'rgba(15,23,42,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8 }}
            labelStyle={{ color: '#e2e8f0' }}
            formatter={(value) => [Number(value).toLocaleString(), chart.yLabel]}
          />
          <Line type="monotone" dataKey="y" stroke="#3b82f6" strokeWidth={2} dot={{ r: 3 }} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PlayVideoCards({ chart }) {
  if (chart._chartType !== 'play_video' || !chart.videos?.length) return null;
  return (
    <div className="channel-tool-play-video">
      {chart.videos.map((v, i) => (
        <a
          key={i}
          href={v.video_url}
          target="_blank"
          rel="noreferrer"
          className="channel-tool-video-card"
        >
          {v.thumbnail && <img src={v.thumbnail} alt="" />}
          <span className="channel-tool-video-title">{v.title}</span>
        </a>
      ))}
    </div>
  );
}

export function GeneratedImage({ chart, onEnlarge }) {
  if (chart._chartType !== 'generateImage') return null;
  if (chart.error) return <div className="channel-tool-error">{chart.error}</div>;
  const src = chart.imageDataUrl;
  if (!src) return null;
  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = src;
    a.download = src.startsWith('data:image/svg') ? 'generated-image.svg' : 'generated-image.png';
    a.click();
  };
  return (
    <div className="channel-tool-image-wrap">
      <img
        src={src}
        alt={chart.prompt || 'Generated'}
        className="channel-tool-image"
        onClick={() => onEnlarge?.({ type: 'image', src, prompt: chart.prompt })}
      />
      <div className="channel-tool-image-actions">
        <button type="button" className="channel-tool-btn" onClick={() => onEnlarge?.({ type: 'image', src, prompt: chart.prompt })}>
          Enlarge
        </button>
        <button type="button" className="channel-tool-btn" onClick={handleDownload}>
          Download
        </button>
      </div>
    </div>
  );
}

export function EnlargeModal({ item, onClose }) {
  if (!item) return null;
  return (
    <div className="channel-tool-modal-overlay" onClick={onClose}>
      <div className="channel-tool-modal" onClick={(e) => e.stopPropagation()}>
        <button type="button" className="channel-tool-modal-close" onClick={onClose} aria-label="Close">×</button>
        {item.type === 'image' && (
          <img src={item.src} alt={item.prompt || 'Generated'} className="channel-tool-modal-img" />
        )}
        {item.type === 'plot' && item.chart?.data?.length > 0 && (
          <div className="channel-tool-modal-plot">
            <ResponsiveContainer width="100%" height={400}>
              <LineChart data={item.chart.data.map((p) => ({ ...p, xLabel: new Date(p.x).toLocaleDateString() }))} margin={{ top: 16, right: 24, left: 16, bottom: 32 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
                <XAxis dataKey="xLabel" tick={{ fill: '#94a3b8' }} />
                <YAxis tick={{ fill: '#94a3b8' }} />
                <Tooltip
                  contentStyle={{ background: 'rgba(15,23,42,0.95)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: 8 }}
                  formatter={(value) => [Number(value).toLocaleString(), item.chart.yLabel]}
                />
                <Line type="monotone" dataKey="y" stroke="#3b82f6" strokeWidth={2} dot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </div>
  );
}
