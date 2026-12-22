import manifest from '../package.json' with { type: 'json' };
import { redact } from './ovsx/auth.js';
import { createRegistry, UNCONFIRMED } from './ovsx/registry.js';
import { readVerifiedVsix } from './ovsx/vsix.js';

async function createNamespace(registry) {
	const body = JSON.stringify({ name: manifest.publisher });
	const { success } = await registry.post('-/namespace/create', body);

	if (typeof success !== 'string' || !success.trim()) {
		throw new Error(UNCONFIRMED);
	}

	console.log(`Created namespace ${manifest.publisher}`);
}

async function publish(registry) {
	const bytes = await readVerifiedVsix(manifest);
	const { namespace, name, version } = await registry.post('-/publish', bytes);

	if (
		namespace !== manifest.publisher ||
		name !== manifest.name ||
		version !== manifest.version
	) {
		throw new Error(UNCONFIRMED);
	}

	console.log(`Published ${namespace}.${name} v${version}`);
}

async function run(command) {
	const registry = createRegistry();

	switch (command) {
		case 'namespace':
			return createNamespace(registry);
		case 'publish':
			return publish(registry);
		default:
			throw new Error('Expected namespace or publish.');
	}
}

try {
	await run(process.argv[2]);
} catch (error) {
	console.error(redact(error.message || String(error)));
	process.exitCode = 1;
}
