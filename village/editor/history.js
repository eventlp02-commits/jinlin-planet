export function createHistory(maxSteps = 120) {
  const undoStack = [];
  const redoStack = [];
  const listeners = new Set();

  function emit() {
    for (const fn of listeners) fn({ canUndo: undoStack.length > 0, canRedo: redoStack.length > 0 });
  }

  function push(cmd) {
    if (!cmd) return;
    undoStack.push(cmd);
    if (undoStack.length > maxSteps) undoStack.shift();
    redoStack.length = 0;
    emit();
  }

  function undo() {
    const cmd = undoStack.pop();
    if (!cmd) return null;
    cmd.undo();
    redoStack.push(cmd);
    emit();
    return cmd;
  }

  function redo() {
    const cmd = redoStack.pop();
    if (!cmd) return null;
    cmd.redo();
    undoStack.push(cmd);
    emit();
    return cmd;
  }

  function clear() {
    undoStack.length = 0;
    redoStack.length = 0;
    emit();
  }

  return {
    push,
    undo,
    redo,
    clear,
    onChange(fn) { listeners.add(fn); },
    get canUndo() { return undoStack.length > 0; },
    get canRedo() { return redoStack.length > 0; },
  };
}
