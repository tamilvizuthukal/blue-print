const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

const PYTHON_SCRIPT = path.join(__dirname, 'python', 'tamil_proofreader.py');

class PythonProofreaderBridge {
  constructor() {
    this.proc = null;
    this.rl = null;
    this.nextId = 1;
    this.pending = new Map();
    this.ready = false;
    this.failed = false;
  }

  _ensureStarted() {
    if (this.failed) return false;
    if (this.proc && !this.proc.killed) return true;

    try {
      const pythonBin = process.env.PYTHON_BIN || 'python';
      this.proc = spawn(pythonBin, ['-u', PYTHON_SCRIPT], {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });

      this.rl = readline.createInterface({ input: this.proc.stdout });
      this.rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        try {
          const msg = JSON.parse(trimmed);
          const entry = this.pending.get(msg.id);
          if (entry) {
            clearTimeout(entry.timer);
            this.pending.delete(msg.id);
            if (msg.ok) {
              entry.resolve(msg.result);
            } else {
              entry.reject(new Error(msg.error || 'Python proofreader error'));
            }
          }
        } catch (err) {
          console.warn('PythonProofreaderBridge parse error:', err.message);
        }
      });

      this.proc.stderr.on('data', (chunk) => {
        const txt = chunk.toString().trim();
        if (txt) console.warn('[PythonProofreader]', txt);
      });

      this.proc.on('exit', (code) => {
        console.warn(`PythonProofreader exited with code ${code}`);
        for (const [, entry] of this.pending.entries()) {
          clearTimeout(entry.timer);
          entry.reject(new Error('PythonProofreader exited'));
        }
        this.pending.clear();
        this.proc = null;
        this.rl = null;
        this.ready = false;
      });

      this.proc.on('error', (err) => {
        console.warn('PythonProofreader spawn error (falling back to JS):', err.message);
        this.failed = true;
        this.proc = null;
      });

      return true;
    } catch (err) {
      console.warn('PythonProofreader init failed (falling back to JS):', err.message);
      this.failed = true;
      return false;
    }
  }

  query(action, payload = {}, timeoutMs = 2500) {
    if (!this._ensureStarted() || !this.proc || !this.proc.stdin.writable) {
      return Promise.resolve(null);
    }

    const id = this.nextId++;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        resolve(null);
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (res) => resolve(res),
        reject: () => resolve(null),
        timer,
      });

      try {
        this.proc.stdin.write(JSON.stringify({ id, action, payload }) + '\n', 'utf8');
      } catch (err) {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(null);
      }
    });
  }

  async initWords(words) {
    const res = await this.query('init', { words }, 8000);
    if (res) this.ready = true;
    return res;
  }

  async addWords(words) {
    if (!this.ready || !words || words.length === 0) return null;
    return this.query('add', { words });
  }

  async removeWords(words) {
    if (!this.ready || !words || words.length === 0) return null;
    return this.query('remove', { words });
  }

  async checkWords(words) {
    if (!this.ready || !words || words.length === 0) return null;
    return this.query('check_words', { words });
  }

  async suggest(word, limit = 5) {
    if (!this.ready || !word) return null;
    return this.query('suggest', { word, limit });
  }

  async search(params) {
    if (!this.ready) return null;
    return this.query('search', params);
  }
}

module.exports = new PythonProofreaderBridge();
