export interface ExecutionResult {
  output: string;
  isError?: boolean;
}

const WORKER_TIMEOUT_MS = 3000;

/**
 * Strips basic TypeScript annotations for browser evaluation while preserving runtime semantics.
 */
export function stripBasicTypeScriptTypes(code: string): string {
  return code
    .replace(/:\s*(number|string|boolean|any|void|object|unknown|never|\w+\[\])(\s*[,)=;])/g, '$2')
    .replace(/^\s*type\s+\w+\s*=[\s\S]*?;/gm, '')
    .replace(/^\s*interface\s+\w+\s*\{[\s\S]*?\}/gm, '');
}

/**
 * Executes JavaScript/TypeScript inside an isolated Web Worker with a strict timeout.
 * Prevents access to window/document/localStorage and guards against infinite loops.
 */
export function executeJavaScriptInSandbox(code: string, language: string): Promise<ExecutionResult> {
  if (typeof Worker === 'undefined' || typeof Blob === 'undefined') {
    return Promise.resolve({
      output: 'Web Worker execution is unavailable in this environment.',
      isError: true,
    });
  }

  const preparedCode = language === 'typescript' ? stripBasicTypeScriptTypes(code) : code;

  const workerSource = `
    'use strict';
    const logs = [];
    const formatArg = (arg) => {
      if (typeof arg === 'string') return arg;
      if (arg instanceof Error) return arg.name + ': ' + arg.message;
      try {
        return typeof arg === 'object' && arg !== null ? JSON.stringify(arg, null, 2) : String(arg);
      } catch {
        return String(arg);
      }
    };
    const sandboxConsole = {
      log: (...args) => logs.push(args.map(formatArg).join(' ')),
      info: (...args) => logs.push('[INFO] ' + args.map(formatArg).join(' ')),
      warn: (...args) => logs.push('[WARN] ' + args.map(formatArg).join(' ')),
      error: (...args) => logs.push('[ERROR] ' + args.map(formatArg).join(' ')),
    };
    self.onmessage = (event) => {
      const start = performance.now();
      try {
        const fn = new Function('console', event.data);
        const result = fn(sandboxConsole);
        const elapsed = (performance.now() - start).toFixed(2);
        let out = logs.length > 0 ? logs.join('\\n') : '✓ Code executed successfully (No console logs printed).';
        if (result !== undefined) {
          out += '\\n\\n➜ Return Value: ' + formatArg(result);
        }
        out += '\\n\\n[Execution finished in ' + elapsed + 'ms]';
        self.postMessage({ ok: true, output: out });
      } catch (err) {
        self.postMessage({ ok: false, output: 'Runtime Error: ' + (err && err.message ? err.message : String(err)) });
      }
    };
  `;

  return new Promise((resolve) => {
    const blob = new Blob([workerSource], { type: 'application/javascript' });
    const blobUrl = URL.createObjectURL(blob);
    const worker = new Worker(blobUrl);
    let settled = false;

    const cleanup = () => {
      worker.terminate();
      URL.revokeObjectURL(blobUrl);
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({
        output: `Execution timed out after ${WORKER_TIMEOUT_MS / 1000}s (possible infinite loop).`,
        isError: true,
      });
    }, WORKER_TIMEOUT_MS);

    worker.onmessage = (event: MessageEvent<{ ok: boolean; output: string }>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        output: event.data.output,
        isError: !event.data.ok,
      });
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve({
        output: `Syntax / Execution Error: ${err.message || 'Unknown worker error'}`,
        isError: true,
      });
    };

    worker.postMessage(preparedCode);
  });
}
