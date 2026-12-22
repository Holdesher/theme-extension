import { once } from 'node:events';
import { createServer } from 'node:http';
import { buffer } from 'node:stream/consumers';
import { extension } from './extension.js';

export const versionRequest = {
	url: '/api/version',
	method: 'GET',
	auth: undefined,
	pat: undefined,
	body: '',
};

export function jsonResponse(status, data) {
	return response => {
		response.writeHead(status, { 'Content-Type': 'application/json' });
		response.end(JSON.stringify(data));
	};
}

export function redirectTo(status, url) {
	return response => {
		response.writeHead(status, { location: url }).end();
	};
}

async function captureRequest(request) {
	const bytes = await buffer(request);
	const { url, method, headers } = request;

	return {
		url,
		method,
		auth: headers.authorization,
		pat: headers['x-openvsx-token'],
		body: url === '/api/-/publish' ? bytes : bytes.toString(),
	};
}

export async function startRegistry(t, { version, submit } = {}) {
	const requests = [];
	const routes = {
		'/api/version': version ?? jsonResponse(200, { version: '1.5.0' }),
		'/api/-/publish': submit ?? jsonResponse(201, extension),
		'/api/-/namespace/create':
			submit ?? jsonResponse(201, { success: 'Created namespace' }),
	};

	const server = createServer(async (request, response) => {
		requests.push(await captureRequest(request));
		const respond =
			routes[request.url] ?? jsonResponse(404, { error: 'Unexpected endpoint' });
		respond(response);
	});

	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	t.after(() => server.close());

	return {
		requests,
		url: `http://127.0.0.1:${server.address().port}`,
	};
}
