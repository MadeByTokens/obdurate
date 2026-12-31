// Explanations of the generic trouble codes, from codes/. No page access here.
// The start of a code names the file it is in; null if it is not a code.
const blockOf = (code, length = 3) => (/^[PCBU][0-3][0-9A-F]{3}$/.test(code) ? code.slice(0, length) : null);

// read(name) resolves to the content of a JSON file, or null if there is no such file.
function createCodeTexts(read) {
  const files = new Map(); // name -> content, null = does not exist
  const coming = new Map(); // name -> promise, so that nothing is downloaded twice
  const get = (name) => {
    if (files.has(name)) return files.get(name);
    if (!coming.has(name)) coming.set(name, read(name).then((content) => { files.set(name, content); return content; }).finally(() => coming.delete(name)));
    return coming.get(name);
  };
  const own = (block, code) => (block && code in block ? block[code] : null);

  return {
    // Loads what these codes need. True if anything new arrived.
    async load(codes) {
      const before = files.size;
      const blocks = [...new Set(codes.map((code) => blockOf(code)).filter(Boolean))];
      await Promise.all(blocks.map((b) => get(`codes/short/${b}`)));
      return files.size > before;
    },

    // What is known about a code and already loaded, or null. In English, like everything from OBDex.
    // The rating of a cause is OBDex's own (high, medium, low): wherever it is shown, say so.
    explain(code) {
      const found = own(files.get(`codes/short/${blockOf(code)}`), code);
      return found && { title: found[0], causes: found[1].map(([rating, text]) => ({ rating, text })) };
    },

    // More about a code: { text, sources } or null.
    details: async (code) => own(blockOf(code) && await get(`codes/details/${blockOf(code, 4)}`), code),
  };
}

export { createCodeTexts };
