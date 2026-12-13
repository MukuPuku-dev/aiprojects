import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { findFfmpegExe } from './fb-downloader-service.mjs';

export const PROJECT_ID = 'human-evolution-3d-factory';

function projectDir(root) {
  return path.join(root, 'projects', PROJECT_ID);
}

export function videosDir(root) {
  const dir = path.join(projectDir(root), 'videos');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadFlowEpisodes(root) {
  const file = path.join(projectDir(root), 'src', 'flow-episodes.json');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function findFfprobeExe(ffmpegExe) {
  if (!ffmpegExe) return null;
  const candidate = path.join(path.dirname(ffmpegExe), 'ffprobe.exe');
  if (fs.existsSync(candidate)) return candidate;
  return null;
}

function runProcess(exe, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(exe, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d.toString(); });
    child.stderr.on('data', d => { stderr += d.toString(); });
    child.on('error', err => reject(err));
    child.on('close', code => {
      if (code === 0) resolve({ stdout, stderr });
      else reject(new Error(stderr.trim().split(/\r?\n/).slice(-6).join(' | ') || `${path.basename(exe)} exited ${code}`));
    });
  });
}

async function probeMedia(ffprobeExe, filePath) {
  if (!ffprobeExe) return { duration: 6.0, hasAudio: true };
  try {
    const { stdout } = await runProcess(ffprobeExe, [
      '-v', 'error',
      '-show_entries', 'format=duration:stream=codec_type',
      '-of', 'json',
      filePath
    ]);
    const data = JSON.parse(stdout || '{}');
    const dur = Number(data?.format?.duration);
    const streams = Array.isArray(data?.streams) ? data.streams : [];
    const hasAudio = streams.some(s => s.codec_type === 'audio');
    return {
      duration: Number.isFinite(dur) && dur > 0.5 ? dur : 6.0,
      hasAudio
    };
  } catch {
    return { duration: 6.0, hasAudio: false };
  }
}

function escapeDrawtext(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%');
}

function formatFontPath(fontPath) {
  return fontPath.replace(/\\/g, '/').replace(/:/g, '\\:');
}

export function listHumanEvolutionState(root) {
  const episodes = loadFlowEpisodes(root);
  const vDir = videosDir(root);
  const clipsByDay = {};
  const stitchedByEp = {};

  for (const ep of episodes) {
    for (const era of ep.eras) {
      const pad = String(era.day).padStart(2, '0');
      const fname = `day-${pad}.mp4`;
      const full = path.join(vDir, fname);
      if (fs.existsSync(full)) {
        const st = fs.statSync(full);
        clipsByDay[era.day] = {
          day: era.day,
          file: fname,
          size: st.size,
          mtimeMs: Math.round(st.mtimeMs),
          url: `/projects/${PROJECT_ID}/videos/${fname}?t=${Math.round(st.mtimeMs)}`
        };
      }
    }
    const epFile = `${ep.slug}.mp4`;
    const epFull = path.join(vDir, epFile);
    if (fs.existsSync(epFull)) {
      const st = fs.statSync(epFull);
      stitchedByEp[ep.id] = {
        episodeId: ep.id,
        file: epFile,
        size: st.size,
        mtimeMs: Math.round(st.mtimeMs),
        url: `/projects/${PROJECT_ID}/videos/${epFile}?t=${Math.round(st.mtimeMs)}`
      };
    }
  }

  const ffmpegExe = findFfmpegExe();
  return {
    episodes,
    clipsByDay,
    stitchedByEp,
    ffmpegFound: Boolean(ffmpegExe),
    ffmpegPath: ffmpegExe || ''
  };
}

export function deleteHumanEvolutionClip(root, day) {
  const d = Number(day);
  if (!Number.isInteger(d) || d < 1 || d > 365) throw new Error('Invalid clip day.');
  const fname = `day-${String(d).padStart(2, '0')}.mp4`;
  const full = path.join(videosDir(root), fname);
  if (fs.existsSync(full)) fs.unlinkSync(full);
  return { deleted: fname };
}

