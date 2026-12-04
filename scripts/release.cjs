/*
 * One-command Android release: npm run release -- 1.2.3 [--dry-run]
 *
 * 1. checks the version format, that local main equals origin/main, and that the tag is free
 * 2. starts the "Android APK release" workflow for that version (it builds, signs and publishes)
 * 3. waits for the run, then prints the release page, the APK link and its SHA-256 checksum
 *
 * --dry-run runs the checks and prints what would happen without starting the build.
 * --with-windows also builds the Windows installers (MSI and setup.exe) on this PC and attaches them
 *   to the same release. They are built from this working tree, so commit and push first.
 * Requires the GitHub CLI (gh) to be signed in.
 */
const { execFileSync } = require('node:child_process');

const REPO = 'jh2deity-collab/Board-Masters';
const WORKFLOW = 'android.yml';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const withWindows = args.includes('--with-windows');
const version = args.find((a) => !a.startsWith('--'));

function run(cmd, cmdArgs) {
  return execFileSync(cmd, cmdArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { spawnSync } = require('node:child_process');
const { copyFileSync, existsSync } = require('node:fs');
const path = require('node:path');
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
    if (withWindows) console.log(`(dry run) would also build the Windows installers and attach them as BoardMasters-${version}.msi and BoardMasters-Setup-${version}.exe`);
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

  if (withWindows) buildAndAttachWindows(version);
}

/** Build the MSI and setup.exe locally, rename them with the release version, attach them to the release. */
function buildAndAttachWindows(v) {
  const root = path.join(__dirname, '..');
  const built = spawnSync('npm', ['run', 'dist:win'], { shell: true, stdio: 'inherit', cwd: root });
  if (built.status !== 0) fail('the Windows build failed; the APK release above is still published');
  const out = path.join(root, 'release');
  const pkg = require('../package.json').version;
  const msi = path.join(out, `Board Masters ${pkg}.msi`);
  const exe = path.join(out, `Board-Masters-Setup-${pkg}.exe`);
  if (!existsSync(msi) || !existsSync(exe)) fail('expected installers were not found in release/');
  const msiOut = path.join(out, `BoardMasters-${v}.msi`);
  const exeOut = path.join(out, `BoardMasters-Setup-${v}.exe`);
  copyFileSync(msi, msiOut);
  copyFileSync(exe, exeOut);
  run('gh', ['release', 'upload', `v${v}`, msiOut, exeOut, '--clobber', '--repo', REPO]);
  console.log(`✔ Windows installers attached to v${v}: BoardMasters-${v}.msi, BoardMasters-Setup-${v}.exe`);
}

main().catch((e) => fail(e.message));
