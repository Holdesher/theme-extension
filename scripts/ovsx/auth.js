const { OVSX_PAT, OVSX_TOKEN, OVSX_USERNAME, OVSX_PASSWORD } = process.env;
const token = OVSX_PAT || OVSX_TOKEN;
const basic =
	OVSX_USERNAME && OVSX_PASSWORD
		? Buffer.from(`${OVSX_USERNAME}:${OVSX_PASSWORD}`).toString('base64')
		: undefined;

export function redact(message) {
	for (const secret of [token, basic, OVSX_PASSWORD]) {
		if (secret) {
			message = message.replaceAll(secret, '[redacted]');
		}
	}

	return message;
}

export function registryHeaders() {
	if (!token) {
		throw new Error('Set OVSX_PAT before publishing to Open VSX.');
	}

	const version = basic ? { Authorization: `Basic ${basic}` } : {};
	const submit = basic
		? { ...version, 'X-OpenVSX-Token': token }
		: { Authorization: `Bearer ${token}` };

	return { version, submit };
}
