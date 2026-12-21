'use strict';

// The address a notification opens when it's tapped. The sign-in service only
// accepts a path that starts with one "/" (a page on this arcade), and turns
// the whole notification down otherwise, so a wrong address means nobody is
// told. sitePath() gives back the address as such a path, or null when it
// isn't a page on this site at all.
//
//   'chess.html?room=ABCD'   -> '/chess.html?room=ABCD'   (a bare page name gets its "/")
//   '/chess.html?room=ABCD'  -> the same
//   '//elsewhere.example/x', 'https://elsewhere.example/x', 'a\\b', 'a b', '../x'  -> null
function sitePath(url) {
  if (typeof url !== 'string' || !url || url.length > 500) return null;
  // No spaces, line breaks or other control characters, and no backslash (some browsers read "\" as "/").
  if (/[\s\\\u0000-\u001f\u007f]/.test(url)) return null;
  // "//host" is another site, and so is anything with a scheme in front ("http:", "javascript:").
  if (url.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(url)) return null;
  const path = url.startsWith('/') ? url : '/' + url.replace(/^(\.\/)+/, '');
  if (path.startsWith('//')) return null;
  // A ".." step could climb somewhere the caller didn't mean.
  if (path.split(/[?#]/)[0].split('/').includes('..')) return null;
  return path;
}

module.exports = { sitePath };
