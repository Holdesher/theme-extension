import { cp, mkdir, readFile, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createVSIX } from '@vscode/vsce';
import { fromBufferPromise } from 'yauzl';
import manifest from '../../package.json' with { type: 'json' };
import { token } from './cli.js';

const root = join(import.meta.dirname, '../..');

export const extension = {
	namespace: manifest.publisher,
	name: manifest.name,
	version: manifest.version,
};
export const filename = `${manifest.name}-${manifest.version}.vsix`;
export const contributions = Object.values(manifest.contributes)
	.flat()
	.map(({ path }) => path);

const localFiles = [
	'.env',
	'.env.local',
	'.env.production',
	'.vscode/settings.json',
	'build.log',
	'config/.env',
	'config/.env.local',
	'logs/debug.log',
	'out/example.txt',
	'scripts/local.js',
	'test/local.js',
];

export async function buildFixture(cwd, { version = manifest.version, staleFile } = {}) {
	const files = [...contributions, 'assets', 'LICENSE', 'README.md', '.vscodeignore'];

	for (const path of files) {
		await cp(join(root, path), join(cwd, path), { recursive: true });
	}

	await writeFile(join(cwd, 'package.json'), JSON.stringify({ ...manifest, version }));

	if (staleFile) {
		await writeFile(join(cwd, staleFile), '{}');
	}

	await createVSIX({ cwd, packagePath: join(cwd, filename), dependencies: false });
}

async function prepareNpmFixture(cwd) {
	await cp(join(root, 'scripts'), join(cwd, 'scripts'), { recursive: true });
	await symlink(join(root, 'node_modules'), join(cwd, 'node_modules'), 'junction');
	await writeFile(join(cwd, '.env'), `OVSX_TOKEN=${token}\n`);
}

async function addLocalFiles(cwd) {
	for (const path of localFiles) {
		const file = join(cwd, path);

		await mkdir(dirname(file), { recursive: true });
		await writeFile(file, 'EXAMPLE=fixture');
	}
}

export async function buildTestProject(cwd) {
	await addLocalFiles(cwd);
	await buildFixture(cwd);
	await prepareNpmFixture(cwd);
}

export async function packagedFiles(cwd) {
	const bytes = await readFile(join(cwd, filename));
	const zip = await fromBufferPromise(bytes);
	const paths = new Set();

	try {
		for await (const entry of zip.eachEntry()) {
			paths.add(entry.fileName);
		}

		return paths;
	} finally {
		zip.close();
	}
}
