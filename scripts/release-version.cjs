'use strict';

// SemVer 2.0 core, prerelease identifiers (including the numeric leading-zero
// rule), and optional build metadata, with the repository's required v prefix.
const identifier = '(?:0|[1-9]\\d*|\\d*[A-Za-z-][0-9A-Za-z-]*)';
const versionPattern = new RegExp(
  `^v(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)\\.(?:0|[1-9]\\d*)(?:-${identifier}(?:\\.${identifier})*)?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?$`,
);

function isReleaseVersion(value) {
  return typeof value === 'string' && versionPattern.test(value);
}

module.exports = { isReleaseVersion };
