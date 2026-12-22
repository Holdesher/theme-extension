import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { runCli, runNpm, token } from '../scripts/testing/cli.js';
import {
	buildFixture,
	buildTestProject,
	contributions,
	extension,
	filename,
	packagedFiles,
} from '../scripts/testing/extension.js';
import {
	jsonResponse,
	redirectTo,
	startRegistry,
	versionRequest,
} from '../scripts/testing/registry.js';

let fixture;

before(async () => {
	fixture = await mkdtemp(join(tmpdir(), 'ovsx-test-'));
	await buildTestProject(fixture);
});

after(async () => {
	if (fixture) {
		await rm(fixture, { recursive: true, force: true });
	}
});

async function setup(t, routes) {
	const { requests, url } = await startRegistry(t, routes);

	function run(command, options) {
		return runCli(command, url, { cwd: fixture, ...options });
	}

	return { requests, run };
}

function bearerRequest(url, body) {
	return { url, method: 'POST', auth: `Bearer ${token}`, pat: undefined, body };
}

describe('VSIX validation', () => {
	it('includes all contributions and excludes local configuration and tools', async () => {
		const files = await packagedFiles(fixture);

		assert.ok(contributions.length > 0);

		for (const path of contributions) {
			assert.ok(files.has(`extension/${path.replace(/^\.\//, '')}`), path);
		}

		const excluded = /^extension\/(?:\.vscode|out|scripts|test)\//;

		for (const file of files) {
			assert.doesNotMatch(file, excluded);
			assert.doesNotMatch(file, /\/\.env(?:\.|$)/);
			assert.doesNotMatch(file, /\.log$/);
		}
	});

	const stalePackages = [
		{
			label: 'a renamed VSIX with the wrong internal version',
			options: { version: '0.0.0-stale' },
			error: /VSIX manifest differs/,
		},
		{
			label: 'stale contributed files even when the version matches',
			options: { staleFile: contributions.at(-1) },
			error: /differs from the source/,
		},
	];

	for (const { label, options, error } of stalePackages) {
		it(`rejects ${label}`, async t => {
			const { requests, run } = await setup(t);
			const cwd = await mkdtemp(join(fixture, 'stale-'));

			await buildFixture(cwd, options);

			await assert.rejects(run('publish', { cwd }), error);
			assert.equal(requests.length, 0);
		});
	}

	it('rejects missing and malformed packages before contacting the registry', async t => {
		const { requests, run } = await setup(t);
		const cwd = await mkdtemp(join(fixture, 'invalid-'));

		await assert.rejects(run('publish', { cwd }), /ENOENT/);

		await writeFile(join(cwd, filename), 'not a zip');
		await assert.rejects(run('publish', { cwd }), /zip|end of central directory/i);
		assert.equal(requests.length, 0);
	});
});

describe('Open VSX authentication', () => {
	it('prefers OVSX_PAT and sends it only in the namespace request header', async t => {
		const { requests, run } = await setup(t, {
			version: jsonResponse(200, { version: 'v1.5.0-ef.1' }),
		});

		const env = { OVSX_PAT: token, OVSX_TOKEN: 'old' };
		const body = JSON.stringify({ name: extension.namespace });

		const { stdout } = await run('namespace', { env });

		assert.equal(stdout.trim(), `Created namespace ${extension.namespace}`);
		assert.deepEqual(requests, [
			versionRequest,
			bearerRequest('/api/-/namespace/create', body),
		]);
	});

	it('uploads the verified package with the legacy token', async t => {
		const { requests, run } = await setup(t, {
			version: jsonResponse(200, { version: '1.3.0' }),
		});

		const { namespace, name, version } = extension;
		const bytes = await readFile(join(fixture, filename));

		const { stdout } = await run('publish', { env: { OVSX_TOKEN: token } });

		assert.equal(stdout.trim(), `Published ${namespace}.${name} v${version}`);
		assert.deepEqual(requests, [versionRequest, bearerRequest('/api/-/publish', bytes)]);
	});

	it('rejects missing credentials before any request', async t => {
		const { requests, run } = await setup(t);

		await assert.rejects(run('namespace', { env: {} }), /OVSX_PAT/);
		assert.equal(requests.length, 0);
	});

	it('redacts credentials from registry errors', async t => {
		const { run } = await setup(t, {
			submit: jsonResponse(401, { error: `Rejected ${token}` }),
		});

		await assert.rejects(run('namespace'), error => {
			assert.match(error.stderr, /Rejected \[redacted\]/);
			assert.ok(!error.stderr.includes(token));

			return true;
		});
	});

	it('keeps Basic auth separate from the token and redacts registry warnings', async t => {
		const env = {
			OVSX_PAT: token,
			OVSX_USERNAME: 'example',
			OVSX_PASSWORD: 'dummy-pass',
		};

		const credentials = `${env.OVSX_USERNAME}:${env.OVSX_PASSWORD}`;
		const basic = Buffer.from(credentials).toString('base64');
		const warning = `Check ${token} ${basic} ${env.OVSX_PASSWORD}`;

		const { requests, run } = await setup(t, {
			submit: jsonResponse(200, { ...extension, warning }),
		});

		const { stderr } = await run('publish', { env });

		assert.deepEqual(requests[0], { ...versionRequest, auth: `Basic ${basic}` });
		assert.equal(requests[1].pat, token);
		assert.equal(requests[1].auth, `Basic ${basic}`);
		assert.equal(stderr.trim(), 'Check [redacted] [redacted] [redacted]');
	});

	it('preserves literal dollar signs in .env credentials through npm', async t => {
		const { requests, url } = await startRegistry(t);

		for (const command of ['namespace', 'publish']) {
			const { stdout, stderr } = await runNpm(command, url, fixture);

			assert.ok(!(stdout + stderr).includes(token));
		}

		const auth = requests.map(request => request.auth);

		assert.deepEqual(auth, [undefined, `Bearer ${token}`, undefined, `Bearer ${token}`]);
	});
});

