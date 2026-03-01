import { GoogleGenerativeAI } from '@google/generative-ai';
import { CSV_TOOL_DECLARATIONS } from './csvTools';
import { CHANNEL_TOOL_DECLARATIONS } from './channelTools';

const genAI = new GoogleGenerativeAI(process.env.REACT_APP_GEMINI_API_KEY || '');

const DEFAULT_MODEL = 'gemini-2.5-flash';
const FALLBACK_MODEL = 'gemini-2.5-flash';

function getModelName() {
  return process.env.REACT_APP_GEMINI_MODEL || 'gemini-2.5-flash';
}

function isModelNotFoundError(err) {
  const msg = err?.message ?? '';
  return msg.includes('404') || msg.includes('not found') || msg.includes('is not found');
}

const SEARCH_TOOL = { googleSearch: {} };
const CODE_EXEC_TOOL = { codeExecution: {} };

export const CODE_KEYWORDS = /\b(plot|chart|graph|analyz|statistic|regression|correlat|histogram|visualiz|calculat|compute|run code|write code|execute|pandas|numpy|matplotlib|csv|data)\b/i;

let cachedPrompt = null;

async function loadSystemPrompt() {
  if (cachedPrompt) return cachedPrompt;
  try {
    const res = await fetch('/prompt_chat.txt');
    cachedPrompt = res.ok ? (await res.text()).trim() : '';
  } catch {
    cachedPrompt = '';
  }
  return cachedPrompt;
}

// Yields:
//   { type: 'text', text }           — streaming text chunks
//   { type: 'fullResponse', parts }  — when code was executed; replaces streamed text
//   { type: 'grounding', data }      — Google Search metadata
//
// fullResponse parts: { type: 'text'|'code'|'result'|'image', ... }
//
// useCodeExecution: pass true to use codeExecution tool (CSV/analysis),
//                   false (default) to use googleSearch tool.
// Note: Gemini does not support both tools simultaneously.
// userContext: optional { first_name, last_name } so the model can address the user by name.
export const streamChat = async function* (
  history,
  newMessage,
  imageParts = [],
  useCodeExecution = false,
  userContext = {}
) {
  const systemInstruction = await loadSystemPrompt();
  const tools = useCodeExecution ? [CODE_EXEC_TOOL] : [SEARCH_TOOL];

  let modelName = getModelName();
  let model = genAI.getGenerativeModel({ model: modelName, tools });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const userLine =
    [userContext.first_name, userContext.last_name].filter(Boolean).join(' ').trim() ||
    (userContext.username ?? '');
  const systemBlock = systemInstruction
    ? `Follow these instructions in every response:\n\n${systemInstruction}${userLine ? `\n\nUser: ${userLine}` : ''}`
    : (userLine ? `User: ${userLine}` : '');

  const chatHistory =
    systemBlock && systemBlock.trim()
      ? [
          { role: 'user', parts: [{ text: systemBlock }] },
          { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
          ...baseHistory,
        ]
      : baseHistory;

  let chat = model.startChat({ history: chatHistory });

  const parts = [
    { text: newMessage },
    ...imageParts.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
    })),
  ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

  let result;
  try {
    result = await chat.sendMessageStream(parts);
  } catch (err) {
    if (isModelNotFoundError(err) && modelName !== FALLBACK_MODEL) {
      modelName = FALLBACK_MODEL;
      model = genAI.getGenerativeModel({ model: modelName, tools });
      chat = model.startChat({ history: chatHistory });
      result = await chat.sendMessageStream(parts);
    } else {
      throw err;
    }
  }

  // Stream text chunks for live display
  for await (const chunk of result.stream) {
    const chunkParts = chunk.candidates?.[0]?.content?.parts || [];
    for (const part of chunkParts) {
      if (part.text) yield { type: 'text', text: part.text };
    }
  }

  // After stream: inspect all response parts
  const response = await result.response;
  const allParts = response.candidates?.[0]?.content?.parts || [];

  const hasCodeExecution = allParts.some(
    (p) =>
      p.executableCode ||
      p.codeExecutionResult ||
      (p.inlineData && p.inlineData.mimeType?.startsWith('image/'))
  );

  if (hasCodeExecution) {
    // Build ordered structured parts to replace the streamed text
    const structuredParts = allParts
      .map((p) => {
        if (p.text) return { type: 'text', text: p.text };
        if (p.executableCode)
          return {
            type: 'code',
            language: p.executableCode.language || 'PYTHON',
            code: p.executableCode.code,
          };
        if (p.codeExecutionResult)
          return {
            type: 'result',
            outcome: p.codeExecutionResult.outcome,
            output: p.codeExecutionResult.output,
          };
        if (p.inlineData)
          return { type: 'image', mimeType: p.inlineData.mimeType, data: p.inlineData.data };
        return null;
      })
      .filter(Boolean);

    yield { type: 'fullResponse', parts: structuredParts };
  }

  // Grounding metadata (search sources)
  const grounding = response.candidates?.[0]?.groundingMetadata;
  if (grounding) {
    console.log('[Search grounding]', grounding);
    yield { type: 'grounding', data: grounding };
  }
};

// ── Function-calling chat for CSV tools ───────────────────────────────────────
// Gemini picks a tool + args → executeFn runs it client-side (free) → Gemini
// receives the result and returns a natural-language answer.
//
// executeFn(toolName, args) → plain JS object with the result
// Returns the final text response from the model.

