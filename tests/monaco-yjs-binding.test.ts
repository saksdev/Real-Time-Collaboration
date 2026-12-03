import test from 'node:test';
import assert from 'node:assert/strict';
import * as Y from 'yjs';
import { Awareness } from 'y-protocols/awareness';
import { MonacoYjsBinding } from '../src/lib/monaco-yjs-binding.ts';

function createMonacoHarness(initialText = '', initialEol: '\n' | '\r\n' = '\n') {
  let value = initialText;
  let eol: '\n' | '\r\n' = initialEol;
  const contentListeners = new Set<(e: unknown) => void>();
  const optionListeners = new Set<() => void>();
  const disposeListeners = new Set<() => void>();
  const cursorListeners = new Set<() => void>();

  let selection = {
    startLineNumber: 1,
    startColumn: 1,
    endLineNumber: 1,
    endColumn: 1,
    getStartPosition: () => ({ lineNumber: selection.startLineNumber, column: selection.startColumn }),
    getEndPosition: () => ({ lineNumber: selection.endLineNumber, column: selection.endColumn }),
    getDirection: () => 0,
  };

  const getOffsetAt = (pos: { lineNumber: number; column: number }) => {
    const lines = value.split('\n');
    let offset = 0;
    for (let i = 0; i < pos.lineNumber - 1 && i < lines.length; i++) {
      offset += lines[i].length + 1;
    }
    return Math.min(offset + (pos.column - 1), value.length);
  };

  const getPositionAt = (offset: number) => {
    const clamped = Math.max(0, Math.min(offset, value.length));
    const before = value.slice(0, clamped);
    const lines = before.split('\n');
    return {
      lineNumber: lines.length,
      column: lines[lines.length - 1].length + 1,
    };
  };

  const emitChange = (changes: Array<{ rangeOffset: number; rangeLength: number; text: string }>) => {
    for (const listener of contentListeners) {
      listener({ changes });
    }
  };

  const model = {
    isDisposed: () => false,
    getEOL: () => eol,
    setEOL: (seq: number) => {
      eol = seq === 0 ? '\n' : '\r\n';
      for (const l of optionListeners) l();
    },
    getValue: () => value,
    getValueLength: () => value.length,
    setValue: (next: string) => {
      const prevLen = value.length;
      value = next.replace(/\r\n?/g, '\n');
      emitChange([{ rangeOffset: 0, rangeLength: prevLen, text: value }]);
    },
    getOffsetAt,
    getPositionAt,
    applyEdits: (edits: Array<{ range: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }; text: string }>) => {
      const changes = [];
      // Apply edits in reverse offset order
      const mapped = edits
        .map((ed) => {
          const start = getOffsetAt({ lineNumber: ed.range.startLineNumber, column: ed.range.startColumn });
          const end = getOffsetAt({ lineNumber: ed.range.endLineNumber, column: ed.range.endColumn });
          return { start, end, text: ed.text.replace(/\r\n?/g, '\n') };
        })
        .sort((a, b) => b.start - a.start);

      for (const ed of mapped) {
        value = value.slice(0, ed.start) + ed.text + value.slice(ed.end);
        changes.push({ rangeOffset: ed.start, rangeLength: ed.end - ed.start, text: ed.text });
      }
      emitChange(changes);
    },
    onDidChangeContent: (cb: (e: unknown) => void) => {
      contentListeners.add(cb);
      return { dispose: () => contentListeners.delete(cb) };
    },
    onDidChangeOptions: (cb: () => void) => {
      optionListeners.add(cb);
      return { dispose: () => optionListeners.delete(cb) };
    },
    onWillDispose: (cb: () => void) => {
      disposeListeners.add(cb);
      return { dispose: () => disposeListeners.delete(cb) };
    },
  };

  const editor = {
    getModel: () => model,
    getSelection: () => selection,
    setSelection: (sel: typeof selection) => {
      selection = sel;
    },
    deltaDecorations: (_old: string[], next: unknown[]) => next.map((_, i) => `dec-${i}`),
    onDidChangeCursorSelection: (cb: () => void) => {
      cursorListeners.add(cb);
      return { dispose: () => cursorListeners.delete(cb) };
    },
  };

  const monaco = {
    editor: { EndOfLineSequence: { LF: 0, CRLF: 1 } },
    SelectionDirection: { LTR: 0, RTL: 1 },
    Range: class {
      startLineNumber: number;
      startColumn: number;
      endLineNumber: number;
      endColumn: number;
      constructor(sl: number, sc: number, el: number, ec: number) {
        this.startLineNumber = sl;
        this.startColumn = sc;
        this.endLineNumber = el;
        this.endColumn = ec;
      }
    },
    Selection: {
      createWithDirection: (sl: number, sc: number, el: number, ec: number, direction: number) => ({
        startLineNumber: sl,
        startColumn: sc,
        endLineNumber: el,
        endColumn: ec,
        getStartPosition: () => ({ lineNumber: sl, column: sc }),
        getEndPosition: () => ({ lineNumber: el, column: ec }),
        getDirection: () => direction,
      }),
    },
  };

  return {
    monaco,
    model,
    editor,
    listenerCounts: () => ({
      content: contentListeners.size,
      options: optionListeners.size,
      dispose: disposeListeners.size,
      cursor: cursorListeners.size,
    }),
    simulateLocalInsert: (offset: number, text: string) => {
      const pos = getPositionAt(offset);
      model.applyEdits([
        {
          range: {
            startLineNumber: pos.lineNumber,
            startColumn: pos.column,
            endLineNumber: pos.lineNumber,
            endColumn: pos.column,
          },
          text,
        },
      ]);
    },
    forceCorruptModel: (corrupted: string) => {
      value = corrupted;
    },
  };
}

