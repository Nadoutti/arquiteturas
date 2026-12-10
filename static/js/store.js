// Salvamento automático, conflito com edições feitas fora do app e backup no navegador.

// ---------- backups no navegador: uma cópia do que ainda não foi salvo ----------

const PREFIX = 'backup:';

export function backupOf(path) {
  const key = PREFIX + path;
  return {
    get() { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } },
    set(value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* sem espaço: segue sem backup */ } },
    clear() { localStorage.removeItem(key); },
  };
}

/** Backups de um desenho, ou de tudo dentro de uma pasta: [caminho, backup]. */
function backupsIn(kind, path) {
  return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).map((k) => k.slice(PREFIX.length))
    .filter((p) => (kind === 'folder' ? p.startsWith(`${path}/`) : p === path)).map((p) => [p, backupOf(p)]);
}

export function moveBackups(kind, from, to) {
  for (const [path, backup] of backupsIn(kind, from)) {
    const value = backup.get();
    backup.clear();
    if (value) backupOf(to + path.slice(from.length)).set(value);
  }
}

export function clearBackups(kind, path) {
  for (const [, backup] of backupsIn(kind, path)) backup.clear();
}

export class Autosave {
  #timer = null;
  #running = null;
  #dirty = false;
  #conflict = null;

  /**
   * put(path, text, hash) → { hash }, ou lança { status, body }
   * backup: { set({ text, hash }), clear() }
   * onState: 'saved' | 'saving' | 'error' | { conflict: { text, hash } }
   */
  constructor({ path, hash, put, backup, delay = 500, retry = 2000, onState = () => {} }) {
    Object.assign(this, { path, hash, put, backup, delay, retry, onState, text: null });
  }

  /** O que está no disco e não bate com o app, ou null. */
  get conflict() { return this.#conflict; }

  /** Há algo que ainda não está no disco? */
  get pending() { return this.#dirty || !!this.#running; }

  change(text) {
    this.text = text;
    this.#dirty = true;
    this.backup.set({ text, hash: this.hash });
    if (this.#conflict) return;
    this.onState('saving');
    this.#schedule(this.delay);
  }

  #schedule(ms) {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.flush(), ms);
  }

  /** Grava o que falta e espera terminar. */
  async flush() {
    clearTimeout(this.#timer);
    this.#running ??= this.#run().finally(() => { this.#running = null; });
    return this.#running;
  }

  async #run() {
    while (this.#dirty && !this.#conflict) {
      const { text } = this;
      this.#dirty = false;
      this.onState('saving');
      try {
        ({ hash: this.hash } = await this.put(this.path, text, this.hash));
      } catch (err) {
        this.#dirty = true;
        if (err.status === 409) {
          const { text: theirs = null, hash = null } = err.body ?? {};
          if (theirs === text) { // gravou, mas a resposta se perdeu
            this.hash = hash;
            this.#dirty = this.text !== text;
            if (!this.#dirty) { this.backup.clear(); this.onState('saved'); }
            continue;
          }
          this.#conflict = { text: theirs, hash };
          return this.onState({ conflict: this.#conflict });
        }
        this.onState('error');
        return this.#schedule(this.retry);
      }
      if (this.#dirty) this.backup.set({ text: this.text, hash: this.hash });
      else { this.backup.clear(); this.onState('saved'); }
    }
  }

  /** 'keep': grava por cima do disco. 'reload': descarta o que está no app. */
  async resolve(choice) {
    const hash = this.#conflict?.hash ?? null;
    this.#conflict = null;
    if (choice === 'keep') {
      this.hash = hash;
      return this.flush();
    }
    this.#dirty = false;
    clearTimeout(this.#timer);
    this.backup.clear();
  }

  stop() { clearTimeout(this.#timer); }
}