// userContext: optional { first_name, last_name } so the model can address the user by name.
export const chatWithCsvTools = async (
  history,
  newMessage,
  csvHeaders,
  executeFn,
  userContext = {}
) => {
  const systemInstruction = await loadSystemPrompt();

  let modelName = getModelName();
  let model = genAI.getGenerativeModel({
    model: modelName,
    tools: [{ functionDeclarations: CSV_TOOL_DECLARATIONS }],
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const userLine =
    [userContext.first_name, userContext.last_name].filter(Boolean).join(' ').trim() ||
    (userContext.username ?? '');
  const systemBlock = systemInstruction
    ? `Follow these instructions in every response:\n\n${systemInstruction}${userLine ? `\n\nUser: ${userLine}` : ''}`
    : (userLine ? `User: ${userLine}` : '');

  const chatHistory =
    systemBlock && systemBlock.trim()
      ? [
          { role: 'user', parts: [{ text: systemBlock }] },
          { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
          ...baseHistory,
        ]
      : baseHistory;

  let chat = model.startChat({ history: chatHistory });

  // Include column names so the model can match user intent to exact column names
  const msgWithContext = csvHeaders?.length
    ? `[CSV columns: ${csvHeaders.join(', ')}]\n\n${newMessage}`
    : newMessage;

  let response;
  try {
    response = (await chat.sendMessage(msgWithContext)).response;
  } catch (err) {
    if (isModelNotFoundError(err) && modelName !== FALLBACK_MODEL) {
      modelName = FALLBACK_MODEL;
      model = genAI.getGenerativeModel({
        model: modelName,
        tools: [{ functionDeclarations: CSV_TOOL_DECLARATIONS }],
      });
      chat = model.startChat({ history: chatHistory });
      response = (await chat.sendMessage(msgWithContext)).response;
    } else {
      throw err;
    }
  }

  // Accumulate chart payloads and a log of every tool call made
  const charts = [];
  const toolCalls = [];

  // Function-calling loop (Gemini may chain multiple tool calls)
  for (let round = 0; round < 5; round++) {
    const parts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = parts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[CSV Tool]', name, args);
    const toolResult = executeFn(name, args);
    console.log('[CSV Tool result]', toolResult);

    // Log the call for persistence
    toolCalls.push({ name, args, result: toolResult });

    // Capture chart payloads so the UI can render them
    if (toolResult?._chartType) {
      charts.push(toolResult);
    }

    response = (
      await chat.sendMessage([
        { functionResponse: { name, response: { result: toolResult } } },
      ])
    ).response;
  }

  return { text: response.text(), charts, toolCalls };
};

// ── Function-calling chat for channel JSON tools ──────────────────────────────
// Same pattern as CSV tools; executeFn may return a Promise (e.g. for generateImage).
// imageParts: optional array of { mimeType, data } for user-attached images (anchor for generateImage).
export const chatWithChannelTools = async (
  history,
  newMessage,
  executeFn,
  userContext = {},
  imageParts = []
) => {
  const systemInstruction = await loadSystemPrompt();

  let modelName = getModelName();
  let model = genAI.getGenerativeModel({
    model: modelName,
    tools: [{ functionDeclarations: CHANNEL_TOOL_DECLARATIONS }],
  });

  const baseHistory = history.map((m) => ({
    role: m.role === 'user' ? 'user' : 'model',
    parts: [{ text: m.content || '' }],
  }));

  const userLine =
    [userContext.first_name, userContext.last_name].filter(Boolean).join(' ').trim() ||
    (userContext.username ?? '');
  const systemBlock = systemInstruction
    ? `Follow these instructions in every response:\n\n${systemInstruction}${userLine ? `\n\nUser: ${userLine}` : ''}`
    : (userLine ? `User: ${userLine}` : '');

  const chatHistory =
    systemBlock && systemBlock.trim()
      ? [
          { role: 'user', parts: [{ text: systemBlock }] },
          { role: 'model', parts: [{ text: "Got it! I'll follow those instructions." }] },
          ...baseHistory,
        ]
      : baseHistory;

  let chat = model.startChat({ history: chatHistory });

  const messageParts = [
    { text: newMessage },
    ...imageParts.map((img) => ({
      inlineData: { mimeType: img.mimeType || 'image/png', data: img.data },
    })),
  ].filter((p) => p.text !== undefined || p.inlineData !== undefined);

  let response;
  try {
    response = (await chat.sendMessage(messageParts)).response;
  } catch (err) {
    if (isModelNotFoundError(err) && modelName !== FALLBACK_MODEL) {
      modelName = FALLBACK_MODEL;
      model = genAI.getGenerativeModel({
        model: modelName,
        tools: [{ functionDeclarations: CHANNEL_TOOL_DECLARATIONS }],
      });
      chat = model.startChat({ history: chatHistory });
      response = (await chat.sendMessage(messageParts)).response;
    } else {
      throw err;
    }
  }

  const charts = [];
  const toolCalls = [];

  for (let round = 0; round < 5; round++) {
    const parts = response.candidates?.[0]?.content?.parts || [];
    const funcCall = parts.find((p) => p.functionCall);
    if (!funcCall) break;

    const { name, args } = funcCall.functionCall;
    console.log('[Channel Tool]', name, args);
    const toolResult = await Promise.resolve(executeFn(name, args));
    console.log('[Channel Tool result]', toolResult);

    toolCalls.push({ name, args, result: toolResult });
    if (toolResult?._chartType) {
      charts.push(toolResult);
    }

    response = (
      await chat.sendMessage([
        { functionResponse: { name, response: { result: toolResult } } },
      ])
    ).response;
  }

  return { text: response.text(), charts, toolCalls };
};
