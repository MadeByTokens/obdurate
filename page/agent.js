// Tools for an AI agent in the user's browser (WebMCP, where the browser has it). They only
// read: talking to the car and clearing codes stay behind the buttons, where the user decides.
const CODE = /^[PCBU][0-3][0-9A-F]{3}$/;

// read() gives the text of "Copy for an AI"; explain(code) resolves to what is known about a code.
function agentTools({ read, explain }) {
  const annotations = { readOnlyHint: true, untrustedContentHint: true };
  return [{
    name: 'get_car_report',
    title: 'Car report',
    description: 'What obdurate has read from the car in this session: everything read from it, checks done and the owner\'s notes. Of the VIN only the first 11 characters, for the model and year, and no serial numbers of modules, unless the user chose on the page to include them. '
      + 'It does not contact the car. If it has no codes, ask the user to tap "Check codes", or to open the page with ?demo for an invented car.',
    inputSchema: { type: 'object', properties: {} },
    annotations,
    execute: async () => read(),
  }, {
    name: 'explain_trouble_code',
    title: 'Explain a trouble code',
    description: 'Meaning, causes, checks and sources for one OBD-II trouble code such as P0420. '
      + '`from` names whose words these are: `ratingByOBDex` is OBDex\'s own rating of a cause in general, not of this car; say so if you use it. '
      + 'A code names a circuit or a symptom, not a bad part. Never say what is safe or best: the owner decides that together with an expert who has examined the car.',
    inputSchema: { type: 'object', properties: { code: { type: 'string', description: 'One code, such as P0420' } }, required: ['code'] },
    annotations,
    execute: async (input) => {
      const code = String((input && input.code) || '').trim().toUpperCase();
      if (!CODE.test(code)) throw new Error('Not a trouble code. It looks like P0420.');
      return await explain(code) || { code, known: false, note: 'obdurate has no explanation for this code. It may be specific to the make; do not guess.' };
    },
  }];
}

// Browsers without WebMCP have no modelContext, and nothing happens.
async function offerTools(context, tools) {
  if (!context || !context.registerTool) return false;
  await Promise.all(tools.map((tool) => context.registerTool(tool)));
  return true;
}

export { agentTools, offerTools };
