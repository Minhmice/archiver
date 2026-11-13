import type {
  ChatModelId,
  ImageModelId,
  ProviderErrorInfo,
  ProviderErrorKind,
} from '@archiver/contracts';
import {
  inspectImage,
  imageDataUri,
  ImageValidationError,
  AssetAuthorizationError,
  type ImageInput,
  type InspectedImage,
} from './image-input.js';

export const CHAT_MODEL: ChatModelId = 'ag/gemini-3.8-flash-high';
export const IMAGE_MODEL: ImageModelId = 'ag/gemini-3.1-flash-image';
export const DEFAULT_NINEROUTER_URL = 'https://9router.minhmice.com/v1';

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly httpStatus?: number;
  readonly retryable: boolean;
  readonly unknownOutcome: boolean;
  readonly requestId?: string | null;

  constructor(info: ProviderErrorInfo & { unknownOutcome?: boolean; requestId?: string | null }) {
    super(info.message);
    this.name = 'ProviderError';
    this.kind = info.kind;
    this.httpStatus = info.httpStatus;
    this.retryable = info.retryable;
    this.unknownOutcome = info.unknownOutcome ?? false;
    this.requestId = info.requestId;
  }

  toErrorInfo(): ProviderErrorInfo {
    return {
      kind: this.kind,
      message: this.message,
      ...(this.httpStatus !== undefined ? { httpStatus: this.httpStatus } : {}),
      retryable: this.retryable,
    };
  }
}

export interface ClassifyContext {
  hadReferences?: boolean;
  requestedKind?: 'chat' | 'image';
  requestId?: string | null;
}

export function classifyProviderError(error: unknown, context: ClassifyContext = {}): ProviderError {
  if (error instanceof ProviderError) return error;

  if (error instanceof AssetAuthorizationError) {
    return new ProviderError({
      kind: 'permission',
      message: error.message,
      retryable: false,
      unknownOutcome: false,
    });
  }

  if (error instanceof ImageValidationError) {
    return new ProviderError({
      kind: 'invalid_image',
      message: error.message,
      retryable: false,
      unknownOutcome: false,
    });
  }

  if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
    return new ProviderError({
      kind: 'timeout',
      message: 'Request to 9Router timed out or was aborted.',
      retryable: false,
      unknownOutcome: true,
      requestId: context.requestId,
    });
  }

  const rawMessage = error instanceof Error ? error.message : String(error);
  return new ProviderError({
    kind: 'provider_5xx',
    message: rawMessage || 'Unexpected provider error.',
    retryable: true,
    unknownOutcome: true,
    requestId: context.requestId,
  });
}

export interface ChatMessagePartText {
  type: 'text';
  text: string;
}

export interface ChatMessagePartImage {
  type: 'image_url';
  image_url: { url: string };
}

export type ChatMessagePart = ChatMessagePartText | ChatMessagePartImage;

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | ChatMessagePart[];
  name?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
}

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  tool_choice?: 'auto' | 'required' | 'none' | { type: 'function'; function: { name: string } };
  temperature?: number;
  max_tokens?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  requestedModel: ChatModelId;
  returnedModel: string;
  content: string | null;
  toolCalls: ToolCall[];
  finishReason: string | null;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
  requestId: string | null;
}

export interface ImageGenerationRequest {
  prompt: string;
  n?: number;
  size?: string;
  response_format?: 'b64_json' | 'url' | 'binary';
  references?: Array<string | ImageInput>;
  signal?: AbortSignal;
}

export interface GeneratedImage extends InspectedImage {
  requestedModel: ImageModelId;
  returnedModel: string;
  requestId: string | null;
  source: 'b64_json' | 'url' | 'binary';
}

export interface NineRouterOptions {
  apiKey?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  chatTimeoutMs?: number;
  imageTimeoutMs?: number;
}

function redact(message: string, secret?: string) {
  if (!secret) return message;
  return message.split(secret).join('***');
}