export async function stitchHumanEvolutionEpisode(root, { episodeId, aspect = '9:16', includeHud = true } = {}) {
  const ffmpegExe = findFfmpegExe();
  if (!ffmpegExe) throw new Error('FFmpeg not found. Install FFmpeg in C:\\Tools\\ffmpeg.');
  const ffprobeExe = findFfprobeExe(ffmpegExe);

  const episodes = loadFlowEpisodes(root);
  const ep = episodes.find(e => e.id === Number(episodeId));
  if (!ep) throw new Error(`Unknown episodeId: ${episodeId}`);

  const vDir = videosDir(root);
  const readyEras = [];
  for (const era of ep.eras) {
    const pad = String(era.day).padStart(2, '0');
    const full = path.join(vDir, `day-${pad}.mp4`);
    if (fs.existsSync(full)) {
      const info = await probeMedia(ffprobeExe, full);
      readyEras.push({ era, file: full, ...info });
    }
  }
  if (readyEras.length === 0) {
    throw new Error(`No generated Google Flow clips found for Episode ${ep.id} yet. Generate at least 1 era clip first.`);
  }

  const isPortrait = aspect !== '16:9';
  const W = isPortrait ? 1080 : 1920;
  const H = isPortrait ? 1920 : 1080;
  const fontBold = path.join(root, 'Poppins-Bold.ttf');
  const fontArg = fs.existsSync(fontBold) ? `fontfile='${formatFontPath(fontBold)}':` : '';
  const accentHex = (ep.accent || '#38bdf8').replace('#', '0x');

  const inputs = [];
  const filterLines = [];

  for (let i = 0; i < readyEras.length; i++) {
    const item = readyEras[i];
    inputs.push('-i', item.file);

    const baseScale = `[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},fps=30,setsar=1,format=yuv420p`;
    if (includeHud) {
      const padX = isPortrait ? 44 : 56;
      const topY = isPortrait ? 72 : 44;
      const topH = isPortrait ? 156 : 112;
      const botH = isPortrait ? 148 : 118;
      const botY = H - (isPortrait ? 110 : 54) - botH;
      const barX = padX + 26;
      const barY = botY + (isPortrait ? 90 : 72);
      const barMaxW = W - padX * 2 - 52;
      const barH = isPortrait ? 24 : 20;
      const b0 = Math.max(0.04, Number(item.era.barStart || 0.1));
      const b1 = Math.max(b0, Math.min(1.0, Number(item.era.barEnd || 0.2)));
      const dur = Math.max(1.0, item.duration);
      const fillW = Math.round(barMaxW * b1);

      const eraTxt = escapeDrawtext(`${item.era.eraName}  |  ${item.era.yearLabel}`);
      const techTxt = escapeDrawtext(item.era.techName);
      const metricTxt = escapeDrawtext(`${ep.metricLabel}:  ${item.era.metricText}`);

      const hudFilters = [
        // Top dark glass card
        `drawbox=x=${padX}:y=${topY}:w=${W - padX * 2}:h=${topH}:color=0x090e1a@0.72:t=fill`,
        `drawbox=x=${padX}:y=${topY}:w=${W - padX * 2}:h=4:color=${accentHex}@0.95:t=fill`,
        `drawtext=${fontArg}text='${eraTxt}':fontcolor=${accentHex}:fontsize=${isPortrait ? 30 : 24}:x=${padX + 26}:y=${topY + 24}`,
        `drawtext=${fontArg}text='${techTxt}':fontcolor=white:fontsize=${isPortrait ? 46 : 38}:x=${padX + 26}:y=${topY + (isPortrait ? 74 : 58)}`,
        // Bottom efficiency card + progress bar
        `drawbox=x=${padX}:y=${botY}:w=${W - padX * 2}:h=${botH}:color=0x090e1a@0.74:t=fill`,
        `drawtext=${fontArg}text='${metricTxt}':fontcolor=white:fontsize=${isPortrait ? 32 : 26}:x=${barX}:y=${botY + 26}`,
        `drawbox=x=${barX}:y=${barY}:w=${barMaxW}:h=${barH}:color=white@0.20:t=fill`,
        `drawbox=x=${barX}:y=${barY}:w=${fillW}:h=${barH}:color=${accentHex}@0.95:t=fill`
      ];
      filterLines.push(`${baseScale},${hudFilters.join(',')}[v${i}]`);
    } else {
      filterLines.push(`${baseScale}[v${i}]`);
    }

    if (item.hasAudio) {
      filterLines.push(`[${i}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,aresample=48000[a${i}]`);
    } else {
      filterLines.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=0:${item.duration.toFixed(3)}[a${i}]`);
    }
  }

  let vOut = '[v0]';
  let aOut = '[a0]';
  if (readyEras.length > 1) {
    const xfadeDur = 0.45;
    let offset = Math.max(0.5, readyEras[0].duration - xfadeDur);
    for (let i = 1; i < readyEras.length; i++) {
      const nextV = `[vx${i}]`;
      const nextA = `[ax${i}]`;
      filterLines.push(`${vOut}[v${i}]xfade=transition=fade:duration=${xfadeDur.toFixed(2)}:offset=${offset.toFixed(3)}${nextV}`);
      filterLines.push(`${aOut}[a${i}]acrossfade=d=${xfadeDur.toFixed(2)}${nextA}`);
      vOut = nextV;
      aOut = nextA;
      offset = Math.max(0.5, offset + readyEras[i].duration - xfadeDur);
    }
  }

  const outFile = path.join(vDir, `${ep.slug}.mp4`);
  const scriptPath = path.join(vDir, `.stitch-${ep.slug}.filter.txt`);
  fs.writeFileSync(scriptPath, filterLines.join(';\n'), 'utf8');

  try {
    await runProcess(ffmpegExe, [
      '-y',
      '-hide_banner',
      '-loglevel', 'error',
      ...inputs,
      '-filter_complex_script', scriptPath,
      '-map', vOut,
      '-map', aOut,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt709',
      '-color_trc', 'bt709',
      '-colorspace', 'bt709',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-movflags', '+faststart',
      outFile
    ]);
  } finally {
    try { fs.unlinkSync(scriptPath); } catch {}
  }

  const st = fs.statSync(outFile);
  return {
    episodeId: ep.id,
    file: path.basename(outFile),
    clipCount: readyEras.length,
    size: st.size,
    mtimeMs: Math.round(st.mtimeMs),
    url: `/projects/${PROJECT_ID}/videos/${path.basename(outFile)}?t=${Math.round(st.mtimeMs)}`
  };
}
