import * as Y from 'yjs';
import type { Monaco } from '@monaco-editor/react';
import type { editor, IDisposable, SelectionDirection } from 'monaco-editor';
import type { Awareness } from 'y-protocols/awareness';

interface RelativeSelection {
  start: Y.RelativePosition;
  end: Y.RelativePosition;
  direction: SelectionDirection;
}

const normalizeLineEndings = (text: string): string => text.replace(/\r\n?/g, '\n');

function createRelativeSelection(
  codeEditor: editor.IStandaloneCodeEditor,
  monacoModel: editor.ITextModel,
  ytext: Y.Text
): RelativeSelection | null {
  const sel = codeEditor.getSelection();
  if (!sel) return null;
  const startOffset = monacoModel.getOffsetAt(sel.getStartPosition());
  const endOffset = monacoModel.getOffsetAt(sel.getEndPosition());
  return {
    start: Y.createRelativePositionFromTypeIndex(ytext, startOffset),
    end: Y.createRelativePositionFromTypeIndex(ytext, endOffset),
    direction: sel.getDirection(),
  };
}

function createMonacoSelectionFromRelativeSelection(
  monaco: Monaco,
  codeEditor: editor.IStandaloneCodeEditor,
  ytext: Y.Text,
  relSel: RelativeSelection,
  doc: Y.Doc
) {
  const start = Y.createAbsolutePositionFromRelativePosition(relSel.start, doc);
  const end = Y.createAbsolutePositionFromRelativePosition(relSel.end, doc);
  const model = codeEditor.getModel();
  if (!model || !start || !end || start.type !== ytext || end.type !== ytext) {
    return null;
  }
  const maxOffset = model.getValueLength();
  const startPos = model.getPositionAt(Math.min(start.index, maxOffset));
  const endPos = model.getPositionAt(Math.min(end.index, maxOffset));
  return monaco.Selection.createWithDirection(
    startPos.lineNumber,
    startPos.column,
    endPos.lineNumber,
    endPos.column,
    relSel.direction
  );
}

/**
 * Deterministic, LF-enforced, self-healing binding between a Y.Text CRDT and a Monaco ITextModel.
 * Eliminates CRLF/LF offset drift, properly disposes all listeners, and supports per-user Undo/Redo.
 */
export class MonacoYjsBinding {
  public readonly doc: Y.Doc;
  public readonly ytext: Y.Text;
  public readonly monacoModel: editor.ITextModel;
  public readonly editors: Set<editor.IStandaloneCodeEditor>;
  public readonly awareness: Awareness | null;
  public readonly undoManager: Y.UndoManager;

  private readonly monaco: Monaco;
  private _applyingRemote = false;
  private _applyingLocal = false;
  private _destroyed = false;
  private _savedSelections = new Map<editor.IStandaloneCodeEditor, RelativeSelection>();
  private _decorations = new Map<editor.IStandaloneCodeEditor, string[]>();
  private _disposables: IDisposable[] = [];
  private _lastBroadcastSelection: { start: number; end: number; isRtl: boolean } | null = null;

