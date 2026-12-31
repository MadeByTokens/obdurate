// Runs before anything else in the page.
// What the Content Security Policy blocked although the app needed it. A test that wants
// something blocked listens itself.
window.violations = [];
addEventListener('load', () => { window.counting = false; });
document.addEventListener('securitypolicyviolation', (e) => { if (window.counting !== false) window.violations.push(e.violatedDirective); });
