import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertContrast, rgb } from '../scripts/testing/contrast.js';
import theme from '../themes/holdesher-color-theme.json' with { type: 'json' };

const { colors, tokenColors } = theme;

function expandRule({ scope, settings }) {
	const selectors = Array.isArray(scope) ? scope : scope.split(',');

	return selectors.map(selector => [selector.trim(), settings.foreground]);
}

describe('TextMate rules', () => {
	const selectors = tokenColors.flatMap(expandRule);
	const foreground = new Map(selectors);

	it('uses each selector once across arrays and comma-separated lists', () => {
		const seen = new Set();

		for (const [scope] of selectors) {
			assert.ok(!seen.has(scope), `Duplicate selector: ${scope}`);
			seen.add(scope);
		}
	});

	it('distinguishes CSS IDs, named colors, C# labels and JSON literals', () => {
		const expected = {
			'entity.other.attribute-name.id.css': '#3dd9c8',
			'support.constant.color.w3c-standard-color-name.css': '#d19a66',
			'entity.name.label.cs': '#e5c07b',
			'constant.language.json': '#56b6c2',
		};

		for (const [scope, color] of Object.entries(expected)) {
			assert.equal(foreground.get(scope), color, scope);
		}
	});

	const editor = rgb(colors['editor.background']);
	const highlightedLine = rgb(colors['editor.lineHighlightBackground'], editor);

	for (const scope of ['comment markup.link', 'markup.quote.markdown']) {
		it(`keeps ${scope} readable on normal and highlighted lines`, () => {
			const color = foreground.get(scope);

			assertContrast(scope, color, editor);
			assertContrast(`${scope} on highlighted line`, color, highlightedLine);
		});
	}
});

describe('workbench colors', () => {
	it('uses supported keys for editor groups and overview ruler markers', () => {
		assert.ok(colors['editorGroup.emptyBackground']);
		assert.ok(!('editorGroup.background' in colors));

		for (const kind of ['added', 'modified', 'deleted']) {
			const marker = `editorOverviewRuler.${kind}`;

			assert.ok(colors[`${marker}Foreground`], marker);
			assert.ok(!(`${marker}Background` in colors), marker);
		}
	});

	it('keeps both button labels readable on hover', () => {
		const panel = rgb(colors['sideBar.background']);
		const buttons = [
			['button.foreground', 'button.hoverBackground'],
			['button.secondaryForeground', 'button.secondaryHoverBackground'],
		];

		for (const [label, hover] of buttons) {
			const background = rgb(colors[hover], panel);

			assertContrast(label, colors[label], background);
		}
	});

	it('keeps inactive icons and Peek descriptions visible', () => {
		const activityBar = rgb(colors['activityBar.background']);
		const peekTitle = rgb(colors['peekViewTitle.background']);

		assertContrast('inactive icon', colors['activityBar.inactiveForeground'], activityBar, 3);
		assertContrast('Peek', colors['peekViewTitleDescription.foreground'], peekTitle);
	});
});
