import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CODECS = {
  mp3: ['-c:a', 'libmp3lame', '-q:a', '2'],
  ogg: ['-c:a', 'libvorbis', '-q:a', '5'],
  wav: ['-c:a', 'pcm_s16le'],
};

function emit(onProgress, type, message, extra = {}) {
  onProgress?.({ type, message, ...extra, time: new Date().toISOString() });
}

async function readManifest(input) {
  if (/^https?:\/\//i.test(input)) {
    const response = await fetch(input);
    if (!response.ok) throw new Error(`manifest request failed: http ${response.status}`);
    return { data: await response.json(), remote: true, base: input };
  }

  const file = path.resolve(input);
  return {
    data: JSON.parse(await fs.readFile(file, 'utf8')),
    remote: false,
    base: path.dirname(file),
  };
}

async function resolveSource({ data, remote, base, outputDir, sourceFormat, sourcePath, onProgress }) {
  if (sourcePath) {
    const resolved = path.resolve(sourcePath);
    await fs.access(resolved);
    return resolved;
  }

  if (!Array.isArray(data.resources)) {
    throw new Error('the manifest does not contain a valid resources array.');
  }

  const order = sourceFormat ? [sourceFormat] : ['webm', 'ogg', 'mp3'];
  for (const format of order) {
    const resource = data.resources.find((item) =>
      typeof item === 'string' && item.toLowerCase().endsWith(`.${format}`),
    );
    if (!resource) continue;

    if (!remote) {
      const localFile = path.resolve(base, resource);
      try {
        await fs.access(localFile);
        return localFile;
      } catch {
        continue;
      }
    }

    const filename = path.basename(new URL(resource, 'https://somebullshitwas.invalid/').pathname);
    const cacheDir = path.join(outputDir, '_source');
    const cachedFile = path.join(cacheDir, filename);
    try {
      await fs.access(cachedFile);
      emit(onProgress, 'log', `using cached source: ${filename}`);
      return cachedFile;
    } catch {
    }

    const url = new URL(resource, base);
    emit(onProgress, 'log', `downloading ${url.href}`);
    const response = await fetch(url);
    if (!response.ok) {
      emit(onProgress, 'log', `Could not fetch ${resource}: HTTP ${response.status}`);
      continue;
    }

    await fs.mkdir(cacheDir, { recursive: true });
    const bytes = Buffer.from(await response.arrayBuffer());
    await fs.writeFile(cachedFile, bytes);
    emit(onProgress, 'log', `downloaded ${filename} (${(bytes.length / 1024 / 1024).toFixed(1)} mb)`);
    return cachedFile;
  }

  throw new Error('no usable source audio was found. check the manifest resources or choose a source file');
}

function runFfmpeg(ffmpeg, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => reject(new Error(`could not start ffmpeg: ${error.message}`)));
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim() || `ffmpeg exited with code ${code}`));
    });
  });
}

async function resolveFfmpeg(customPath) {
  if (customPath) return customPath;
  try {
    const bundled = await import('ffmpeg-static');
    if (bundled.default) return bundled.default;
  } catch {
  }
  return 'ffmpeg';
}

function safeFilename(value) {
  return value.replace(/[^\w.-]/g, '_');
}

export async function splitSounds(options, onProgress = () => {}) {
  const {
    manifest: manifestInput,
    outputDir: outputInput = 'sounds_split',
    format = 'mp3',
    sourceFormat = 'auto',
    sourcePath = '',
    filter = '',
    prefix = '',
    ffmpegPath = '',
  } = options;

  if (!manifestInput?.trim()) throw new Error('enter a manifest url or local manifest path.');
  if (!CODECS[format]) throw new Error(`unsupported output format: ${format}`);
  if (sourceFormat !== 'auto' && !['webm', 'ogg', 'mp3'].includes(sourceFormat)) {
    throw new Error(`unsupported source format: ${sourceFormat}`);
  }

  let only;
  if (filter.trim()) {
    try { only = new RegExp(filter, 'i'); }
    catch (error) { throw new Error(`invalid filter expression: ${error.message}`); }
  }

  const outputDir = path.resolve(outputInput);
  await fs.mkdir(outputDir, { recursive: true });
  emit(onProgress, 'log', 'loading sprite manifest...');
  const { data, remote, base } = await readManifest(manifestInput.trim());
  if (!data?.spritemap || typeof data.spritemap !== 'object') {
    throw new Error('the manifest does not contain a valid spritemap');
  }

  const ffmpeg = await resolveFfmpeg(ffmpegPath.trim());
  const source = await resolveSource({
    data, remote, base, outputDir,
    sourceFormat: sourceFormat === 'auto' ? '' : sourceFormat,
    sourcePath: sourcePath.trim(),
    onProgress,
  });

  const entries = Object.entries(data.spritemap).filter(([key]) => !only || only.test(key));
  if (!entries.length) throw new Error('no sounds matched that filter');

  emit(onProgress, 'start', `splitting ${entries.length} sounds`, { total: entries.length });
  const prefixPath = prefix.trim() ? `${prefix.trim().replace(/\/+$/, '')}/` : '';
  const manifest = [];
  let done = 0;
  let skipped = 0;

  for (const [key, range] of entries) {
    const start = Number(range?.start);
    const end = Number(range?.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      skipped++;
      emit(onProgress, 'log', `skipping ${key}: invalid time range`);
      continue;
    }

    const filename = `${safeFilename(key)}.${format}`;
    const destination = path.join(outputDir, filename);
    try {
      await runFfmpeg(ffmpeg, [
        '-v', 'error', '-y', '-ss', String(start), '-t', String(end - start),
        '-i', source, '-vn', ...CODECS[format], destination,
      ]);
    } catch (error) {
      throw new Error(`failed while extracting ${key}: ${error.message}`);
    }

    manifest.push([`${prefixPath}${filename}`, key]);
    done++;
    emit(onProgress, 'progress', `extracted ${key}`, { current: done + skipped, total: entries.length, sound: key });
  }

  await fs.writeFile(path.join(outputDir, 'manifest.json'), JSON.stringify(manifest, null, 4));
  const result = { done, skipped, total: entries.length, outputDir, source };
  emit(onProgress, 'complete', `finished: ${done} extracted, ${skipped} skipped`, result);
  return result;
}
