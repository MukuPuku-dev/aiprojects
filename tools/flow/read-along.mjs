#!/usr/bin/env node
// Usage:
//   node tools/flow/read-along.mjs make    --text text.jpg --teacher teacher.jpg --out out.mp4 [--label "..."] [--music song.mp3]
//   node tools/flow/read-along.mjs compose --text text.jpg --clip green_loop.mp4 --out out.mp4 [--label "..."]
//   node tools/flow/read-along.mjs teacher --teacher teacher.jpg --dir work/   (Flow only: still + loop clip)
import path from 'node:path';
import { composeReadAlong, generateTeacherLoop } from './read-along-service.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const opt = {};
for (let i = 0; i < rest.length; i += 2) opt[rest[i].replace(/^--/, '')] = rest[i + 1];
const need = k => { if (!opt[k]) { console.error(`Missing --${k}`); process.exit(2); } return path.resolve(opt[k]); };

const compose = async (clip) => composeReadAlong({
  textImage: need('text'), teacherVideo: clip, outFile: need('out'),
  ...(opt.captions !== undefined ? { captions: opt.captions } : {}),
  music: opt.music ? path.resolve(opt.music) : '',
  duration: Number(opt.duration) || 25, teacherHeight: Number(opt.teacherHeight) || 720,
  teacherShiftX: Number(opt.teacherShiftX) || 0
});

if (cmd === 'compose') await compose(need('clip'));
else if (cmd === 'teacher') {
  const r = await generateTeacherLoop({ teacherImage: need('teacher'), outDir: need('dir') });
  console.log(r);
} else if (cmd === 'make') {
  const dir = path.join(path.dirname(need('out')), 'read-along-work');
  const { loop } = await generateTeacherLoop({ teacherImage: need('teacher'), outDir: dir });
  await compose(loop);
} else {
  console.error('Commands: make | compose | teacher');
  process.exit(2);
}