  constructor(
    monaco: Monaco,
    ytext: Y.Text,
    monacoModel: editor.ITextModel,
    editors: Set<editor.IStandaloneCodeEditor> = new Set(),
    awareness: Awareness | null = null
  ) {
    if (!ytext.doc) {
      throw new Error('Y.Text must be attached to a Y.Doc before binding to Monaco.');
    }

    this.monaco = monaco;
    this.doc = ytext.doc;
    this.ytext = ytext;
    this.monacoModel = monacoModel;
    this.editors = editors;
    this.awareness = awareness;
    this.undoManager = new Y.UndoManager(ytext, {
      trackedOrigins: new Set([this]),
      captureTimeout: 400,
    });

    // Lock EOL to LF (\n) so offsets match 1:1 across Windows, macOS, Linux, and mobile browsers
    this._enforceLF();

    // Initialize model content from Y.Text if different
    const initialText = normalizeLineEndings(ytext.toString());
    if (monacoModel.getValue() !== initialText) {
      this._applyingRemote = true;
      try {
        monacoModel.setValue(initialText);
      } finally {
        this._applyingRemote = false;
      }
    }

    this.doc.on('beforeAllTransactions', this._beforeTransaction);
    ytext.observe(this._ytextObserver);

    this._disposables.push(
      monacoModel.onDidChangeContent(this._onDidChangeContent),
      monacoModel.onDidChangeOptions(() => this._enforceLF()),
      monacoModel.onWillDispose(() => this.destroy())
    );

    if (awareness) {
      editors.forEach((codeEditor) => {
        this._disposables.push(
          codeEditor.onDidChangeCursorSelection(() => {
            if (this._destroyed || this._applyingRemote) return;
            this._broadcastCursorSelection(codeEditor);
          })
        );
      });
      awareness.on('change', this._onAwarenessChange);
      this._rerenderDecorations();
    }
  }

  private _enforceLF() {
    if (this._destroyed || this.monacoModel.isDisposed()) return;
    if (this.monacoModel.getEOL() !== '\n') {
      this._applyingRemote = true;
      try {
        this.monacoModel.setEOL(this.monaco.editor.EndOfLineSequence.LF);
      } finally {
        this._applyingRemote = false;
      }
    }
  }

  private _broadcastCursorSelection(codeEditor: editor.IStandaloneCodeEditor) {
    if (!this.awareness || codeEditor.getModel() !== this.monacoModel) return;
    const sel = codeEditor.getSelection();
    if (!sel) return;

    const startOffset = this.monacoModel.getOffsetAt(sel.getStartPosition());
    const endOffset = this.monacoModel.getOffsetAt(sel.getEndPosition());
    const isRtl = sel.getDirection() === this.monaco.SelectionDirection.RTL;

    const prev = this._lastBroadcastSelection;
    if (prev && prev.start === startOffset && prev.end === endOffset && prev.isRtl === isRtl) {
      return;
    }
    this._lastBroadcastSelection = { start: startOffset, end: endOffset, isRtl };

    this.awareness.setLocalStateField('selection', {
      anchor: Y.createRelativePositionFromTypeIndex(this.ytext, isRtl ? endOffset : startOffset),
      head: Y.createRelativePositionFromTypeIndex(this.ytext, isRtl ? startOffset : endOffset),
    });
  }

  private _beforeTransaction = () => {
    if (this._destroyed || this._applyingLocal) return;
    this._savedSelections = new Map();
    this.editors.forEach((codeEditor) => {
      if (codeEditor.getModel() === this.monacoModel) {
        const relSel = createRelativeSelection(codeEditor, this.monacoModel, this.ytext);
        if (relSel) {
          this._savedSelections.set(codeEditor, relSel);
        }
      }
    });
  };

  private _reconcileModel(expectedText: string) {
    if (this._destroyed || this.monacoModel.isDisposed()) return;
    const currentText = this.monacoModel.getValue();
    if (currentText === expectedText) return;

    // Minimal common-prefix / common-suffix diff patch to preserve scroll & render state
    let prefix = 0;
    const minLen = Math.min(currentText.length, expectedText.length);
    while (prefix < minLen && currentText.charCodeAt(prefix) === expectedText.charCodeAt(prefix)) {
      prefix++;
    }

    let currentSuffix = currentText.length;
    let expectedSuffix = expectedText.length;
    while (
      currentSuffix > prefix &&
      expectedSuffix > prefix &&
      currentText.charCodeAt(currentSuffix - 1) === expectedText.charCodeAt(expectedSuffix - 1)
    ) {
      currentSuffix--;
      expectedSuffix--;
    }

    const startPos = this.monacoModel.getPositionAt(prefix);
    const endPos = this.monacoModel.getPositionAt(currentSuffix);
    const range = new this.monaco.Range(
      startPos.lineNumber,
      startPos.column,
      endPos.lineNumber,
      endPos.column
    );
    const replacement = expectedText.slice(prefix, expectedSuffix);

    this.monacoModel.applyEdits([{ range, text: replacement }]);
  }

