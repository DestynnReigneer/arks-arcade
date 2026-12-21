'use strict';

// The address a notification opens when it's tapped. The sign-in service only
// accepts a path that starts with one "/" (a page on this arcade), 300
// characters at the most, and turns the whole notification down otherwise, so
// a wrong address means nobody is told. sitePath() gives back the address as
// such a path, or null when it isn't a page on this site at all.
//
//   'chess.html?room=ABCD'   -> '/chess.html?room=ABCD'   (a bare page name gets its "/")
//   '/chess.html?room=ABCD'  -> the same
//   '//elsewhere.example/x', 'https://elsewhere.example/x', 'a\\b', 'a b', '../x', '/a//b', '/a/%2e%2e/b'  -> null
const MAX = 300;

function sitePath(url) {
  if (typeof url !== 'string' || !url || url.length > MAX) return null;
  // No spaces, line breaks or other control characters, and no backslash (some browsers read "\" as "/").
  if (/[\s\\\u0000-\u001f\u007f]/.test(url)) return null;
  // "//host" is another site, and so is anything with a scheme in front ("http:", "javascript:").
  if (url.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(url)) return null;
  const path = url.startsWith('/') ? url : '/' + url.replace(/^(\.\/)+/, '');
  if (path.length > MAX) return null;
  // The part before any "?" or "#" is the page. A ".." step could climb somewhere the caller didn't mean, and so
  // could a dot written as "%2e"; a "//" in the middle is never a page here either.
  const page = path.split(/[?#]/)[0];
  if (page.includes('//') || /%2e/i.test(page) || page.split('/').includes('..')) return null;
  return path;
}

module.exports = { sitePath, MAX };
