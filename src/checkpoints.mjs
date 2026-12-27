import fs from 'node:fs';
import path from 'node:path';

/**
 * Stack de checkpoints ligeros para /undo (estilo Claude Code).
 * Guarda el contenido anterior como Buffer para preservar archivos binarios sin corromperlos.
 */
export class CheckpointManager {
  constructor(maxEntries = 30) {
    this.stack = [];
    this.maxEntries = maxEntries;
  }

  recordBeforeChange(filePath, toolName) {
    const abs = path.resolve(filePath);
    const existed = fs.existsSync(abs);
    let previousContent = null;
    if (existed) {
      try {
        previousContent = fs.readFileSync(abs);
      } catch {
        return;
      }
    }
    this.stack.push({
      path: abs,
      toolName,
      existed,
      previousContent,
      timestamp: new Date().toISOString(),
    });
    if (this.stack.length > this.maxEntries) {
      this.stack.shift();
    }
  }

  undoLast() {
    const entry = this.stack.pop();
    if (!entry) return { ok: false, message: 'No hay cambios recientes para deshacer.' };
    try {
      if (entry.existed) {
        fs.mkdirSync(path.dirname(entry.path), { recursive: true });
        fs.writeFileSync(entry.path, entry.previousContent ?? Buffer.alloc(0));
        return { ok: true, path: entry.path, action: 'restaurado', toolName: entry.toolName };
      } else {
        if (fs.existsSync(entry.path)) {
          fs.unlinkSync(entry.path);
        }
        return { ok: true, path: entry.path, action: 'eliminado (creado por el agente)', toolName: entry.toolName };
      }
    } catch (err) {
      return { ok: false, message: `Error al deshacer ${entry.path}: ${err?.message || err}` };
    }
  }

  count() {
    return this.stack.length;
  }
}