  private _ytextObserver = (event: Y.YTextEvent, transaction: Y.Transaction) => {
    if (this._destroyed || transaction.origin === this || this.monacoModel.isDisposed()) {
      return;
    }

    this._applyingRemote = true;
    try {
      this._enforceLF();

      let modelIndex = 0;
      const maxLenBefore = this.monacoModel.getValueLength();
      let deltaFailed = false;

      for (const op of event.delta) {
        if (op.retain !== undefined) {
          modelIndex += op.retain;
        } else if (op.insert !== undefined) {
          const insertText = normalizeLineEndings(String(op.insert));
          if (modelIndex > this.monacoModel.getValueLength()) {
            deltaFailed = true;
            break;
          }
          const pos = this.monacoModel.getPositionAt(modelIndex);
          const range = new this.monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column);
          this.monacoModel.applyEdits([{ range, text: insertText }]);
          modelIndex += insertText.length;
        } else if (op.delete !== undefined) {
          const currentLen = this.monacoModel.getValueLength();
          if (modelIndex > currentLen || modelIndex + op.delete > currentLen) {
            deltaFailed = true;
            break;
          }
          const startPos = this.monacoModel.getPositionAt(modelIndex);
          const endPos = this.monacoModel.getPositionAt(modelIndex + op.delete);
          const range = new this.monaco.Range(
            startPos.lineNumber,
            startPos.column,
            endPos.lineNumber,
            endPos.column
          );
          this.monacoModel.applyEdits([{ range, text: '' }]);
        } else if (maxLenBefore < 0) {
          deltaFailed = true;
        }
      }

      // Self-healing invariant: model text must ALWAYS equal normalized Y.Text
      const expectedText = normalizeLineEndings(this.ytext.toString());
      if (deltaFailed || this.monacoModel.getValue() !== expectedText) {
        this._reconcileModel(expectedText);
      }

      this._savedSelections.forEach((relSel, codeEditor) => {
        const restored = createMonacoSelectionFromRelativeSelection(
          this.monaco,
          codeEditor,
          this.ytext,
          relSel,
          this.doc
        );
        if (restored) {
          codeEditor.setSelection(restored);
        }
      });
    } finally {
      this._applyingRemote = false;
    }

