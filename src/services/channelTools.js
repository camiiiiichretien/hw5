// ── Channel JSON tool declarations (for Gemini function calling) ─────────────
// Operate on loaded YouTube channel JSON: videos array with title, description,
// transcript, duration, release_date, view_count, like_count, comment_count, video_url, thumbnail.

const NUMERIC_FIELDS = ['view_count', 'like_count', 'comment_count', 'duration'];
const TIME_FIELD = 'release_date';

export const CHANNEL_TOOL_DECLARATIONS = [
  {
    name: 'compute_stats_json',
    description:
      'Compute descriptive statistics (mean, median, std, min, max) for a numeric field across all videos in the loaded channel JSON. Use when the user asks for stats, average, distribution, or summary of a metric.',
    parameters: {
      type: 'OBJECT',
      properties: {
        field_name: {
          type: 'STRING',
          description:
            'Name of the numeric field. Must be one of: view_count, like_count, comment_count, duration.',
        },
      },
      required: ['field_name'],
    },
  },
  {
    name: 'plot_metric_vs_time',
    description:
      'Produce data to plot a metric (e.g. view_count, like_count) on the y-axis vs release date (time) on the x-axis. Use when the user asks for a chart, graph, or trend over time.',
    parameters: {
      type: 'OBJECT',
      properties: {
        field_name: {
          type: 'STRING',
          description:
            'Name of the metric to plot on y-axis. One of: view_count, like_count, comment_count, duration.',
        },
      },
      required: ['field_name'],
    },
  },
  {
    name: 'play_video',
    description:
      'Select one or more videos from the channel and return them so the user can open and watch. Use when the user asks to play a video, open a video, or "show me the video about X".',
    parameters: {
      type: 'OBJECT',
      properties: {
        title_match: {
          type: 'STRING',
          description:
            'Substring to match in video title (e.g. "Jet Engines"). Use when the user names a topic or title.',
        },
        ordinal: {
          type: 'NUMBER',
          description:
            '1-based index of the video in the list (e.g. 1 = first/most recent). Use when the user says "first video", "second video", etc.',
        },
        most_viewed: {
          type: 'BOOLEAN',
          description:
            'If true, return the video(s) with the highest view_count. Use when the user says "most viewed", "popular", "top video".',
        },
      },
      required: [],
    },
  },
  {
    name: 'generateImage',
    description:
      'Generate an image from a text prompt. Optionally use an anchor/reference image. Use when the user asks to create, generate, or draw an image.',
    parameters: {
      type: 'OBJECT',
      properties: {
        prompt: {
          type: 'STRING',
          description: 'Text description of the image to generate.',
        },
        anchor_image_data: {
          type: 'STRING',
          description:
            'Optional base64-encoded image data (e.g. from an attached image) to use as reference. Omit if not needed.',
        },
      },
      required: ['prompt'],
    },
  },
];

// ── Resolve field name (allow snake_case, spaces, or common synonyms) ───────
const FIELD_ALIASES = {
  view_count: ['view_count', 'viewcount', 'views', 'view count'],
  like_count: ['like_count', 'likecount', 'likes', 'like count'],
  comment_count: ['comment_count', 'commentcount', 'comments', 'comment count'],
  duration: ['duration', 'length', 'video length'],
};
function resolveNumericField(name) {
  const n = (name || '').toLowerCase().trim().replace(/\s+/g, '_');
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    if (aliases.some((a) => a === n || a.replace(/_/g, '') === n.replace(/_/g, ''))) return field;
  }
  return NUMERIC_FIELDS.includes(n) ? n : name;
}

// ── compute_stats_json: mean, median, std, min, max ─────────────────────────
function computeStats(videos, fieldName) {
  const key = resolveNumericField(fieldName);
  const values = videos.map((v) => Number(v[key])).filter((n) => !Number.isNaN(n));
  if (values.length === 0) {
    return { error: `No numeric values for field "${fieldName}"`, mean: null, median: null, std: null, min: null, max: null };
  }
  const sum = values.reduce((a, b) => a + b, 0);
  const mean = sum / values.length;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const variance = values.reduce((acc, x) => acc + (x - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(variance);
  const min = Math.min(...values);
  const max = Math.max(...values);
  return {
    _chartType: 'compute_stats_json',
    field_name: key,
    mean: Math.round(mean * 100) / 100,
    median: Math.round(median * 100) / 100,
    std: Math.round(std * 100) / 100,
    min,
    max,
    count: values.length,
  };
}

// ── plot_metric_vs_time: data for x=time, y=metric ───────────────────────────
function plotMetricVsTime(videos, fieldName) {
  const key = resolveNumericField(fieldName);
  const points = videos
    .map((v) => {
      const x = v[TIME_FIELD];
      const y = Number(v[key]);
      if (!x || Number.isNaN(y)) return null;
      return { x, y };
    })
    .filter(Boolean)
    .sort((a, b) => new Date(a.x) - new Date(b.x));
  return {
    _chartType: 'plot_metric_vs_time',
    field_name: key,
    xLabel: 'Release date',
    yLabel: key,
    data: points,
  };
}

// ── play_video: select by title_match, ordinal, or most_viewed ───────────────
function playVideo(videos, args) {
  const { title_match, ordinal, most_viewed } = args || {};
  let out = [];
  if (most_viewed && videos.length > 0) {
    const sorted = [...videos].sort((a, b) => (b.view_count || 0) - (a.view_count || 0));
    out = sorted.slice(0, 3).map((v) => ({ title: v.title, thumbnail: v.thumbnail, video_url: v.video_url }));
  } else if (ordinal != null && ordinal >= 1) {
    const idx = Math.min(ordinal - 1, videos.length - 1);
    const v = videos[idx];
    if (v) out = [{ title: v.title, thumbnail: v.thumbnail, video_url: v.video_url }];
  } else if (title_match && String(title_match).trim()) {
    const q = String(title_match).toLowerCase();
    out = videos
      .filter((v) => (v.title || '').toLowerCase().includes(q))
      .slice(0, 5)
      .map((v) => ({ title: v.title, thumbnail: v.thumbnail, video_url: v.video_url }));
  }
  return {
    _chartType: 'play_video',
    videos: out,
  };
}

/**
 * Execute a channel tool by name. For generateImage, pass fetchImageFn(prompt, anchorImageData)
 * which returns a Promise<{ imageDataUrl }> (e.g. from your backend).
 * attachedImages: optional array of { data, mimeType } from the user's current message (anchor image).
 */
export function executeChannelTool(name, args, videos, fetchImageFn, attachedImages = []) {
  if (!Array.isArray(videos)) videos = [];
  switch (name) {
    case 'compute_stats_json':
      return computeStats(videos, args?.field_name);
    case 'plot_metric_vs_time':
      return plotMetricVsTime(videos, args?.field_name);
    case 'play_video':
      return playVideo(videos, args);
    case 'generateImage': {
      const prompt = args?.prompt || '';
      let anchorData = args?.anchor_image_data;
      if (!anchorData && attachedImages?.length > 0) {
        anchorData = attachedImages[0].data;
      }
      return fetchImageFn
        ? fetchImageFn(prompt, anchorData).then((res) => ({
            _chartType: 'generateImage',
            imageDataUrl: res?.imageDataUrl ?? null,
            error: res?.error ?? null,
            prompt,
          }))
        : { _chartType: 'generateImage', error: 'Image generation not configured', prompt };
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}