describe('registry compatibility and transport', () => {
	it('rejects unknown commands before contacting the registry', async t => {
		const { requests, run } = await setup(t);

		await assert.rejects(run('unknown'), /Expected namespace or publish/);
		assert.equal(requests.length, 0);
	});

	it('accepts newer major versions even with a lower minor version', async t => {
		const { requests, run } = await setup(t, {
			version: jsonResponse(200, { version: '2.0.0' }),
		});

		await run('namespace');

		assert.deepEqual(requests[0], versionRequest);
		assert.equal(requests[1].url, '/api/-/namespace/create');
	});

	for (const version of ['1.2.9', 'unknown', undefined, ['1.5.0']]) {
		it(`rejects version ${JSON.stringify(version)} before sending credentials`, async t => {
			const { requests, run } = await setup(t, {
				version: jsonResponse(200, { version }),
			});

			await assert.rejects(run('namespace'), /1\.3\.0/);
			assert.deepEqual(requests, [versionRequest]);
		});
	}

	it('never falls back to a token in the URL after a failed version lookup', async t => {
		const { requests, run } = await setup(t, {
			version: jsonResponse(503, { error: 'Unavailable' }),
		});

		await assert.rejects(run('namespace'), /Unavailable/);
		assert.deepEqual(requests, [versionRequest]);
	});

	it('rejects insecure remote registries', async t => {
		const { requests, run } = await setup(t);
		const env = { OVSX_PAT: token, OVSX_REGISTRY_URL: 'http://registry.invalid' };

		await assert.rejects(run('namespace', { env }), /HTTPS/);
		assert.equal(requests.length, 0);
	});

	for (const command of ['namespace', 'publish']) {
		for (const status of [307, 308]) {
			it(`refuses HTTP ${status} without replaying ${command}`, async t => {
				const target = await startRegistry(t);
				const { requests, run } = await setup(t, {
					submit: redirectTo(status, `${target.url}/redirect`),
				});

				await assert.rejects(run(command), /redirect refused/);
				assert.equal(requests.length, 2);
				assert.equal(target.requests.length, 0);
			});
		}
	}

	it('reports an unknown outcome without retrying a disconnected upload', async t => {
		const { requests, run } = await setup(t, {
			submit: response => response.destroy(),
		});

		await assert.rejects(run('publish'), /Check Open VSX before retrying/);
		assert.deepEqual(
			requests.map(request => request.url),
			['/api/version', '/api/-/publish'],
		);
	});
});

describe('registry confirmation', () => {
	const unconfirmed = { stdout: '', stderr: /not confirmed/ };
	const invalidResponses = [
		['empty response', 200, {}],
		['pending publication', 202, extension],
		['wrong namespace', 201, { ...extension, namespace: 'another-publisher' }],
		['wrong name', 201, { ...extension, name: 'another-extension' }],
		['wrong version', 201, { ...extension, version: '0.0.0-stale' }],
	];

	for (const [label, status, result] of invalidResponses) {
		it(`does not report success for ${label}`, async t => {
			const { run } = await setup(t, { submit: jsonResponse(status, result) });

			await assert.rejects(run('publish'), unconfirmed);
		});
	}

	it('requires confirmation of namespace creation', async t => {
		const { run } = await setup(t, { submit: jsonResponse(200, {}) });

		await assert.rejects(run('namespace'), unconfirmed);
	});
});
