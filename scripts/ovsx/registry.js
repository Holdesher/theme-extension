import { redact, registryHeaders } from './auth.js';

export const UNCONFIRMED = 'Operation not confirmed. Check Open VSX before retrying.';

const DEFAULT_REGISTRY = 'https://open-vsx.org';
const REQUEST_TIMEOUT_MS = 30_000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const VERSION_PATTERN =
	/^v?([1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})(?:[-+].*)?$/;

function registryBase(value) {
	const url = new URL(value);
	const localHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);

	if (url.protocol !== 'https:' && !localHttp) {
		throw new Error('Open VSX requires HTTPS outside localhost.');
	}

	if (url.username || url.password || url.search || url.hash) {
		throw new Error('Expected a registry base URL.');
	}

	url.pathname = `${url.pathname.replace(/\/+$/, '')}/api/`;

	return url;
}

function requireTokenHeaders(version) {
	const match = typeof version === 'string' && VERSION_PATTERN.exec(version);

	if (!match || (match[1] === '1' && Number(match[2]) < 3)) {
		throw new Error('Open VSX 1.3.0 or newer is required for token headers.');
	}
}

async function readResponse(response, isPost) {
	const { status } = response;

	if (status >= 300 && status < 400) {
		await response.body?.cancel();
		throw new Error('Open VSX redirect refused. Use the final registry URL.');
	}

	const result = await response.json().catch(() => null);

	if (typeof result?.warning === 'string') {
		console.warn(redact(result.warning));
	}

	if (!response.ok || result?.error) {
		throw new Error(result?.error || result?.message || `Open VSX HTTP ${status}`);
	}

	if (![200, 201].includes(status) || !result) {
		throw new Error(isPost ? UNCONFIRMED : 'Invalid Open VSX version response.');
	}

	return result;
}

async function request(url, headers, body) {
	const isPost = body !== undefined;
	let response;

	try {
		response = await fetch(url, {
			method: isPost ? 'POST' : 'GET',
			headers,
			body,
			redirect: 'manual',
			signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
		});
	} catch (error) {
		throw new Error(isPost ? `${error.message}. ${UNCONFIRMED}` : error.message);
	}

	return readResponse(response, isPost);
}

export function createRegistry() {
	const headers = registryHeaders();
	const base = registryBase(process.env.OVSX_REGISTRY_URL || DEFAULT_REGISTRY);
	const versionUrl = new URL('version', base);

	return {
		async post(path, body) {
			const { version } = await request(versionUrl, headers.version);
			requireTokenHeaders(version);

			const contentType = Buffer.isBuffer(body)
				? 'application/octet-stream'
				: 'application/json';
			const submitHeaders = { ...headers.submit, 'Content-Type': contentType };

			return request(new URL(path, base), submitHeaders, body);
		},
	};
}
