import { McpError, classifyError } from './errors.js';

export function ok(
  text: string,
  structuredContent: Record<string, unknown>,
): {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
} {
  return {
    content: [{ type: 'text', text }],
    structuredContent,
  };
}

export interface StructuredError {
  code: string;
  message: string;
  category: string;
  retryable: boolean;
}

/**
 * Normalizes any thrown value into a structured MCP error response. The text
 * summary stays one line; the machine-readable error detail lives in
 * structuredContent.error so clients can branch on code/category/retryable.
 */
export function err(error: unknown): {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: { error: StructuredError };
  isError: true;
} {
  const mcperror = error instanceof McpError ? error : classifyError(error);
  const structured: StructuredError = {
    code: mcperror.code,
    message: mcperror.message,
    category: mcperror.category,
    retryable: mcperror.retryable,
  };
  return {
    content: [{ type: 'text', text: mcperror.message }],
    structuredContent: { error: structured },
    isError: true,
  };
}
