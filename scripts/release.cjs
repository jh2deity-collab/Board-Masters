/*
 * One-command Android release: npm run release -- 1.2.3 [--dry-run]
 *
 * 1. checks the version format, that local main equals origin/main, and that the tag is free
 * 2. starts the "Android APK release" workflow for that version (it builds, signs and publishes)
 * 3. waits for the run, then prints the release page, the APK link and its SHA-256 checksum
 *
 * --dry-run runs the checks and prints what would happen without starting the build.
 * Requires the GitHub CLI (gh) to be signed in.
 */
const { execFileSync } = require('node:child_process');

const REPO = 'jh2deity-collab/Board-Masters';
const WORKFLOW = 'android.yml';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const version = args.find((a) => !a.startsWith('--'));

function run(cmd, cmdArgs) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (msg) => {
  console.error(`✖ ${msg}`);
  process.exit(1);
};

async function main() {
  if (!version || !/^\d+\.\d+\.\d+$/.test(version)) fail('usage: npm run release -- <x.y.z> [--dry-run]');

  // 1. checks
  run('git', ['fetch', '-q', 'origin']);
  const head = run('git', ['rev-parse', 'HEAD']);
  const remote = run('git', ['rev-parse', 'origin/main']);
  if (head !== remote) fail('local main is not the same as origin/main: push (or pull) first');
  const tags = run('git', ['ls-remote', '--tags', 'origin']);
  if (tags.split('\n').some((l) => l.endsWith(`refs/tags/v${version}`))) fail(`tag v${version} already exists`);
  console.log(`✔ main ${head.slice(0, 7)} is pushed; tag v${version} is free`);
  const dirty = run('git', ['status', '--porcelain', '--untracked-files=no']).split('\n').filter((l) => l && !l.includes('android/'));
  if (dirty.length) console.log(`⚠ ${dirty.length} local change(s) are not committed and will NOT be in the release`);

  if (dryRun) {
    console.log(`(dry run) would start ${WORKFLOW} with version=${version}, wait, then print the APK link and checksum`);
    return;
  }

  // 2. start the build
  run('gh', ['workflow', 'run', WORKFLOW, '-f', `version=${version}`, '--repo', REPO]);
  console.log(`▶ build started for v${version}`);
  await sleep(15_000);
  const runId = run('gh', ['run', 'list', '--workflow', WORKFLOW, '--limit', '1', '--json', 'databaseId', '-q', '.[0].databaseId', '--repo', REPO]);

  // 3. wait for it
  for (;;) {
    const status = run('gh', ['run', 'view', runId, '--json', 'status', '-q', '.status', '--repo', REPO]);
    if (status === 'completed') break;
    await sleep(15_000);
  }
  const conclusion = run('gh', ['run', 'view', runId, '--json', 'conclusion', '-q', '.conclusion', '--repo', REPO]);
  if (conclusion !== 'success') fail(`the build finished with: ${conclusion} (see the run ${runId})`);

  // 4. report
  const apkName = `BoardMasters-${version}.apk`;
  const base = `https://github.com/${REPO}/releases/download/v${version}`;
  const shaText = run('gh', ['release', 'download', `v${version}`, '--repo', REPO, '--pattern', `${apkName}.sha256.txt`, '--output', '-']);
  console.log(`✔ released v${version}`);
  console.log(`  release page: https://github.com/${REPO}/releases/tag/v${version}`);
  console.log(`  APK:          ${base}/${apkName}`);
  console.log(`  checksum:     ${shaText.split(/\s+/)[0]}`);
}

main().catch((e) => fail(e.message));
