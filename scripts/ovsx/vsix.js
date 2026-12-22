import { readFile, stat } from 'node:fs/promises';
import { buffer } from 'node:stream/consumers';
import { isDeepStrictEqual } from 'node:util';
import { fromBufferPromise } from 'yauzl';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const MAX_VSIX_BYTES = 512 * 1024 * 1024;
const projectRoot = new URL('../../', import.meta.url);

async function indexEntries(zip) {
	const entries = new Map();

	for await (const entry of zip.eachEntry()) {
		const name = entry.fileName.toLowerCase();

		if (entries.has(name)) {
			throw new Error(`Duplicate VSIX entry: ${name}`);
		}

		entries.set(name, entry);
	}

	return entries;
}

async function readEntry(zip, entries, path, limit) {
	const name = `extension/${path.replace(/^\.\//, '')}`.toLowerCase();
	const entry = entries.get(name);

	if (!entry || entry.uncompressedSize > limit) {
		throw new Error(`Missing or oversized VSIX entry: ${name}`);
	}

	return buffer(await zip.openReadStreamPromise(entry));
}

async function verifyManifest(zip, entries, manifest) {
	const packaged = await readEntry(zip, entries, 'package.json', MAX_MANIFEST_BYTES);

	if (!isDeepStrictEqual(JSON.parse(packaged), manifest)) {
		throw new Error('VSIX manifest differs from package.json. Run npm run build.');
	}
}

async function verifyContributions(zip, entries, { themes = [], snippets = [] }) {
	for (const { path } of [...themes, ...snippets]) {
		const source = await readFile(new URL(path, projectRoot));
		const content = await readEntry(zip, entries, path, source.length);

		if (!source.equals(content)) {
			throw new Error(`VSIX file ${path} differs from the source. Run npm run build.`);
		}
	}
}

export async function readVerifiedVsix(manifest) {
	const file = `${manifest.name}-${manifest.version}.vsix`;
	const { size } = await stat(file);

	if (size > MAX_VSIX_BYTES) {
		throw new Error('VSIX exceeds 512 MiB.');
	}

	const bytes = await readFile(file);
	const zip = await fromBufferPromise(bytes, { autoClose: false });

	try {
		const entries = await indexEntries(zip);
		await verifyManifest(zip, entries, manifest);
		await verifyContributions(zip, entries, manifest.contributes);

		return bytes;
	} finally {
		zip.close();
	}
}
