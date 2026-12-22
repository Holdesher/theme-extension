import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const script = join(import.meta.dirname, '../ovsx.js');
const TIMEOUT_MS = 10_000;

export const token = 'dummy-$VALUE';

function execute(binary, args, { cwd, url, env }) {
	return exec(binary, args, {
		cwd,
		env: { OVSX_REGISTRY_URL: url, ...env },
		timeout: TIMEOUT_MS,
	});
}

export function runCli(command, url, { cwd, env = { OVSX_PAT: token } }) {
	return execute(process.execPath, [script, command], { cwd, url, env });
}

export function runNpm(command, url, cwd) {
	const npm = process.env.npm_execpath;
	const args = ['run', `ovsx:${command}`];
	const env = { PATH: process.env.PATH, HOME: cwd, VALUE: 'expanded' };

	if (npm) {
		return execute(process.execPath, [npm, ...args], { cwd, url, env });
	}

	return execute('npm', args, { cwd, url, env });
}
