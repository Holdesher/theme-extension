import assert from 'node:assert/strict';

function parseColor(hex) {
	assert.match(hex, /^#[\da-f]{6}([\da-f]{2})?$/i);

	return hex
		.slice(1)
		.match(/../g)
		.map(pair => parseInt(pair, 16) / 255);
}

export function rgb(hex, background) {
	const [red, green, blue, alpha = 1] = parseColor(hex);
	const channels = [red, green, blue];

	if (alpha === 1) {
		return channels;
	}

	assert.ok(background, `Missing background for ${hex}`);

	return channels.map((value, i) => value * alpha + background[i] * (1 - alpha));
}

function linearChannel(value) {
	if (value <= 0.04045) {
		return value / 12.92;
	}

	return ((value + 0.055) / 1.055) ** 2.4;
}

function luminance(color) {
	const [red, green, blue] = color.map(linearChannel);

	return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(foreground, background) {
	const a = luminance(foreground);
	const b = luminance(background);

	return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function assertContrast(label, hex, background, minimum = 4.5) {
	const ratio = contrastRatio(rgb(hex, background), background);

	assert.ok(
		ratio >= minimum,
		`${label}: ${ratio.toFixed(2)}:1, expected at least ${minimum}:1`,
	);
}