function syncDocs(docA: Y.Doc, docB: Y.Doc) {
  Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));
  Y.applyUpdate(docA, Y.encodeStateAsUpdate(docB));
}

test('MonacoYjsBinding enforces LF, normalizes CRLF, and converges across peers', () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const awarenessA = new Awareness(docA);
  const awarenessB = new Awareness(docB);

  const harnessA = createMonacoHarness('', '\r\n');
  const harnessB = createMonacoHarness('', '\n');

  const bindingA = new MonacoYjsBinding(
    harnessA.monaco as never,
    docA.getText('monaco'),
    harnessA.model as never,
    new Set([harnessA.editor as never]),
    awarenessA
  );
  const bindingB = new MonacoYjsBinding(
    harnessB.monaco as never,
    docB.getText('monaco'),
    harnessB.model as never,
    new Set([harnessB.editor as never]),
    awarenessB
  );

  assert.equal(harnessA.model.getEOL(), '\n');

  // Insert Windows CRLF text + spaces on Peer A
  harnessA.simulateLocalInsert(0, 'const a = 1;\r\n  const b = 2;\r\n');
  syncDocs(docA, docB);

  assert.equal(docA.getText('monaco').toString(), 'const a = 1;\n  const b = 2;\n');
  assert.equal(harnessB.model.getValue(), 'const a = 1;\n  const b = 2;\n');

  // Simultaneous edit from Peer B on line 2
  harnessB.simulateLocalInsert(15, 'let ');
  syncDocs(docA, docB);

  assert.equal(harnessA.model.getValue(), harnessB.model.getValue());
  assert.equal(harnessA.model.getValue(), docB.getText('monaco').toString());

  bindingA.destroy();
  bindingB.destroy();
  awarenessA.destroy();
  awarenessB.destroy();
  docA.destroy();
  docB.destroy();

  assert.deepEqual(harnessA.listenerCounts(), { content: 0, options: 0, dispose: 0, cursor: 0 });
  assert.deepEqual(harnessB.listenerCounts(), { content: 0, options: 0, dispose: 0, cursor: 0 });
});

test('MonacoYjsBinding self-heals model drift and isolates per-user undo', () => {
  const docA = new Y.Doc();
  const docB = new Y.Doc();
  const harnessA = createMonacoHarness();
  const harnessB = createMonacoHarness();

  const bindingA = new MonacoYjsBinding(
    harnessA.monaco as never,
    docA.getText('monaco'),
    harnessA.model as never,
    new Set([harnessA.editor as never])
  );
  const bindingB = new MonacoYjsBinding(
    harnessB.monaco as never,
    docB.getText('monaco'),
    harnessB.model as never,
    new Set([harnessB.editor as never])
  );

  harnessA.simulateLocalInsert(0, 'hello ');
  syncDocs(docA, docB);
  harnessB.simulateLocalInsert(6, 'world\n');
  syncDocs(docA, docB);

  // Force artificial drift on Peer A, then sync another remote edit
  harnessA.forceCorruptModel('CORRUPTED_LOCAL_STATE');
  harnessB.simulateLocalInsert(12, '!');
  syncDocs(docA, docB);

  // Self-healing must restore exact Y.Text state on Peer A
  assert.equal(harnessA.model.getValue(), 'hello world\n!');
  assert.equal(harnessB.model.getValue(), 'hello world\n!');

  // Undo on Peer A reverts Peer A's edit without erasing Peer B's text
  bindingA.undo();
  syncDocs(docA, docB);
  assert.equal(harnessA.model.getValue(), 'world\n!');
  assert.equal(harnessB.model.getValue(), 'world\n!');

  bindingA.destroy();
  bindingB.destroy();
  docA.destroy();
  docB.destroy();
});
