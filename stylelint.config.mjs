export default {
  rules: {
    'color-no-hex': true,
    'color-named': 'never',
    'declaration-block-no-duplicate-properties': [true, { ignore: ['consecutive-duplicates-with-different-values'] }],
    'block-no-empty': true,
    'no-invalid-double-slash-comments': true,
    'selector-class-pattern': null,
    'custom-property-pattern': null,
    'no-descending-specificity': null,
    'alpha-value-notation': null,
    'function-no-unknown': null,
    'property-no-unknown': true,
    'media-feature-range-notation': null,
  },
  overrides: [
    {
      files: ['**/*.astro'],
      customSyntax: 'postcss-html',
    },
    {
      files: ['shared/asset/source/style/core/token.css'],
      rules: {
        'color-no-hex': null,
        'color-named': null,
      },
    },
  ],
};