export class NineRouterClient {
  readonly requestedChatModel: ChatModelId = CHAT_MODEL;
  readonly requestedImageModel: ImageModelId = IMAGE_MODEL;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;
  private readonly chatTimeoutMs: number;
  private readonly imageTimeoutMs: number;

  constructor(options: NineRouterOptions = {}) {
    const envSource = options.env ?? process.env;
    const key = options.apiKey ?? envSource.NINEROUTER_KEY?.trim();
    if (!key) {
      throw new ProviderError({
        kind: 'config',
        message: 'NINEROUTER_KEY environment variable is missing.',
        retryable: false,
      });
    }
    this.apiKey = key;

    const rawUrl = options.baseUrl ?? envSource.NINEROUTER_URL?.trim() ?? DEFAULT_NINEROUTER_URL;
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('Protocol must be http(s)');
      }
      this.baseUrl = rawUrl.replace(/\/+$/, '');
    } catch {
      throw new ProviderError({
        kind: 'config',
        message: `Invalid NINEROUTER_URL: ${rawUrl}`,
        retryable: false,
      });
    }

    this.fetchImpl = options.fetch ?? globalThis.fetch;
    this.chatTimeoutMs = options.chatTimeoutMs ?? 60_000;
    this.imageTimeoutMs = options.imageTimeoutMs ?? 180_000;
  }

  private async post(
    path: string,
    body: Record<string, unknown>,
    signal: AbortSignal | undefined,
    timeoutMs: number,
    context: ClassifyContext,
  ): Promise<{ response: Response; requestId: string | null }> {
    const combinedController = new AbortController();
    const timer = setTimeout(() => combinedController.abort(new Error('timeout')), timeoutMs);
    let onCallerAbort: (() => void) | undefined;
    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        throw signal.reason ?? new Error('aborted');
      }
      onCallerAbort = () => combinedController.abort(signal.reason);
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json, image/*, */*',
        },
        body: JSON.stringify(body),
        signal: combinedController.signal,
      });
    } catch (error) {
      clearTimeout(timer);
      if (signal && onCallerAbort) signal.removeEventListener('abort', onCallerAbort);
      const classified = classifyProviderError(error, context);
      throw new ProviderError({
        kind: classified.kind,
        message: redact(classified.message, this.apiKey),
        retryable: classified.retryable,
        unknownOutcome: classified.unknownOutcome,
        requestId: classified.requestId,
      });
    } finally {
      clearTimeout(timer);
      if (signal && onCallerAbort) signal.removeEventListener('abort', onCallerAbort);
    }

    const requestId = response.headers.get('x-request-id') ?? null;
    context.requestId = requestId;

    if (!response.ok) {
      const status = response.status;
      let errorDetail = '';
      try {
        const text = await response.text();
        try {
          const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
          errorDetail = (typeof parsed.error === 'object' ? parsed.error?.message : parsed.error) ?? parsed.message ?? text;
        } catch {
          errorDetail = text;
        }
      } catch {
        errorDetail = response.statusText;
      }
      errorDetail = redact(errorDetail.slice(0, 500), this.apiKey);

      if (status === 401 || status === 403) {
        throw new ProviderError({
          kind: 'auth',
          message: `9Router authentication failure (${status}): ${errorDetail || 'check API key'}.`,
          httpStatus: status,
          retryable: false,
          requestId,
        });
      }
      if (status === 404) {
        throw new ProviderError({
          kind: 'invalid_model',
          message: `Model or endpoint not found (${status}): ${errorDetail}.`,
          httpStatus: status,
          retryable: false,
          requestId,
        });
      }
      if (status === 429) {
        throw new ProviderError({
          kind: 'rate_limited',
          message: `9Router rate limit exceeded: ${errorDetail || 'try again later'}.`,
          httpStatus: status,
          retryable: true,
          requestId,
        });
      }
      if (status === 400 || status === 422) {
        if (context.hadReferences) {
          throw new ProviderError({
            kind: 'unsupported_reference',
            message: `Provider rejected reference image (${status}): ${errorDetail}.`,
            httpStatus: status,
            retryable: false,
            requestId,
          });
        }
        const lower = errorDetail.toLowerCase();
        const kind: ProviderErrorKind = lower.includes('model')
          ? 'invalid_model'
          : context.requestedKind === 'image'
            ? 'invalid_image'
            : 'malformed_tool_args';
        throw new ProviderError({
          kind,
          message: `Provider rejected request (${status}): ${errorDetail}.`,
          httpStatus: status,
          retryable: false,
          requestId,
        });
      }
      if (status >= 500) {
        throw new ProviderError({
          kind: 'provider_5xx',
          message: `9Router server error (${status}): ${errorDetail}.`,
          httpStatus: status,
          retryable: true,
          requestId,
        });
      }
      throw new ProviderError({
        kind: 'provider_5xx',
        message: `9Router unexpected status (${status}): ${errorDetail}.`,
        httpStatus: status,
        retryable: false,
        requestId,
      });
    }

    return { response, requestId };
  }

  async chat(request: ChatRequest): Promise<ChatResult> {
    if (!Array.isArray(request.messages) || !request.messages.length) {
      throw new ProviderError({
        kind: 'malformed_tool_args',
        message: 'Chat request requires at least one message.',
        retryable: false,
      });
    }

    const payload: Record<string, unknown> = {
      model: this.requestedChatModel,
      messages: request.messages,
    };
    if (request.tools?.length) payload.tools = request.tools;
    if (request.tool_choice) payload.tool_choice = request.tool_choice;
    if (typeof request.temperature === 'number') payload.temperature = request.temperature;
    if (typeof request.max_tokens === 'number') payload.max_tokens = request.max_tokens;

    const context: ClassifyContext = { requestedKind: 'chat' };
    const { response, requestId } = await this.post('/chat/completions', payload, request.signal, this.chatTimeoutMs, context);
    let parsed: {
      id?: string;
      model?: string;
      choices?: Array<{
        finish_reason?: string | null;
        message?: {
          content?: string | Array<{ text?: string } | string> | null;
          tool_calls?: Array<{
            id?: string;
            type?: string;
            function?: { name?: string; arguments?: string | Record<string, unknown> };
          }>;
        };
      }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    };
    try {
      const text = await response.text();
      parsed = JSON.parse(text);
    } catch {
      throw new ProviderError({
        kind: 'provider_5xx',
        message: '9Router chat completion returned malformed JSON.',
        retryable: false,
        requestId,
      });
    }

    const choice = parsed?.choices?.[0];
    if (!choice || !choice.message) {
      throw new ProviderError({
        kind: 'provider_5xx',
        message: '9Router chat completion response is missing choices[0].message.',
        retryable: false,
        requestId,
      });
    }

    const message = choice.message;
    let content: string | null = null;
    if (typeof message.content === 'string') {
      content = message.content;
    } else if (Array.isArray(message.content)) {
      content = message.content
        .map((part) => (typeof part === 'string' ? part : part?.text ?? ''))
        .join('');
    }

    const toolCalls: ToolCall[] = [];
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        if (call && typeof call === 'object' && call.id && call.function?.name) {
          toolCalls.push({
            id: String(call.id),
            type: 'function',
            function: {
              name: String(call.function.name),
              arguments:
                typeof call.function.arguments === 'string'
                  ? call.function.arguments
                  : JSON.stringify(call.function.arguments ?? {}),
            },
          });
        }
      }
    }

    const usage = parsed?.usage
      ? {
          promptTokens: parsed.usage.prompt_tokens,
          completionTokens: parsed.usage.completion_tokens,
          totalTokens: parsed.usage.total_tokens,
        }
      : undefined;

    return {
      requestedModel: this.requestedChatModel,
      returnedModel: String(parsed.model ?? this.requestedChatModel),
      content,
      toolCalls,
      finishReason: choice.finish_reason ?? null,
      usage,
      requestId: parsed.id ?? requestId,
    };
  }

  async generateImage(request: ImageGenerationRequest): Promise<GeneratedImage[]> {
    if (!request.prompt?.trim()) {
      throw new ProviderError({
        kind: 'invalid_image',
        message: 'Image prompt cannot be empty.',
        retryable: false,
      });
    }

    const encodedReferences: string[] = [];
    if (request.references?.length) {
      for (const ref of request.references) {
        if (typeof ref === 'string') {
          encodedReferences.push(ref);
        } else if (ref && typeof ref === 'object' && ref.bytes) {
          encodedReferences.push(imageDataUri(ref));
        }
      }
    }

    const requestedFormat = request.response_format ?? 'b64_json';
    const payload: Record<string, unknown> = {
      model: this.requestedImageModel,
      prompt: request.prompt,
      response_format: requestedFormat,
      n: request.n ?? 1,
    };
    if (request.size) payload.size = request.size;
    if (encodedReferences.length === 1) {
      payload.image = encodedReferences[0];
    } else if (encodedReferences.length > 1) {
      payload.images = encodedReferences;
    }

    const context: ClassifyContext = {
      hadReferences: encodedReferences.length > 0,
      requestedKind: 'image',
    };

    const { response, requestId } = await this.post('/images/generations', payload, request.signal, this.imageTimeoutMs, context);

    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    if (contentType.startsWith('image/') || requestedFormat === 'binary') {
      const raw = new Uint8Array(await response.arrayBuffer());
      const inspected = await inspectImage(raw, contentType);
      return [
        {
          ...inspected,
          requestedModel: this.requestedImageModel,
          returnedModel: this.requestedImageModel,
          requestId,
          source: 'binary',
        },
      ];
    }
    let parsed: {
      id?: string;
      model?: string;
      data?: Array<{ b64_json?: string; url?: string }>;
    };
    try {
      const text = await response.text();
      parsed = JSON.parse(text);
    } catch {
      throw new ProviderError({
        kind: 'provider_5xx',
        message: '9Router image generation returned malformed JSON.',
        retryable: false,
        requestId,
      });
    }

    const returnedModel = String(parsed?.model ?? this.requestedImageModel);
    const dataItems = Array.isArray(parsed?.data) ? parsed.data : [];
    if (!dataItems.length) {
      throw new ProviderError({
        kind: 'provider_5xx',
        message: '9Router image generation response contains no image data.',
        retryable: false,
        requestId,
      });
    }
    const results: GeneratedImage[] = [];
    for (const item of dataItems) {
      if (item?.b64_json) {
        let b64 = String(item.b64_json);
        const comma = b64.indexOf(',');
        if (b64.startsWith('data:') && comma !== -1) b64 = b64.slice(comma + 1);
        const decoded = Buffer.from(b64, 'base64');
        const inspected = await inspectImage(decoded, 'image/png');
        results.push({
          ...inspected,
          requestedModel: this.requestedImageModel,
          returnedModel,
          requestId: parsed.id ?? requestId,
          source: 'b64_json',
        });
      } else if (item?.url) {
        const imageUrl = String(item.url);
        const fetched = await this.fetchImpl(imageUrl);
        if (!fetched.ok) {
          throw new ProviderError({
            kind: 'provider_5xx',
            message: `Failed to download generated image from returned URL (${fetched.status}).`,
            retryable: false,
            requestId,
          });
        }
        const imgContentType = fetched.headers.get('content-type');
        const raw = new Uint8Array(await fetched.arrayBuffer());
        const inspected = await inspectImage(raw, imgContentType);
        results.push({
          ...inspected,
          requestedModel: this.requestedImageModel,
          returnedModel,
          requestId: parsed.id ?? requestId,
          source: 'url',
        });
      } else {
        throw new ProviderError({
          kind: 'provider_5xx',
          message: 'Item in 9Router image generation data missing b64_json and url.',
          retryable: false,
          requestId,
        });
      }
    }

    return results;
  }
}