    this._rerenderDecorations();
  };

  private _onDidChangeContent = (event: editor.IModelContentChangedEvent) => {
    if (this._destroyed || this._applyingRemote || this.monacoModel.isDisposed()) {
      return;
    }

    this._applyingLocal = true;
    try {
      // Avoid allocating/sorting array on single-change keystrokes (99% of edits)
      const changes =
        event.changes.length <= 1
          ? event.changes
          : [...event.changes].sort((a, b) => b.rangeOffset - a.rangeOffset);

      let hasCarriageReturn = false;
      this.doc.transact(() => {
        for (const change of changes) {
          if (change.rangeLength > 0) {
            this.ytext.delete(change.rangeOffset, change.rangeLength);
          }
          if (change.text.length > 0) {
            if (change.text.includes('\r')) {
              hasCarriageReturn = true;
              this.ytext.insert(change.rangeOffset, normalizeLineEndings(change.text));
            } else {
              this.ytext.insert(change.rangeOffset, change.text);
            }
          }
        }
      }, this);

      // O(1) length check on hot path; full string reconciliation only if CR or length drift occurs
      if (hasCarriageReturn || this.monacoModel.getValueLength() !== this.ytext.length) {
        const expectedText = normalizeLineEndings(this.ytext.toString());
        if (this.monacoModel.getValue() !== expectedText) {
          this._applyingRemote = true;
          try {
            this._enforceLF();
            this._reconcileModel(expectedText);
          } finally {
            this._applyingRemote = false;
          }
        }
      }
    } finally {
      this._applyingLocal = false;
    }
  };

  private _onAwarenessChange = ({
    added,
    updated,
    removed,
  }: {
    added: number[];
    updated: number[];
    removed: number[];
  }) => {
    const myId = this.doc.clientID;
    const hasRemoteChange =
      added.some((id) => id !== myId) ||
      updated.some((id) => id !== myId) ||
      removed.some((id) => id !== myId);
    if (hasRemoteChange) {
      this._rerenderDecorations();
    }
  };

  private _rerenderDecorations = () => {
    if (this._destroyed || this.monacoModel.isDisposed()) return;
    const awareness = this.awareness;

    this.editors.forEach((codeEditor) => {
      if (!awareness || codeEditor.getModel() !== this.monacoModel) {
        this._decorations.delete(codeEditor);
        return;
      }

      const currentDecorations = this._decorations.get(codeEditor) || [];
      const newDecorations: editor.IModelDeltaDecoration[] = [];
      const maxOffset = this.monacoModel.getValueLength();

      awareness.getStates().forEach((state, clientID) => {
        if (
          clientID !== this.doc.clientID &&
          state?.selection?.anchor != null &&
          state?.selection?.head != null
        ) {
          const anchorAbs = Y.createAbsolutePositionFromRelativePosition(state.selection.anchor, this.doc);
          const headAbs = Y.createAbsolutePositionFromRelativePosition(state.selection.head, this.doc);

          if (anchorAbs && headAbs && anchorAbs.type === this.ytext && headAbs.type === this.ytext) {
            const anchorIdx = Math.min(anchorAbs.index, maxOffset);
            const headIdx = Math.min(headAbs.index, maxOffset);

            let start: ReturnType<editor.ITextModel['getPositionAt']>;
            let end: ReturnType<editor.ITextModel['getPositionAt']>;
            let afterContentClassName: string | undefined;
            let beforeContentClassName: string | undefined;

            if (anchorIdx <= headIdx) {
              start = this.monacoModel.getPositionAt(anchorIdx);
              end = this.monacoModel.getPositionAt(headIdx);
              afterContentClassName = `yRemoteSelectionHead yRemoteSelectionHead-${clientID}`;
            } else {
              start = this.monacoModel.getPositionAt(headIdx);
              end = this.monacoModel.getPositionAt(anchorIdx);
              beforeContentClassName = `yRemoteSelectionHead yRemoteSelectionHead-${clientID}`;
            }

            newDecorations.push({
              range: new this.monaco.Range(start.lineNumber, start.column, end.lineNumber, end.column),
              options: {
                className: `yRemoteSelection yRemoteSelection-${clientID}`,
                afterContentClassName,
                beforeContentClassName,
              },
            });
          }
        }
      });

      this._decorations.set(codeEditor, codeEditor.deltaDecorations(currentDecorations, newDecorations));
    });
  };

  public undo() {
    if (!this._destroyed) {
      this.undoManager.undo();
    }
  }

  public redo() {
    if (!this._destroyed) {
      this.undoManager.redo();
    }
  }

  public destroy() {
    if (this._destroyed) return;
    this._destroyed = true;

    for (const d of this._disposables) {
      d.dispose();
    }
    this._disposables = [];

    this.ytext.unobserve(this._ytextObserver);
    this.doc.off('beforeAllTransactions', this._beforeTransaction);
    this.undoManager.destroy();

    if (this.awareness) {
      this.awareness.off('change', this._onAwarenessChange);
      this.awareness.setLocalStateField('selection', null);
    }

    this._decorations.forEach((decs, codeEditor) => {
      if (codeEditor.getModel() === this.monacoModel) {
        codeEditor.deltaDecorations(decs, []);
      }
    });
    this._decorations.clear();
  }
}
