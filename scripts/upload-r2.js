// Uploads the videos listed in src/_data/videos.json to Cloudflare R2: the click-to-play films (<folder>/) and
// the autoplay clips (preview/). `npm run upload:videos` (add -- --dry-run to list only). Unchanged files are skipped.
// The files live outside this project, in "Plavio Motion Videos/Site videos/" next to it (or set SITE_VIDEOS_DIR).
// Runs on your computer only. Keys come from .env (ignored by git) and never reach the website.
// Zero dependencies: requests are signed with AWS Signature V4, which R2's S3 API uses.
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SRC = process.env.SITE_VIDEOS_DIR || path.join(ROOT, '..', 'Plavio Motion Videos', 'Site videos');
const VIDEOS = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/_data/videos.json'), 'utf8'));
const FOLDER = VIDEOS.folder || 'full'; // the light copies made by scripts/compress-videos.sh
const WANTED = [...new Set(Object.values(VIDEOS.hosted))].map(n => path.join(SRC, FOLDER, n + '.mp4'))
  .concat(VIDEOS.previews.map(n => path.join(SRC, 'preview', n + '.mp4')));
const DRY = process.argv.includes('--dry-run');
const TYPES = { '.mp4': 'video/mp4', '.webm': 'video/webm', '.webp': 'image/webp', '.jpg': 'image/jpeg' };

const env = { ...process.env };
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m) env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
}
const missing = ['R2_ENDPOINT', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'].filter(k => !env[k]);
if (missing.length && !DRY) { console.error(`Missing in .env: ${missing.join(', ')}`); process.exit(1); }

const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const hashFile = (file, algo = 'sha256') => new Promise((ok, no) => {
  const h = crypto.createHash(algo);
  fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', no);
});

async function request(method, key, { file, size = 0, headers = {} } = {}) {
  const host = new URL(env.R2_ENDPOINT).host;
  const uri = '/' + [env.R2_BUCKET, ...key.split('/')].map(encodeURIComponent).join('/');
  const amzDate = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const payload = file ? await hashFile(file) : sha('');
  const h = { ...headers, host, 'x-amz-content-sha256': payload, 'x-amz-date': amzDate };
  const names = Object.keys(h).sort();
  const canonical = [method, uri, '', ...names.map(n => `${n}:${h[n]}`), '', names.join(';'), payload].join('\n');
  const scope = `${day}/auto/s3/aws4_request`;
  const signKey = ['auto', 's3', 'aws4_request'].reduce(hmac, hmac('AWS4' + env.R2_SECRET_ACCESS_KEY, day));
  const sig = crypto.createHmac('sha256', signKey).update(['AWS4-HMAC-SHA256', amzDate, scope, sha(canonical)].join('\n')).digest('hex');
  h.authorization = `AWS4-HMAC-SHA256 Credential=${env.R2_ACCESS_KEY_ID}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}`;
  if (file) h['content-length'] = size;
  return new Promise((ok, no) => {
    const req = https.request({ host, path: uri, method, headers: h }, res => {
      let body = '';
      res.on('data', d => { body += d; }).on('end', () => ok({ status: res.statusCode, headers: res.headers, body }));
    });
    req.setTimeout(120000, () => req.destroy(new Error('timed out')));
    req.on('error', no);
    if (file) fs.createReadStream(file).on('error', no).pipe(req); else req.end();
  });
}

(async () => {
  const files = WANTED.filter(f => fs.existsSync(f));
  if (!files.length) { console.error(`Nothing to upload from ${SRC}`); process.exit(1); }
  for (const f of WANTED) if (!fs.existsSync(f)) console.log(`listed in videos.json but not on this computer: ${f}`);
  let failed = 0;
  const queue = [...files];
  const worker = async () => {
    for (let file; (file = queue.shift());) {
      const key = 'videos/' + path.relative(SRC, file).split(path.sep).join('/');
      const size = fs.statSync(file).size;
      if (DRY) { console.log(`would upload ${key} (${(size / 1048576).toFixed(1)} MB)`); continue; }
      for (let attempt = 1; ; attempt++) {
        try {
          const old = await request('HEAD', key);
          if (old.status === 200 && old.headers.etag === `"${await hashFile(file, 'md5')}"`) { console.log(`already there ${key}`); break; }
          const put = await request('PUT', key, { file, size, headers: { 'content-type': TYPES[path.extname(file).toLowerCase()], 'cache-control': 'public, max-age=86400' } }); // one day, so re-exported videos show up soon
          if (put.status !== 200) throw new Error(`HTTP ${put.status} ${(put.body.match(/<Code>(.*?)<\/Code>/) || [])[1] || ''}`);
          const head = await request('HEAD', key);
          if (head.status !== 200 || Number(head.headers['content-length']) !== size) throw new Error('uploaded size does not match');
          console.log(`ok ${key} (${(size / 1048576).toFixed(1)} MB)`);
          break;
        } catch (e) {
          if (attempt === 3) { failed++; console.error(`FAILED ${key}: ${e.message}`); break; }
          await new Promise(r => setTimeout(r, attempt * 1500));
        }
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  console.log(failed ? `${failed} failed` : `${files.length} files done`);
  process.exit(failed ? 1 : 0);
})();
