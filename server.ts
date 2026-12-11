import 'dotenv/config';
import {spawn, spawnSync, type ChildProcess} from 'child_process';
import express, {type Request, type Response} from 'express';
import fs from 'fs';
import http from 'http';
import net from 'net';
import path from 'path';
import {fileURLToPath} from 'url';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number(process.env.PORT || 3000);
const BACKEND_HOST = process.env.PARALLAX_BACKEND_HOST || '127.0.0.1';
const BACKEND_PORT = Number(process.env.PARALLAX_BACKEND_PORT || 8010);

function isTcpPortOpen(host: string, port: number, timeoutMs = 250): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.createConnection({host, port});
    let settled = false;

    const finish = (open: boolean) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}

async function waitForTcpPort(host: string, port: number, timeoutMs = 10000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isTcpPortOpen(host, port, 250)) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

function hasUvicornModule(pythonBin: string): boolean {
  try {
    const probe = spawnSync(pythonBin, ['-c', 'import uvicorn, fastapi'], {
      cwd: rootDir,
      stdio: 'ignore',
      timeout: 3000,
    });
    return probe.status === 0;
  } catch {
    return false;
  }
}

function resolvePythonCommand(): {command: string; args: string[]; cwd: string; mode: string} {
  const backendDir = path.resolve(rootDir, 'backend');
  const venvPython = path.resolve(backendDir, '.venv/bin/python');
  const systemPython = process.env.PYTHON_BIN || 'python3';

  if (fs.existsSync(venvPython) && hasUvicornModule(venvPython)) {
    return {
      command: venvPython,
      args: [
        '-m',
        'uvicorn',
        'app.main:app',
        '--host',
        BACKEND_HOST,
        '--port',
        String(BACKEND_PORT),
      ],
      cwd: backendDir,
      mode: 'fastapi-uvicorn-venv',
    };
  }

  if (hasUvicornModule(systemPython)) {
    return {
      command: systemPython,
      args: [
        '-m',
        'uvicorn',
        'app.main:app',
        '--host',
        BACKEND_HOST,
        '--port',
        String(BACKEND_PORT),
      ],
      cwd: backendDir,
      mode: 'fastapi-uvicorn-system',
    };
  }

  return {
    command: systemPython,
    args: [path.resolve(backendDir, 'app/stdlib_server.py')],
    cwd: rootDir,
    mode: 'stdlib-http-fallback',
  };
}

function proxyToBackend(req: Request, res: Response): void {
  const forwardHeaders: http.OutgoingHttpHeaders = {...req.headers};
  forwardHeaders.host = `${BACKEND_HOST}:${BACKEND_PORT}`;
  delete forwardHeaders['content-length'];
  if (typeof req.headers['content-length'] === 'string') {
    forwardHeaders['content-length'] = req.headers['content-length'];
  }

  const proxyReq = http.request(
    {
      hostname: BACKEND_HOST,
      port: BACKEND_PORT,
      path: req.originalUrl,
      method: req.method,
      headers: forwardHeaders,
    },
    (proxyRes) => {
      res.status(proxyRes.statusCode || 502);
      for (const [key, value] of Object.entries(proxyRes.headers)) {
        if (value !== undefined) {
          res.setHeader(key, value);
        }
      }
      proxyRes.pipe(res);
    }
  );

  proxyReq.setTimeout(35000, () => {
    proxyReq.destroy(new Error('Upstream Python backend timed out'));
  });

  proxyReq.on('error', () => {
    if (!res.headersSent) {
      res.status(503).json({
        status: 'unavailable',
        detail: 'PARALLAX backend service is temporarily unavailable.',
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  req.pipe(proxyReq);
}

async function startServer(): Promise<void> {
  let backendChild: ChildProcess | null = null;
  let shuttingDown = false;

  const stopBackend = () => {
    shuttingDown = true;
    if (backendChild && !backendChild.killed) {
      backendChild.kill('SIGTERM');
    }
    backendChild = null;
  };

  if (!process.env.PARALLAX_EXTERNAL_BACKEND) {
    const alreadyOpen = await isTcpPortOpen(BACKEND_HOST, BACKEND_PORT);
    if (!alreadyOpen) {
      const spec = resolvePythonCommand();
      backendChild = spawn(spec.command, spec.args, {
        cwd: spec.cwd,
        env: {
          ...process.env,
          PARALLAX_BACKEND_HOST: BACKEND_HOST,
          PARALLAX_BACKEND_PORT: String(BACKEND_PORT),
          PYTHONUNBUFFERED: '1',
        },
        stdio: 'inherit',
      });

      backendChild.on('exit', (code) => {
        if (!shuttingDown && code !== 0) {
          console.error(`[PARALLAX] Python backend (${spec.mode}) exited with code ${code ?? 'unknown'}`);
        }
        backendChild = null;
      });

      const ready = await waitForTcpPort(BACKEND_HOST, BACKEND_PORT, 10000);
      if (!ready) {
        console.warn(`[PARALLAX] Python backend (${spec.mode}) did not bind within startup window; requests will return 503 until ready.`);
      } else {
        console.log(`[PARALLAX] Python backend (${spec.mode}) listening on ${BACKEND_HOST}:${BACKEND_PORT}`);
      }
    }
  }

  const app = express();
  app.disable('x-powered-by');

  app.use(['/health', '/api', '/docs', '/redoc', '/openapi.json'], proxyToBackend);

  const distDir = path.resolve(rootDir, 'dist');
  const distIndex = path.resolve(distDir, 'index.html');
  const useViteDev =
    process.env.PARALLAX_USE_VITE === 'true' ||
    (process.env.NODE_ENV !== 'production' && !fs.existsSync(distIndex));

  if (useViteDev) {
    const {createServer} = await import('vite');
    const vite = await createServer({
      server: {middlewareMode: true},
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    if (!fs.existsSync(distIndex)) {
      throw new Error('Production build missing dist/index.html. Run `npm run build` first.');
    }
    app.use(express.static(distDir, {index: false}));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(`[PARALLAX] Unified server listening on http://${HOST}:${PORT}`);
  });

  const handleSignal = () => {
    stopBackend();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGINT', handleSignal);
  process.once('SIGTERM', handleSignal);
  process.once('exit', stopBackend);
}

startServer().catch((err) => {
  console.error('[PARALLAX] Fatal server startup error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
